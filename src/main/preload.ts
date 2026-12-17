import { contextBridge, ipcRenderer } from 'electron';
import {
  AppBootstrapState,
  AppSettings,
  AppUpdateStatus,
  CameraMode,
  CameraPose,
  CameraPreset,
  DcsInstallation,
  DcsNativeView,
  DcsTelemetry,
  ExternalAttachMode,
  InputBinding,
  InputStatus,
  InternalViewType,
  KeybindMap,
  ManipulationAction,
  ProfileExportOptions,
  ProfileImportOptions,
  ProfileImportPreview,
  ProfileImportResult,
  RecordingResult,
  RecordingTarget,
} from '../shared/types';

export interface DcsCamApi {
  getBootstrapState: () => Promise<AppBootstrapState>;
  refreshState: () => Promise<AppBootstrapState>;
  setActiveAircraft: (aircraftId: string) => Promise<void>;
  activatePreset: (aircraftId: string, presetId: string) => Promise<void>;
  upsertPreset: (aircraftId: string, preset: CameraPreset) => Promise<void>;
  deletePreset: (aircraftId: string, presetId: string) => Promise<void>;
  duplicatePreset: (aircraftId: string, presetId: string) => Promise<CameraPreset | null>;
  reorderPresets: (aircraftId: string, mode: CameraMode, orderedIds: string[]) => Promise<void>;
  importStarterPresets: (aircraftId: string) => Promise<void>;
  importSnapViews: (aircraftId: string) => Promise<{ importedCount: number; sourcePath: string | null }>;
  exportProfileDialog: (
    aircraftId: string,
    options?: ProfileExportOptions
  ) => Promise<{ saved: boolean; fileName?: string }>;
  exportProfileCode: (
    aircraftId: string,
    options?: ProfileExportOptions
  ) => Promise<{ code: string }>;
  pickImportFile: () => Promise<{
    cancelled?: boolean;
    preview?: ProfileImportPreview;
    error?: string;
  }>;
  parseImportText: (
    rawText: string
  ) => Promise<{ preview?: ProfileImportPreview; error?: string }>;
  readClipboardPreview: () => Promise<{
    preview?: ProfileImportPreview;
    error?: string;
  }>;
  importApply: (
    rawText: string,
    options?: ProfileImportOptions
  ) => Promise<ProfileImportResult>;
  setTypingInInput: (typing: boolean) => Promise<void>;
  streamLivePose: (
    mode: CameraMode,
    attachMode: ExternalAttachMode,
    pose: CameraPose,
    internalViewType?: InternalViewType
  ) => Promise<void>;
  captureCurrentView: (mode: CameraMode, attachMode: ExternalAttachMode) => Promise<CameraPose>;
  dropStaticCam: () => Promise<void>;
  activateDcsView: (view: DcsNativeView) => Promise<void>;
  resetCamera: () => Promise<void>;
  setHeadtrackerHandoff: (enabled: boolean) => Promise<void>;
  setKeybind: (action: ManipulationAction, binding: InputBinding | null) => Promise<void>;
  resetDefaultKeybinds: () => Promise<void>;
  startRecording: (target: RecordingTarget) => Promise<void>;
  cancelRecording: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  detectInstallations: () => Promise<DcsInstallation[]>;
  installDcsScript: (dcsPath: string) => Promise<{ backupPath: string | null }>;
  uninstallDcsScript: (dcsPath: string) => Promise<void>;
  unbindDcsCameraKeys: (dcsPath: string) => Promise<{ modifiedCount: number }>;
  restoreDcsCameraKeys: (dcsPath: string) => Promise<{ restoredCount: number }>;
  expandCockpitRange: (dcsPath: string) => Promise<{ expanded: boolean }>;
  restoreCockpitRange: (dcsPath: string) => Promise<{ restored: boolean }>;
  browseDcsPath: () => Promise<string | null>;
  toggleOverlay: (force?: boolean) => Promise<boolean>;
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
  checkForUpdates: () => Promise<AppUpdateStatus>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  openReleasePage: () => Promise<void>;

  onTelemetry: (cb: (telemetry: DcsTelemetry) => void) => () => void;
  onStateUpdated: (cb: (state: AppBootstrapState) => void) => () => void;
  onRecordingResult: (cb: (res: RecordingResult) => void) => () => void;
  onInputStatus: (cb: (status: InputStatus) => void) => () => void;
  onUpdateStatus: (cb: (status: AppUpdateStatus) => void) => () => void;
  onActivePresetChanged: (cb: (presetId: string) => void) => () => void;
  onWindowFocus?: (cb: (focused: boolean) => void) => () => void;
}

const api: DcsCamApi = {
  getBootstrapState: () => ipcRenderer.invoke('app:getBootstrapState'),
  refreshState: () => ipcRenderer.invoke('app:refreshState'),
  setActiveAircraft: (aircraftId) => ipcRenderer.invoke('app:setActiveAircraft', aircraftId),
  activatePreset: (aircraftId, presetId) => ipcRenderer.invoke('camera:activatePreset', aircraftId, presetId),
  upsertPreset: (aircraftId, preset) => ipcRenderer.invoke('profile:upsertPreset', aircraftId, preset),
  deletePreset: (aircraftId, presetId) => ipcRenderer.invoke('profile:deletePreset', aircraftId, presetId),
  duplicatePreset: (aircraftId, presetId) => ipcRenderer.invoke('profile:duplicatePreset', aircraftId, presetId),
  reorderPresets: (aircraftId, mode, orderedIds) => ipcRenderer.invoke('profile:reorderPresets', aircraftId, mode, orderedIds),
  importStarterPresets: (aircraftId) => ipcRenderer.invoke('profile:importStarterPresets', aircraftId),
  importSnapViews: (aircraftId) => ipcRenderer.invoke('profile:importSnapViews', aircraftId),
  exportProfileDialog: (aircraftId, options) =>
    ipcRenderer.invoke('profile:exportDialog', aircraftId, options),
  exportProfileCode: (aircraftId, options) =>
    ipcRenderer.invoke('profile:exportCode', aircraftId, options),
  pickImportFile: () => ipcRenderer.invoke('profile:pickImportFile'),
  parseImportText: (rawText) => ipcRenderer.invoke('profile:parseImportText', rawText),
  readClipboardPreview: () => ipcRenderer.invoke('profile:readClipboardPreview'),
  importApply: (rawText, options) =>
    ipcRenderer.invoke('profile:importApply', rawText, options),
  setTypingInInput: (typing) => ipcRenderer.invoke('input:setTyping', typing),
  streamLivePose: (mode, attachMode, pose, internalViewType) =>
    ipcRenderer.invoke('camera:streamLivePose', mode, attachMode, pose, internalViewType),
  captureCurrentView: (mode, attachMode) => ipcRenderer.invoke('camera:captureCurrentView', mode, attachMode),
  dropStaticCam: () => ipcRenderer.invoke('camera:dropStaticCam'),
  activateDcsView: (view) => ipcRenderer.invoke('dcs:activateNativeView', view),
  resetCamera: () => ipcRenderer.invoke('camera:resetCamera'),
  setHeadtrackerHandoff: (enabled) => ipcRenderer.invoke('camera:setHeadtrackerHandoff', enabled),
  setKeybind: (action, binding) => ipcRenderer.invoke('keybinds:set', action, binding),
  resetDefaultKeybinds: () => ipcRenderer.invoke('keybinds:resetDefaults'),
  startRecording: (target) => ipcRenderer.invoke('input:startRecording', target),
  cancelRecording: () => ipcRenderer.invoke('input:cancelRecording'),
  updateSettings: (partial) => ipcRenderer.invoke('settings:update', partial),
  detectInstallations: () => ipcRenderer.invoke('dcs:detectInstallations'),
  installDcsScript: (dcsPath) => ipcRenderer.invoke('dcs:install', dcsPath),
  uninstallDcsScript: (dcsPath) => ipcRenderer.invoke('dcs:uninstall', dcsPath),
  unbindDcsCameraKeys: (dcsPath) => ipcRenderer.invoke('dcs:unbindCameraKeys', dcsPath),
  restoreDcsCameraKeys: (dcsPath) => ipcRenderer.invoke('dcs:restoreCameraKeys', dcsPath),
  expandCockpitRange: (dcsPath) => ipcRenderer.invoke('dcs:expandCockpitRange', dcsPath),
  restoreCockpitRange: (dcsPath) => ipcRenderer.invoke('dcs:restoreCockpitRange', dcsPath),
  browseDcsPath: () => ipcRenderer.invoke('dcs:browsePath'),
  toggleOverlay: (force) => ipcRenderer.invoke('window:toggleOverlay', force),
  windowControl: (action) => ipcRenderer.invoke('window:control', action),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  openReleasePage: () => ipcRenderer.invoke('updater:openReleasePage'),

  onTelemetry: (cb) => {
    const handler = (_: unknown, t: DcsTelemetry) => cb(t);
    ipcRenderer.on('event:telemetry', handler);
    return () => ipcRenderer.removeListener('event:telemetry', handler);
  },
  onStateUpdated: (cb) => {
    const handler = (_: unknown, s: AppBootstrapState) => cb(s);
    ipcRenderer.on('event:stateUpdated', handler);
    return () => ipcRenderer.removeListener('event:stateUpdated', handler);
  },
  onRecordingResult: (cb) => {
    const handler = (_: unknown, r: RecordingResult) => cb(r);
    ipcRenderer.on('event:recordingResult', handler);
    return () => ipcRenderer.removeListener('event:recordingResult', handler);
  },
  onInputStatus: (cb) => {
    const handler = (_: unknown, st: InputStatus) => cb(st);
    ipcRenderer.on('event:inputStatus', handler);
    return () => ipcRenderer.removeListener('event:inputStatus', handler);
  },
  onUpdateStatus: (cb) => {
    const handler = (_: unknown, st: AppUpdateStatus) => cb(st);
    ipcRenderer.on('event:updateStatus', handler);
    return () => ipcRenderer.removeListener('event:updateStatus', handler);
  },
  onActivePresetChanged: (cb) => {
    const handler = (_: unknown, presetId: string) => cb(presetId);
    ipcRenderer.on('event:activePresetChanged', handler);
    return () => ipcRenderer.removeListener('event:activePresetChanged', handler);
  },
  onWindowFocus: (cb) => {
    const handler = (_: unknown, focused: boolean) => cb(focused);
    ipcRenderer.on('event:windowFocus', handler);
    return () => ipcRenderer.removeListener('event:windowFocus', handler);
  },
};

contextBridge.exposeInMainWorld('dcsCam', api);
