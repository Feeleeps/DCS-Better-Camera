import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Tray,
} from 'electron';
import fs from 'fs';
import path from 'path';
import {
  AppBootstrapState,
  AppSettings,
  CameraMode,
  CameraPose,
  CameraPreset,
  DcsNativeView,
  DcsTelemetry,
  DcsWatcherStatus,
  ExternalAttachMode,
  InputBinding,
  InternalViewType,
  ManipulationAction,
  ProfileExportOptions,
  ProfileImportOptions,
  RecordingResult,
  RecordingTarget,
} from '../shared/types';
import {
  createDefaultUpdateStatus,
  createDefaultWatcherStatus,
  getPresetInternalViewType,
  isWalkaroundAircraft,
} from '../shared/defaults';
import { InputManager, AxisRates } from './input/InputManager';
import { AppUpdaterService } from './services/AppUpdaterService';
import { DcsClashDetector } from './services/DcsClashDetector';
import { DcsInstaller } from './services/DcsInstaller';
import { DcsKeyUnbinder } from './services/DcsKeyUnbinder';
import { DcsViewLimitsResolver } from './services/DcsViewLimitsResolver';
import { DcsWatcherService } from './services/DcsWatcherService';
import { previewImportedProfile } from './services/ProfileCodec';
import { ProfileStore } from './services/ProfileStore';
import { SnapViewsImporter } from './services/SnapViewsImporter';
import { UdpBridge } from './services/UdpBridge';

// Fallback 16x16 PNG data URL if bundled assets/ cannot be resolved
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAbklEQVR4nGNgGPKAEZ8C5f9/M5hJ1U8yYGRgYGD49//ff4y4BGBmMPz7T5J+/Hbg04/fDnz6cRpAmn7CDMBwQDAwgM2gEEDuD1gNIBv9J6wP2AyAOkD0zP8/xH0h6QAGqOFEaQ4wB8g2HwAI0x4fA5x9WQAAAABJRU5ErkJggg==';

function resolveAssetImage(fileName: string): Electron.NativeImage | null {
  const candidates = [
    path.join(app.getAppPath(), 'assets', fileName),
    path.resolve(__dirname, '../../../assets', fileName),
    path.join(process.resourcesPath ?? '', 'assets', fileName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    }
  }
  return null;
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let savedFullBounds: Electron.Rectangle | null = null;
let mainFadeTimer: NodeJS.Timeout | null = null;
let mainTargetVisible = true;
let blurHideTimer: NodeJS.Timeout | null = null;
let shownOverDcs = false;
let prevDcsFocused = false;
let externalActivatedWhileUnfocused = false;
let walkaroundPaused = false;

let store: ProfileStore;
let udpBridge: UdpBridge;
let inputManager: InputManager;
let watcherService: DcsWatcherService;
let updaterService: AppUpdaterService;
let cachedWatcherStatus: DcsWatcherStatus = createDefaultWatcherStatus();
let startupUpdateTimer: NodeJS.Timeout | null = null;

const launchedByWatcher = process.argv.includes('--launched-by-watcher');
let openedManuallySinceWatcherLaunch = false;
let sawDcsRunningThisSession = false;
let autoCloseTimer: NodeJS.Timeout | null = null;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--launched-by-watcher')) return;
    openFullUiInTaskbar();
  });
}

let activeAircraftId = 'FA-18C_hornet';
let lastActivatedPresetId: string | null = null;
let wasTelemetryConnected = false;
let pendingCaptureResolve: ((pose: CameraPose) => void) | null = null;

function loadWindowContent(win: BrowserWindow): void {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(`${devUrl}/`).catch(() => {
      // Fallback to built renderer if dev server isn't reachable
      const fallback = path.join(app.getAppPath(), 'dist-renderer', 'index.html');
      win.loadFile(fallback);
    });
    return;
  }
  const appPathHtml = path.join(app.getAppPath(), 'dist-renderer', 'index.html');
  const indexHtml = fs.existsSync(appPathHtml)
    ? appPathHtml
    : path.resolve(__dirname, '../../dist-renderer/index.html');
  win.loadFile(indexHtml);
}

function buildBootstrapState(): AppBootstrapState {
  const settings = store.getSettings();
  const profiles = store.getProfiles();
  const keybinds = store.getKeybinds();
  const activePresets = profiles[activeAircraftId]?.presets ?? [];
  return {
    profiles,
    activeAircraftId,
    keybinds,
    settings,
    telemetry: udpBridge.getTelemetry(),
    installations: DcsInstaller.detectInstallations(undefined, settings.customDcsPath),
    inputStatus: inputManager.getStatus(),
    watcherStatus: cachedWatcherStatus,
    updateStatus: updaterService?.getStatus() ?? createDefaultUpdateStatus(app.getVersion()),
    overlayVisible: Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainTargetVisible
    ),
    dcsClashes: DcsClashDetector.findDcsClashes(
      activeAircraftId,
      keybinds,
      activePresets,
      undefined,
      settings.customDcsPath
    ),
  };
}

function broadcastState(): void {
  const state = buildBootstrapState();
  mainWindow?.webContents.send('event:stateUpdated', state);
}

function syncInputConfig(): void {
  const profile = store.getOrCreateProfile(activeAircraftId);
  inputManager.updateConfig(
    store.getKeybinds(),
    profile.presets,
    store.getSettings()
  );
}

function getActiveViewLimits(aircraftId: string) {
  const settings = store.getSettings();
  return DcsViewLimitsResolver.resolveForAircraft(aircraftId, undefined, settings.customDcsPath);
}

function sendLuaSettings(settings: AppSettings): void {
  udpBridge?.sendCommand({
    type: 'set_settings',
    autoHideExternalInfoBar: settings.autoHideExternalInfoBar,
    effects: settings.effects,
  });
}

function sendAircraftViewLimits(aircraftId: string): void {
  const viewLimits = getActiveViewLimits(aircraftId);
  udpBridge?.sendCommand({ type: 'set_view_limits', viewLimits });
}

function activatePreset(aircraftId: string, presetId: string): void {
  const profile = store.getOrCreateProfile(aircraftId);
  const preset = profile.presets.find((p) => p.id === presetId);
  if (!preset) return;
  lastActivatedPresetId = preset.id;
  walkaroundPaused = false;
  externalActivatedWhileUnfocused =
    preset.mode === 'external' && !(inputManager?.getStatus().dcsFocused ?? false);
  inputManager?.setNativeViewPaused(false);
  mainWindow?.webContents.send('event:activePresetChanged', preset.id);
  const settings = store.getSettings();
  const viewLimits = getActiveViewLimits(aircraftId);
  udpBridge.sendCommand({
    type: 'apply_preset',
    presetId: preset.id,
    mode: preset.mode,
    internalViewType:
      preset.mode === 'internal' ? getPresetInternalViewType(preset) : undefined,
    attachMode: preset.attachMode,
    pose: preset.pose,
    transitionDurationMs: preset.transitionDurationMs,
    easing: preset.easing,
    releaseToHeadtracker: preset.releaseToHeadtracker,
    minFov: settings.minFov,
    maxFov: settings.maxFov,
    autoHideExternalInfoBar: settings.autoHideExternalInfoBar,
    effects: settings.effects,
    viewLimits,
  });
}

function cyclePreset(mode: CameraMode, direction: 1 | -1): void {
  const profile = store.getOrCreateProfile(activeAircraftId);
  const list = profile.presets
    .filter((p) => p.mode === mode && p.includeInCycle)
    .sort((a, b) => a.order - b.order);
  if (list.length === 0) return;

  const currentId = udpBridge.getTelemetry().activePresetId ?? lastActivatedPresetId;
  const curIdx = list.findIndex((p) => p.id === currentId);
  const nextIdx =
    curIdx < 0
      ? 0
      : (curIdx + direction + list.length) % list.length;
  activatePreset(activeAircraftId, list[nextIdx].id);
}

function captureCurrentToPreset(mode: CameraMode, attachMode: ExternalAttachMode): Promise<CameraPose> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingCaptureResolve === resolve) {
        pendingCaptureResolve = null;
        resolve(udpBridge.getTelemetry().livePose);
      }
    }, 600);
    pendingCaptureResolve = (pose: CameraPose) => {
      clearTimeout(timer);
      resolve(pose);
    };
    udpBridge.sendCommand({ type: 'capture_current', mode, attachMode });
  });
}

function triggerStaticWorldCam(): void {
  walkaroundPaused = false;
  externalActivatedWhileUnfocused = !(inputManager?.getStatus().dcsFocused ?? false);
  inputManager?.setNativeViewPaused(false);
  const settings = store.getSettings();
  udpBridge.sendCommand({
    type: 'drop_static_cam',
    minFov: settings.minFov,
    maxFov: settings.maxFov,
    autoHideExternalInfoBar: settings.autoHideExternalInfoBar,
  });
  mainWindow?.webContents.send('event:telemetry', udpBridge.getTelemetry());
}

async function captureAndActivatePreset(
  mode: CameraMode,
  attachMode: ExternalAttachMode,
  namePrefix?: string
): Promise<void> {
  const pose = await captureCurrentToPreset(mode, attachMode);
  const profile = store.getOrCreateProfile(activeAircraftId);
  const sameModeCount = profile.presets.filter((p) => p.mode === mode).length + 1;
  const isStaticWorld = mode === 'external' && attachMode === 'free';
  const baseName =
    namePrefix ?? (mode === 'internal' ? 'Cockpit' : isStaticWorld ? 'Static World' : 'External');
  const nameCount =
    namePrefix || isStaticWorld
      ? profile.presets.filter((p) => p.name.startsWith(baseName)).length + 1
      : sameModeCount;
  const settings = store.getSettings();
  const preset: CameraPreset = {
    id: `preset-${Date.now()}`,
    name: `${baseName} ${nameCount}`,
    mode,
    ...(mode === 'internal' ? { internalViewType: 'pilot' as const } : {}),
    attachMode,
    pose,
    transitionDurationMs: isStaticWorld ? 0 : settings.defaultTransitionMs,
    easing: settings.defaultEasing,
    releaseToHeadtracker: false,
    includeInCycle: true,
    binding: null,
    order: sameModeCount - 1,
  };
  store.upsertPreset(activeAircraftId, preset);
  syncInputConfig();
  broadcastState();
  activatePreset(activeAircraftId, preset.id);
}

function shouldShowInTaskbar(settings: AppSettings): boolean {
  if (!settings.onboardingCompleted) return true;
  if (launchedByWatcher && !openedManuallySinceWatcherLaunch) return false;
  if (!settings.compactMode) return true;
  return settings.startupMode !== 'tray';
}

function applyWindowLayout(
  updated: AppSettings,
  wasShowingCompact: boolean
): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const nowShowingCompact = updated.onboardingCompleted && updated.compactMode;
  mainWindow.setSkipTaskbar(!shouldShowInTaskbar(updated));
  mainWindow.setAlwaysOnTop(updated.alwaysOnTop, 'screen-saver');

  if (nowShowingCompact !== wasShowingCompact) {
    if (nowShowingCompact) {
      const wasMax = mainWindow.isMaximized();
      if (!wasMax) {
        savedFullBounds = mainWindow.getBounds();
      } else {
        mainWindow.unmaximize();
      }
      const applyCompactSize = () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const b = mainWindow.getBounds();
        mainWindow.setMinimumSize(340, 400);
        mainWindow.setBounds({ x: b.x, y: b.y, width: 420, height: 560 });
      };
      if (wasMax) {
        setTimeout(applyCompactSize, 40);
      } else {
        applyCompactSize();
      }
    } else {
      mainWindow.setMinimumSize(960, 640);
      if (savedFullBounds && savedFullBounds.width >= 960 && savedFullBounds.height >= 640) {
        mainWindow.setBounds(savedFullBounds);
      } else {
        const b = mainWindow.getBounds();
        mainWindow.setBounds({ x: b.x, y: b.y, width: 1240, height: 800 });
      }
    }
  }
}

function syncOverlayTopMost(): void {
  if (blurHideTimer) {
    clearTimeout(blurHideTimer);
    blurHideTimer = null;
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const settings = store.getSettings();
  if (settings.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    return;
  }

  const dcsFocused = inputManager?.getStatus().dcsFocused ?? false;
  const appFocused = mainWindow.isFocused();

  if (dcsFocused || (appFocused && shownOverDcs)) {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
    return;
  }

  blurHideTimer = setTimeout(() => {
    blurHideTimer = null;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const latestSettings = store.getSettings();
    if (latestSettings.alwaysOnTop) return;

    const nowDcsFocused = inputManager?.getStatus().dcsFocused ?? false;
    const nowAppFocused = mainWindow.isFocused();
    if (nowDcsFocused || (nowAppFocused && shownOverDcs)) {
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
      return;
    }

    mainWindow.setAlwaysOnTop(false);
    if (
      shownOverDcs &&
      latestSettings.onlyWhenDcsFocused &&
      latestSettings.startupMode === 'tray' &&
      latestSettings.compactMode &&
      mainTargetVisible
    ) {
      shownOverDcs = false;
      fadeMainWindow(false);
    }
  }, 200);
}

function fadeMainWindow(shouldShow: boolean, focusWindow = false): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (!shouldShow) {
      mainTargetVisible = false;
      return;
    }
    mainTargetVisible = true;
    createMainWindow();
    return;
  }

  if (mainFadeTimer) {
    clearInterval(mainFadeTimer);
    mainFadeTimer = null;
  }

  const win = mainWindow;
  const settings = store.getSettings();
  mainTargetVisible = shouldShow;
  const currentlyVisible = win.isVisible() && !win.isMinimized();
  const startOpacity = currentlyVisible ? win.getOpacity() : 0;
  const targetOpacity = shouldShow ? 1 : 0;

  if (shouldShow) {
    win.setSkipTaskbar(!shouldShowInTaskbar(settings));
    if (win.isMinimized()) {
      win.restore();
    }
    if (!currentlyVisible) {
      win.setOpacity(0);
      if (focusWindow) {
        win.show();
      } else {
        win.showInactive();
      }
    }
    const dcsFocused = inputManager?.getStatus().dcsFocused ?? false;
    const keepOnTop =
      settings.alwaysOnTop || dcsFocused || (focusWindow && shownOverDcs);
    win.setAlwaysOnTop(Boolean(keepOnTop), keepOnTop ? 'screen-saver' : 'normal');
    if (focusWindow) {
      win.focus();
    }
  } else {
    shownOverDcs = false;
    if (!settings.alwaysOnTop) {
      win.setAlwaysOnTop(false);
    }
  }

  const durationMs = shouldShow ? 190 : 160;
  const startAt = Date.now();
  mainFadeTimer = setInterval(() => {
    if (win.isDestroyed()) {
      if (mainFadeTimer) {
        clearInterval(mainFadeTimer);
        mainFadeTimer = null;
      }
      return;
    }
    const rawT = Math.min(1, (Date.now() - startAt) / durationMs);
    const eased = shouldShow
      ? 1 - Math.pow(1 - rawT, 3)
      : 1 - Math.pow(1 - rawT, 2);
    const nextOpacity = startOpacity + (targetOpacity - startOpacity) * eased;
    win.setOpacity(Math.max(0, Math.min(1, nextOpacity)));

    if (rawT >= 1) {
      if (mainFadeTimer) {
        clearInterval(mainFadeTimer);
        mainFadeTimer = null;
      }
      win.setOpacity(targetOpacity);
      if (!shouldShow) {
        win.hide();
        broadcastState();
      }
    }
  }, 12);
}

function toggleOverlayWindow(force?: boolean, focusOnShow = false): boolean {
  const currentlyVisible = Boolean(
    mainWindow &&
      !mainWindow.isDestroyed() &&
      mainWindow.isVisible() &&
      !mainWindow.isMinimized() &&
      mainTargetVisible
  );
  const shouldShow =
    typeof force === 'boolean' ? force : !currentlyVisible;
  if (shouldShow) {
    shownOverDcs = Boolean(inputManager?.getStatus().dcsFocused);
  } else {
    shownOverDcs = false;
  }
  fadeMainWindow(shouldShow, focusOnShow);
  broadcastState();
  return shouldShow;
}

function openFullUiInTaskbar(): void {
  openedManuallySinceWatcherLaunch = true;
  shownOverDcs = false;
  const prev = store.getSettings();
  const wasCompact = prev.onboardingCompleted && prev.compactMode;
  const updated = store.updateSettings({ compactMode: false });
  applyWindowLayout(updated, wasCompact);
  rebuildTrayMenu();
  fadeMainWindow(true, true);
  syncOverlayTopMost();
  broadcastState();
}

function createMainWindow(): void {
  const settings = store.getSettings();
  const winIcon = resolveAssetImage('icon.png') ?? resolveAssetImage('icon.ico') ?? undefined;
  const isCompact = settings.onboardingCompleted && settings.compactMode;
  const startHiddenInTray =
    settings.onboardingCompleted &&
    (launchedByWatcher || settings.startupMode === 'tray');
  mainTargetVisible = !startHiddenInTray;

  mainWindow = new BrowserWindow({
    width: isCompact ? 420 : 1240,
    height: isCompact ? 560 : 800,
    minWidth: isCompact ? 340 : 960,
    minHeight: isCompact ? 400 : 640,
    center: !settings.onboardingCompleted,
    frame: false,
    show: false,
    opacity: 0,
    skipTaskbar: !shouldShowInTaskbar(settings),
    icon: winIcon,
    alwaysOnTop: settings.alwaysOnTop,
    backgroundColor: '#0B0F17',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (settings.alwaysOnTop) {
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  }

  loadWindowContent(mainWindow);

  mainWindow.once('ready-to-show', () => {
    if (mainTargetVisible) {
      fadeMainWindow(true, !settings.onboardingCompleted || settings.startupMode !== 'tray');
    }
  });

  mainWindow.on('restore', () => {
    if (!mainFadeTimer && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setOpacity(1);
      mainTargetVisible = true;
    }
  });

  mainWindow.on('focus', () => {
    inputManager?.setAppFocused(true);
    mainWindow?.webContents.send('event:windowFocus', true);
    syncOverlayTopMost();
    broadcastState();
  });
  mainWindow.on('blur', () => {
    inputManager?.setAppFocused(false);
    mainWindow?.webContents.send('event:windowFocus', false);
    syncOverlayTopMost();
  });

  mainWindow.on('closed', () => {
    if (blurHideTimer) {
      clearTimeout(blurHideTimer);
      blurHideTimer = null;
    }
    if (mainFadeTimer) {
      clearInterval(mainFadeTimer);
      mainFadeTimer = null;
    }
    mainWindow = null;
  });
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const settings = store.getSettings();
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open Full UI (Taskbar)',
      click: () => openFullUiInTaskbar(),
    },
    {
      label: 'Show / Hide Compact UI',
      click: () => toggleOverlayWindow(undefined, true),
    },
    { type: 'separator' },
    {
      label: 'Start in System Tray',
      type: 'checkbox',
      checked: settings.startupMode === 'tray',
      click: (item) => {
        const nextMode = item.checked ? 'tray' : 'full';
        const prevCompact = settings.onboardingCompleted && settings.compactMode;
        const updated = store.updateSettings({
          startupMode: nextMode,
          ...(nextMode === 'full' ? { compactMode: false } : {}),
        });
        applyWindowLayout(updated, prevCompact);
        rebuildTrayMenu();
        broadcastState();
      },
    },
    {
      label: 'Toggle TrackIR Hand-off',
      click: () => {
        const cur = udpBridge.getTelemetry().headtrackerHandoff;
        udpBridge.sendCommand({ type: 'set_headtracker_handoff', enabled: !cur });
      },
    },
    {
      label: 'Run First-Time Setup...',
      click: () => {
        const prev = store.getSettings();
        const prevCompact = prev.onboardingCompleted && prev.compactMode;
        const updated = store.updateSettings({ onboardingCompleted: false });
        applyWindowLayout(updated, prevCompact);
        rebuildTrayMenu();
        fadeMainWindow(true, true);
        broadcastState();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray(): void {
  const icon =
    resolveAssetImage('tray-icon.png') ??
    resolveAssetImage('icon.png') ??
    nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  tray = new Tray(icon);
  tray.setToolTip('DCS Better Camera');
  rebuildTrayMenu();
  tray.on('double-click', () => {
    openFullUiInTaskbar();
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:getBootstrapState', () => buildBootstrapState());
  ipcMain.handle('app:refreshState', async () => {
    if (watcherService) {
      cachedWatcherStatus = await watcherService.getStatus(
        store.getSettings().autoLaunchWithDcs
      );
    }
    broadcastState();
    return buildBootstrapState();
  });

  ipcMain.handle('app:setActiveAircraft', (_e, aircraftId: string) => {
    activeAircraftId = aircraftId;
    store.getOrCreateProfile(aircraftId);
    syncInputConfig();
    sendAircraftViewLimits(aircraftId);
    broadcastState();
  });

  ipcMain.handle('camera:activatePreset', (_e, aircraftId: string, presetId: string) => {
    activatePreset(aircraftId, presetId);
  });

  ipcMain.handle('profile:upsertPreset', (_e, aircraftId: string, preset: CameraPreset) => {
    store.upsertPreset(aircraftId, preset);
    syncInputConfig();
    broadcastState();
  });

  ipcMain.handle('profile:deletePreset', (_e, aircraftId: string, presetId: string) => {
    store.deletePreset(aircraftId, presetId);
    syncInputConfig();
    broadcastState();
  });

  ipcMain.handle('profile:duplicatePreset', (_e, aircraftId: string, presetId: string) => {
    const { created } = store.duplicatePreset(aircraftId, presetId);
    syncInputConfig();
    broadcastState();
    return created;
  });

  ipcMain.handle(
    'profile:reorderPresets',
    (_e, aircraftId: string, mode: CameraMode, orderedIds: string[]) => {
      store.reorderPresets(aircraftId, mode, orderedIds);
      syncInputConfig();
      broadcastState();
    }
  );

  ipcMain.handle('profile:importStarterPresets', (_e, aircraftId: string) => {
    store.importStarterPresets(aircraftId);
    syncInputConfig();
    broadcastState();
  });

  ipcMain.handle('profile:importSnapViews', (_e, aircraftId: string) => {
    const settings = store.getSettings();
    const existing = store.getOrCreateProfile(aircraftId).presets;
    const internalCount = existing.filter((p) => p.mode === 'internal').length;
    const { presets: imported, sourcePath } = SnapViewsImporter.importForAircraft(
      aircraftId,
      settings.defaultTransitionMs,
      settings.defaultEasing,
      internalCount,
      undefined,
      settings.customDcsPath
    );

    if (imported.length > 0) {
      for (const p of imported) {
        const prev = existing.find((e) => e.id === p.id);
        store.upsertPreset(aircraftId, prev ? { ...p, binding: prev.binding, order: prev.order } : p);
      }
      syncInputConfig();
      broadcastState();
    }

    return { importedCount: imported.length, sourcePath };
  });

  ipcMain.handle('input:setTyping', (_e, typing: boolean) => {
    inputManager.setTypingInInput(typing);
  });

  ipcMain.handle(
    'profile:exportDialog',
    async (_e, aircraftId: string, options?: ProfileExportOptions) => {
      if (!mainWindow) return { saved: false };
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Aircraft Camera Profile',
        defaultPath: `${aircraftId}.dcs-cam.json`,
        filters: [
          { name: 'DCS Better Camera Profile', extensions: ['dcs-cam.json', 'json'] },
        ],
      });
      if (res.canceled || !res.filePath) return { saved: false };
      fs.writeFileSync(res.filePath, store.exportProfileJson(aircraftId, options), 'utf8');
      return { saved: true, fileName: path.basename(res.filePath) };
    }
  );

  ipcMain.handle(
    'profile:exportCode',
    (_e, aircraftId: string, options?: ProfileExportOptions) => {
      const code = store.exportProfileCode(aircraftId, options);
      clipboard.writeText(code);
      return { code };
    }
  );

  ipcMain.handle('profile:pickImportFile', async () => {
    if (!mainWindow) return { cancelled: true };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Aircraft Camera Profile',
      filters: [
        { name: 'DCS Camera Profiles', extensions: ['json', 'dcscam', 'txt'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return { cancelled: true };
    try {
      const raw = fs.readFileSync(res.filePaths[0], 'utf8');
      return { preview: previewImportedProfile(raw) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Failed to parse file.' };
    }
  });

  ipcMain.handle('profile:parseImportText', (_e, rawText: string) => {
    try {
      return { preview: previewImportedProfile(rawText) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Invalid profile or share code.' };
    }
  });

  ipcMain.handle('profile:readClipboardPreview', () => {
    const rawText = clipboard.readText();
    if (!rawText.trim()) {
      return { error: 'Clipboard is empty.' };
    }
    try {
      return { preview: previewImportedProfile(rawText) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Clipboard does not contain a valid share code or profile JSON.' };
    }
  });

  ipcMain.handle(
    'profile:importApply',
    (_e, rawText: string, options?: ProfileImportOptions) => {
      const result = store.importProfile(rawText, options);
      activeAircraftId = result.aircraftId;
      syncInputConfig();
      sendAircraftViewLimits(activeAircraftId);
      broadcastState();
      return result;
    }
  );

  ipcMain.handle(
    'camera:streamLivePose',
    (
      _e,
      mode: CameraMode,
      attachMode: ExternalAttachMode,
      pose: CameraPose,
      internalViewType?: InternalViewType
    ) => {
      const settings = store.getSettings();
      udpBridge.sendCommand({
        type: 'set_pose',
        mode,
        internalViewType,
        attachMode,
        pose,
        minFov: settings.minFov,
        maxFov: settings.maxFov,
        autoHideExternalInfoBar: settings.autoHideExternalInfoBar,
        effects: settings.effects,
        viewLimits: getActiveViewLimits(activeAircraftId),
      });
    }
  );

  ipcMain.handle(
    'camera:captureCurrentView',
    (_e, mode: CameraMode, attachMode: ExternalAttachMode) => {
      return captureCurrentToPreset(mode, attachMode);
    }
  );

  ipcMain.handle('camera:dropStaticCam', () => {
    triggerStaticWorldCam();
  });

  ipcMain.handle('camera:resetCamera', () => {
    walkaroundPaused = false;
    inputManager.setNativeViewPaused(false);
    udpBridge.sendCommand({ type: 'reset_camera' });
  });

  ipcMain.handle('dcs:activateNativeView', (_e, view: DcsNativeView) => {
    if (view === 'walkaround') {
      const t = udpBridge.getTelemetry();
      if (!t.overrideActive && t.nativeView === 'walkaround') {
        walkaroundPaused = false;
        inputManager.setNativeViewPaused(false);
        const profile = store.getOrCreateProfile(activeAircraftId);
        const targetPreset = profile.presets.find(
          (p) => p.id === lastActivatedPresetId && p.mode === 'internal'
        );
        if (targetPreset) {
          activatePreset(activeAircraftId, targetPreset.id);
        } else {
          udpBridge.sendCommand({ type: 'set_override', enabled: true });
        }
      } else {
        walkaroundPaused = true;
        inputManager.setNativeViewPaused(true);
        udpBridge.sendCommand({ type: 'dcs_view', view: 'walkaround', skipCommand: true });
      }
      return;
    }
    walkaroundPaused = false;
    inputManager.setNativeViewPaused(true);
    udpBridge.sendCommand({ type: 'dcs_view', view });
  });

  ipcMain.handle('camera:setHeadtrackerHandoff', (_e, enabled: boolean) => {
    udpBridge.sendCommand({ type: 'set_headtracker_handoff', enabled });
  });

  ipcMain.handle(
    'keybinds:set',
    (_e, action: ManipulationAction, binding: InputBinding | null) => {
      store.setKeybind(action, binding);
      syncInputConfig();
      broadcastState();
    }
  );

  ipcMain.handle('keybinds:resetDefaults', () => {
    store.resetDefaultKeybinds();
    syncInputConfig();
    broadcastState();
  });

  ipcMain.handle('input:startRecording', (_e, target: RecordingTarget) => {
    inputManager.startRecording(target);
  });

  ipcMain.handle('input:cancelRecording', () => {
    inputManager.cancelRecording();
  });

  ipcMain.handle('settings:update', async (_e, partial: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const wasShowingCompact = prev.onboardingCompleted && prev.compactMode;
    const updated = store.updateSettings(partial);
    if (!updated.autoCloseWithDcs && autoCloseTimer) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
    if (
      watcherService &&
      (partial.autoLaunchWithDcs !== undefined ||
        updated.autoLaunchWithDcs !== prev.autoLaunchWithDcs)
    ) {
      cachedWatcherStatus = await watcherService.sync(updated.autoLaunchWithDcs);
    }
    udpBridge.updateSettings(updated);
    sendLuaSettings(updated);
    syncInputConfig();
    applyWindowLayout(updated, wasShowingCompact);
    rebuildTrayMenu();
    broadcastState();
  });

  ipcMain.handle('dcs:detectInstallations', () => {
    const settings = store.getSettings();
    return DcsInstaller.detectInstallations(undefined, settings.customDcsPath);
  });

  ipcMain.handle('dcs:install', (_e, dcsPath: string) => {
    const res = DcsInstaller.install(dcsPath);
    broadcastState();
    return res;
  });

  ipcMain.handle('dcs:uninstall', (_e, dcsPath: string) => {
    DcsInstaller.uninstall(dcsPath);
    broadcastState();
  });

  ipcMain.handle('dcs:unbindCameraKeys', (_e, dcsPath: string) => {
    const res = DcsKeyUnbinder.unbind(dcsPath);
    broadcastState();
    return res;
  });

  ipcMain.handle('dcs:restoreCameraKeys', (_e, dcsPath: string) => {
    const res = DcsKeyUnbinder.restore(dcsPath);
    broadcastState();
    return res;
  });

  ipcMain.handle('dcs:expandCockpitRange', (_e, dcsPath: string) => {
    const res = DcsViewLimitsResolver.expandCockpitRange(dcsPath);
    sendAircraftViewLimits(activeAircraftId);
    broadcastState();
    return res;
  });

  ipcMain.handle('dcs:restoreCockpitRange', (_e, dcsPath: string) => {
    const res = DcsViewLimitsResolver.restoreCockpitRange(dcsPath);
    sendAircraftViewLimits(activeAircraftId);
    broadcastState();
    return res;
  });

  ipcMain.handle('dcs:browsePath', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select DCS Saved Games Folder',
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const chosen = res.filePaths[0];
    store.updateSettings({ customDcsPath: chosen });
    broadcastState();
    return chosen;
  });

  ipcMain.handle('window:toggleOverlay', (_e, force?: boolean) => {
    return toggleOverlayWindow(force);
  });

  ipcMain.handle(
    'window:control',
    (_e, action: 'minimize' | 'maximize' | 'close') => {
      if (!mainWindow) return;
      const cur = store.getSettings();
      if (action === 'minimize') {
        if (cur.onboardingCompleted && cur.startupMode === 'tray' && cur.compactMode) {
          fadeMainWindow(false);
        } else {
          mainWindow.minimize();
        }
      } else if (action === 'maximize') {
        if (mainWindow.isMaximized()) mainWindow.unmaximize();
        else mainWindow.maximize();
      } else if (action === 'close') {
        mainWindow.close();
      }
    }
  );

  ipcMain.handle('updater:check', () => updaterService.checkForUpdates(true));
  ipcMain.handle('updater:download', () => updaterService.downloadUpdate());
  ipcMain.handle('updater:install', () => updaterService.quitAndInstall());
  ipcMain.handle('updater:openReleasePage', () => updaterService.openReleasePage());
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  store = new ProfileStore(app.getPath('userData'));
  const settings = store.getSettings();
  if (settings.onboardingCompleted && settings.startupMode === 'full' && settings.compactMode) {
    store.updateSettings({ compactMode: false });
  }
  DcsInstaller.syncInstalled(settings.customDcsPath);

  watcherService = new DcsWatcherService(app.getPath('userData'), {
    execPath: process.execPath,
    appPath: app.getAppPath(),
    isPackaged: app.isPackaged,
  });
  cachedWatcherStatus = await watcherService.sync(settings.autoLaunchWithDcs);

  updaterService = new AppUpdaterService();
  updaterService.init();
  updaterService.on('status', (st) => {
    mainWindow?.webContents.send('event:updateStatus', st);
  });
  if (settings.autoCheckUpdates ?? true) {
    startupUpdateTimer = setTimeout(() => {
      startupUpdateTimer = null;
      updaterService.checkForUpdates(false);
    }, 8000);
  }

  udpBridge = new UdpBridge(settings);
  inputManager = new InputManager(store.getKeybinds(), settings);

  // Wire telemetry -> UI + auto aircraft detection
  udpBridge.on('telemetry', (telemetry: DcsTelemetry) => {
    const justConnected = telemetry.connected && !wasTelemetryConnected;
    wasTelemetryConnected = telemetry.connected;
    if (telemetry.connected) {
      sawDcsRunningThisSession = true;
    }

    if (
      telemetry.connected &&
      telemetry.aircraftName &&
      telemetry.aircraftName !== 'Unknown' &&
      (telemetry.aircraftName !== activeAircraftId || justConnected)
    ) {
      const switched = telemetry.aircraftName !== activeAircraftId;
      activeAircraftId = telemetry.aircraftName;
      store.getOrCreateProfile(activeAircraftId);
      syncInputConfig();
      sendLuaSettings(store.getSettings());
      sendAircraftViewLimits(activeAircraftId);
      if (switched) broadcastState();
    }
    if (telemetry.connected) {
      inputManager.setNativeViewPaused(
        !telemetry.overrideActive && Boolean(telemetry.nativeView)
      );
    }
    mainWindow?.webContents.send('event:telemetry', telemetry);
  });

  udpBridge.on('captured_pose', (payload: { pose: CameraPose }) => {
    if (pendingCaptureResolve) {
      const resolve = pendingCaptureResolve;
      pendingCaptureResolve = null;
      resolve(payload.pose);
    }
  });

  // Wire InputManager -> UDP / Presets / UI
  inputManager.on('axis_input', (rates: AxisRates) => {
    udpBridge.sendCommand({ type: 'axis_input', ...rates });
  });

  inputManager.on('native_dcs_view_key', (view: DcsNativeView) => {
    walkaroundPaused = false;
    udpBridge.sendCommand({ type: 'dcs_view', view, skipCommand: true });
  });

  inputManager.on('seat_key_pressed', (seat: number) => {
    const settings = store.getSettings();
    if (!settings.autoPauseWalkaroundSeats || !isWalkaroundAircraft(activeAircraftId)) {
      return;
    }
    const t = udpBridge.getTelemetry();
    if (seat >= 3 && seat <= 5) {
      if (t.overrideActive && t.activeMode === 'internal') {
        walkaroundPaused = true;
        inputManager.setNativeViewPaused(true);
        udpBridge.sendCommand({
          type: 'dcs_view',
          view: 'walkaround',
          skipCommand: true,
        });
      }
    } else if (seat === 1 && walkaroundPaused) {
      walkaroundPaused = false;
      inputManager.setNativeViewPaused(false);
      const returnAircraft = activeAircraftId;
      const returnPresetId = lastActivatedPresetId;
      setTimeout(() => {
        if (walkaroundPaused) return;
        const profile = store.getOrCreateProfile(returnAircraft);
        const target = profile.presets.find(
          (p) => p.id === returnPresetId && p.mode === 'internal'
        );
        if (target) {
          activatePreset(returnAircraft, target.id);
        } else {
          udpBridge.sendCommand({ type: 'set_override', enabled: true });
        }
      }, 120);
    }
  });

  inputManager.on('trigger_preset_cycle', (presetIds: string[]) => {
    if (presetIds.length === 0) return;
    if (presetIds.length === 1) {
      activatePreset(activeAircraftId, presetIds[0]);
      return;
    }
    const tId = udpBridge.getTelemetry().activePresetId;
    const currentId =
      lastActivatedPresetId && presetIds.includes(lastActivatedPresetId)
        ? lastActivatedPresetId
        : tId;
    const curIdx = currentId ? presetIds.indexOf(currentId) : -1;
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % presetIds.length : 0;
    activatePreset(activeAircraftId, presetIds[nextIdx]);
  });

  inputManager.on('trigger_action', (action: ManipulationAction) => {
    const t = udpBridge.getTelemetry();
    switch (action) {
      case 'resetCamera':
        walkaroundPaused = false;
        inputManager.setNativeViewPaused(false);
        udpBridge.sendCommand({ type: 'reset_camera' });
        break;
      case 'toggleHeadtracker':
        udpBridge.sendCommand({
          type: 'set_headtracker_handoff',
          enabled: !t.headtrackerHandoff,
        });
        break;
      case 'toggleOverlay':
        toggleOverlayWindow();
        break;
      case 'capturePreset':
        captureAndActivatePreset(t.activeMode, t.attachMode);
        break;
      case 'dropStaticCam':
        triggerStaticWorldCam();
        break;
      case 'nextInternal':
        cyclePreset('internal', 1);
        break;
      case 'prevInternal':
        cyclePreset('internal', -1);
        break;
      case 'nextExternal':
        cyclePreset('external', 1);
        break;
      case 'prevExternal':
        cyclePreset('external', -1);
        break;
      case 'speedIncrease':
      case 'speedDecrease': {
        const cur = store.getSettings().moveSpeed;
        const raw = action === 'speedIncrease'
          ? Math.max(cur + 0.1, cur * 1.25)
          : Math.min(cur - 0.1, cur * 0.8);
        const nextSpeed = Math.round(Math.min(20, Math.max(0.1, raw)) * 100) / 100;
        store.updateSettings({ moveSpeed: nextSpeed });
        syncInputConfig();
        broadcastState();
        break;
      }
    }
  });

  inputManager.on('recording_result', (res: RecordingResult) => {
    mainWindow?.webContents.send('event:recordingResult', res);
  });

  inputManager.on('status', (st) => {
    if (st.dcsRunning) {
      sawDcsRunningThisSession = true;
      if (autoCloseTimer) {
        clearTimeout(autoCloseTimer);
        autoCloseTimer = null;
      }
    } else if (sawDcsRunningThisSession && store.getSettings().autoCloseWithDcs) {
      if (!autoCloseTimer) {
        autoCloseTimer = setTimeout(() => {
          autoCloseTimer = null;
          if (
            store.getSettings().autoCloseWithDcs &&
            !inputManager.getStatus().dcsRunning
          ) {
            app.quit();
          }
        }, 5000);
      }
    }

    if (st.dcsFocused && !prevDcsFocused && externalActivatedWhileUnfocused) {
      externalActivatedWhileUnfocused = false;
      udpBridge.sendCommand({ type: 'recalibrate_external_zoom' });
    }
    prevDcsFocused = st.dcsFocused;
    syncOverlayTopMost();
    mainWindow?.webContents.send('event:inputStatus', st);
  });

  registerIpcHandlers();
  createMainWindow();
  createTray();

  udpBridge.start();
  inputManager.start();
  syncInputConfig();
});

app.on('before-quit', () => {
  if (startupUpdateTimer) {
    clearTimeout(startupUpdateTimer);
    startupUpdateTimer = null;
  }
  if (autoCloseTimer) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }
  inputManager?.stop();
  udpBridge?.stop();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
