import { create } from 'zustand';
import {
  AircraftProfile,
  AppBootstrapState,
  AppSettings,
  AppUpdateStatus,
  CameraMode,
  CameraPose,
  CameraPreset,
  DcsInstallation,
  DcsKeyClash,
  DcsNativeView,
  DcsTelemetry,
  DcsWatcherStatus,
  ExternalAttachMode,
  InputBinding,
  InputStatus,
  InternalViewType,
  KeybindMap,
  ManipulationAction,
  RecordingTarget,
  DcsCamApi,
} from '../../shared/types';
import {
  createDefaultUpdateStatus,
  createDefaultWatcherStatus,
  createInitialTelemetry,
  DEFAULT_KEYBINDS,
  DEFAULT_SETTINGS,
} from '../../shared/defaults';

declare global {
  interface Window {
    dcsCam: DcsCamApi;
  }
}

export type ActiveTab = 'cameras' | 'keybinds' | 'settings' | 'setup';

interface AppStoreState {
  initialized: boolean;
  activeTab: ActiveTab;
  profiles: Record<string, AircraftProfile>;
  activeAircraftId: string;
  selectedPresetId: string | null;
  keybinds: KeybindMap;
  settings: AppSettings;
  telemetry: DcsTelemetry;
  installations: DcsInstallation[];
  inputStatus: InputStatus;
  watcherStatus: DcsWatcherStatus;
  updateStatus: AppUpdateStatus;
  overlayVisible: boolean;
  dcsClashes: DcsKeyClash[];
  recordingTarget: RecordingTarget | null;

  init: () => Promise<() => void>;
  setActiveTab: (tab: ActiveTab) => void;
  setActiveAircraft: (aircraftId: string) => Promise<void>;
  selectPreset: (presetId: string | null) => void;
  activatePreset: (presetId: string) => Promise<void>;
  upsertPreset: (preset: CameraPreset) => Promise<void>;
  deletePreset: (presetId: string) => Promise<void>;
  duplicatePreset: (presetId: string) => Promise<void>;
  reorderPresets: (mode: CameraMode, orderedIds: string[]) => Promise<void>;
  importStarterPresets: () => Promise<void>;
  importSnapViews: () => Promise<{ importedCount: number; sourcePath: string | null }>;
  captureAsNewPreset: (
    mode: CameraMode,
    attachMode: ExternalAttachMode,
    namePrefix?: string
  ) => Promise<void>;
  dropStaticWorldCam: () => Promise<void>;
  updatePresetFromCurrent: (preset: CameraPreset) => Promise<void>;
  streamLivePose: (
    mode: CameraMode,
    attachMode: ExternalAttachMode,
    pose: CameraPose,
    internalViewType?: InternalViewType
  ) => Promise<void>;
  setKeybind: (action: ManipulationAction, binding: InputBinding | null) => Promise<void>;
  resetDefaultKeybinds: () => Promise<void>;
  startRecording: (target: RecordingTarget) => Promise<void>;
  cancelRecording: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  setHeadtrackerHandoff: (enabled: boolean) => Promise<void>;
  activateDcsView: (view: DcsNativeView) => Promise<void>;
  resetCamera: () => Promise<void>;
  toggleOverlay: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  openReleasePage: () => Promise<void>;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  activeTab: 'cameras',
  profiles: {},
  activeAircraftId: 'FA-18C_hornet',
  selectedPresetId: null,
  keybinds: { ...DEFAULT_KEYBINDS },
  settings: { ...DEFAULT_SETTINGS },
  telemetry: createInitialTelemetry(),
  installations: [],
  inputStatus: {
    hooksActive: false,
    dcsFocused: false,
    dcsRunning: false,
    connectedJoysticks: [],
    error: null,
  },
  watcherStatus: createDefaultWatcherStatus(),
  updateStatus: createDefaultUpdateStatus(),
  overlayVisible: false,
  dcsClashes: [],
  recordingTarget: null,

  init: async () => {
    const applyState = (s: AppBootstrapState) => {
      set((prev) => {
        const activeProfile = s.profiles[s.activeAircraftId];
        const stillExists = activeProfile?.presets.some(
          (p) => p.id === prev.selectedPresetId
        );
        return {
          initialized: true,
          profiles: s.profiles,
          activeAircraftId: s.activeAircraftId,
          selectedPresetId: stillExists
            ? prev.selectedPresetId
            : activeProfile?.presets[0]?.id ?? null,
          keybinds: s.keybinds,
          settings: s.settings,
          telemetry: s.telemetry,
          installations: s.installations,
          inputStatus: s.inputStatus,
          watcherStatus: s.watcherStatus ?? createDefaultWatcherStatus(),
          updateStatus: s.updateStatus ?? createDefaultUpdateStatus(),
          overlayVisible: s.overlayVisible,
          dcsClashes: s.dcsClashes ?? [],
        };
      });
    };

    const initial = await window.dcsCam.getBootstrapState();
    applyState(initial);

    const unsubTelemetry = window.dcsCam.onTelemetry((telemetry) => {
      set((prev) => {
        const nextActiveId = telemetry.activePresetId;
        const shouldSyncSelection =
          Boolean(nextActiveId) &&
          nextActiveId !== prev.telemetry.activePresetId &&
          Boolean(
            prev.profiles[prev.activeAircraftId]?.presets.some(
              (p) => p.id === nextActiveId
            )
          );
        return shouldSyncSelection
          ? { telemetry, selectedPresetId: nextActiveId }
          : { telemetry };
      });
    });

    const unsubActivePreset = window.dcsCam.onActivePresetChanged((presetId) => {
      set({ selectedPresetId: presetId });
    });

    const unsubState = window.dcsCam.onStateUpdated((s) => {
      applyState(s);
    });

    const unsubInput = window.dcsCam.onInputStatus((inputStatus) => {
      set({ inputStatus });
    });

    const unsubUpdate = window.dcsCam.onUpdateStatus((updateStatus) => {
      set({ updateStatus });
    });

    const unsubRec = window.dcsCam.onRecordingResult(async (res) => {
      set({ recordingTarget: null });
      if (res.cancelled || !res.binding) return;
      const target = res.target;
      if (target.kind === 'action') {
        await window.dcsCam.setKeybind(target.action, res.binding);
      } else {
        const profile = get().profiles[target.aircraftId];
        const preset = profile?.presets.find((p) => p.id === target.presetId);
        if (preset) {
          await window.dcsCam.upsertPreset(target.aircraftId, {
            ...preset,
            binding: res.binding,
          });
        }
      }
    });

    return () => {
      unsubTelemetry();
      unsubActivePreset();
      unsubState();
      unsubInput();
      unsubUpdate();
      unsubRec();
    };
  },

  setActiveTab: (activeTab) => set({ activeTab }),

  setActiveAircraft: async (aircraftId) => {
    await window.dcsCam.setActiveAircraft(aircraftId);
  },

  selectPreset: (selectedPresetId) => set({ selectedPresetId }),

  activatePreset: async (presetId) => {
    const { activeAircraftId } = get();
    set({ selectedPresetId: presetId });
    await window.dcsCam.activatePreset(activeAircraftId, presetId);
  },

  upsertPreset: async (preset) => {
    const { activeAircraftId } = get();
    await window.dcsCam.upsertPreset(activeAircraftId, preset);
  },

  deletePreset: async (presetId) => {
    const { activeAircraftId, selectedPresetId } = get();
    await window.dcsCam.deletePreset(activeAircraftId, presetId);
    if (selectedPresetId === presetId) {
      set({ selectedPresetId: null });
    }
  },

  duplicatePreset: async (presetId) => {
    const { activeAircraftId } = get();
    const created = await window.dcsCam.duplicatePreset(activeAircraftId, presetId);
    if (created) {
      set({ selectedPresetId: created.id });
    }
  },

  reorderPresets: async (mode, orderedIds) => {
    const { activeAircraftId, profiles } = get();
    const current = profiles[activeAircraftId];
    if (current) {
      const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
      const nextPresets = current.presets.map((p) =>
        p.mode === mode && orderMap.has(p.id)
          ? { ...p, order: orderMap.get(p.id)! }
          : p
      );
      set({
        profiles: {
          ...profiles,
          [activeAircraftId]: { ...current, presets: nextPresets },
        },
      });
    }
    await window.dcsCam.reorderPresets(activeAircraftId, mode, orderedIds);
  },

  importStarterPresets: async () => {
    const { activeAircraftId } = get();
    await window.dcsCam.importStarterPresets(activeAircraftId);
  },

  importSnapViews: async () => {
    const { activeAircraftId } = get();
    return window.dcsCam.importSnapViews(activeAircraftId);
  },

  captureAsNewPreset: async (mode, attachMode, namePrefix) => {
    const { activeAircraftId, profiles, settings } = get();
    const pose = await window.dcsCam.captureCurrentView(mode, attachMode);
    const existing = profiles[activeAircraftId]?.presets ?? [];
    const sameModeCount = existing.filter((p) => p.mode === mode).length + 1;
    const isStaticWorld = mode === 'external' && attachMode === 'free';
    const baseName =
      namePrefix ?? (mode === 'internal' ? 'Cockpit' : isStaticWorld ? 'Static World' : 'External');
    const nameCount = namePrefix || isStaticWorld
      ? existing.filter((p) => p.name.startsWith(baseName)).length + 1
      : sameModeCount;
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
    await window.dcsCam.upsertPreset(activeAircraftId, preset);
    set({ selectedPresetId: preset.id });
    await window.dcsCam.activatePreset(activeAircraftId, preset.id);
  },

  dropStaticWorldCam: async () => {
    await window.dcsCam.dropStaticCam();
  },

  updatePresetFromCurrent: async (preset) => {
    const { activeAircraftId } = get();
    const pose = await window.dcsCam.captureCurrentView(
      preset.mode,
      preset.attachMode
    );
    await window.dcsCam.upsertPreset(activeAircraftId, { ...preset, pose });
  },

  streamLivePose: async (mode, attachMode, pose, internalViewType) => {
    await window.dcsCam.streamLivePose(mode, attachMode, pose, internalViewType);
  },

  setKeybind: async (action, binding) => {
    await window.dcsCam.setKeybind(action, binding);
  },

  resetDefaultKeybinds: async () => {
    await window.dcsCam.resetDefaultKeybinds();
  },

  startRecording: async (target) => {
    set({ recordingTarget: target });
    try {
      await window.dcsCam.startRecording(target);
    } catch (err) {
      set({ recordingTarget: null });
      throw err;
    }
  },

  cancelRecording: async () => {
    set({ recordingTarget: null });
    await window.dcsCam.cancelRecording();
  },

  updateSettings: async (partial) => {
    await window.dcsCam.updateSettings(partial);
  },

  setHeadtrackerHandoff: async (enabled) => {
    await window.dcsCam.setHeadtrackerHandoff(enabled);
  },

  activateDcsView: async (view) => {
    await window.dcsCam.activateDcsView(view);
  },

  resetCamera: async () => {
    await window.dcsCam.resetCamera();
  },

  toggleOverlay: async () => {
    const visible = await window.dcsCam.toggleOverlay();
    set({ overlayVisible: visible });
  },

  checkForUpdates: async () => {
    const status = await window.dcsCam.checkForUpdates();
    set({ updateStatus: status });
  },

  downloadUpdate: async () => {
    await window.dcsCam.downloadUpdate();
  },

  installUpdate: async () => {
    await window.dcsCam.installUpdate();
  },

  openReleasePage: async () => {
    await window.dcsCam.openReleasePage();
  },
}));
