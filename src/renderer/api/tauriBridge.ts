import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { DcsCamApi } from '../../shared/types';

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (err) {
    if (err instanceof Error) throw err;
    throw new Error(typeof err === 'string' ? err : String(err));
  }
}

function subscribe<T>(eventName: string, cb: (payload: T) => void): () => void {
  let active = true;
  let unlisten: (() => void) | null = null;
  listen<T>(eventName, (event) => {
    if (active) cb(event.payload);
  })
    .then((fn) => {
      if (!active) fn();
      else unlisten = fn;
    })
    .catch(() => {});

  return () => {
    active = false;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function startTauriWindowDrag(): void {
  if (!isTauriRuntime()) return;
  getCurrentWindow().startDragging().catch(() => {});
}

export function createTauriDcsCamApi(): DcsCamApi {
  return {
    getBootstrapState: () => call('app_get_bootstrap_state'),
    refreshState: () => call('app_refresh_state'),
    setActiveAircraft: (aircraftId) => call('app_set_active_aircraft', { aircraftId }),
    activatePreset: (aircraftId, presetId) =>
      call('camera_activate_preset', { aircraftId, presetId }),
    upsertPreset: (aircraftId, preset) =>
      call('profile_upsert_preset', { aircraftId, preset }),
    deletePreset: (aircraftId, presetId) =>
      call('profile_delete_preset', { aircraftId, presetId }),
    duplicatePreset: (aircraftId, presetId) =>
      call('profile_duplicate_preset', { aircraftId, presetId }),
    reorderPresets: (aircraftId, mode, orderedIds) =>
      call('profile_reorder_presets', { aircraftId, mode, orderedIds }),
    importStarterPresets: (aircraftId) =>
      call('profile_import_starter_presets', { aircraftId }),
    importSnapViews: (aircraftId) =>
      call('profile_import_snap_views', { aircraftId }),
    exportProfileDialog: (aircraftId, options) =>
      call('profile_export_dialog', { aircraftId, options }),
    exportProfileCode: (aircraftId, options) =>
      call('profile_export_code', { aircraftId, options }),
    pickImportFile: () => call('profile_pick_import_file'),
    parseImportText: (rawText) => call('profile_parse_import_text', { rawText }),
    readClipboardPreview: () => call('profile_read_clipboard_preview'),
    importApply: (rawText, options) =>
      call('profile_import_apply', { rawText, options }),
    setTypingInInput: (typing) => call('input_set_typing', { typing }),
    streamLivePose: (mode, attachMode, pose, internalViewType) =>
      call('camera_stream_live_pose', { mode, attachMode, pose, internalViewType }),
    captureCurrentView: (mode, attachMode) =>
      call('camera_capture_current_view', { mode, attachMode }),
    dropStaticCam: () => call('camera_drop_static_cam'),
    activateDcsView: (view) => call('dcs_activate_native_view', { view }),
    resetCamera: () => call('camera_reset_camera'),
    setHeadtrackerHandoff: (enabled) =>
      call('camera_set_headtracker_handoff', { enabled }),
    setKeybind: (action, binding, slotIndex) =>
      call('keybinds_set', { action, binding, slotIndex }),
    resetDefaultKeybinds: () => call('keybinds_reset_defaults'),
    startRecording: (target) => call('input_start_recording', { target }),
    cancelRecording: () => call('input_cancel_recording'),
    submitRecordingWebKey: (vkCode, isDown, ctrl, alt, shift) =>
      call('input_recording_web_key', { vkCode, isDown, ctrl, alt, shift }),
    submitWebHotkey: (vkCode, ctrl, alt, shift) =>
      call('input_web_hotkey', { vkCode, ctrl, alt, shift }),
    updateSettings: (partial) => call('settings_update', { partial }),
    detectInstallations: () => call('dcs_detect_installations'),
    installDcsScript: (dcsPath) => call('dcs_install', { dcsPath }),
    uninstallDcsScript: (dcsPath) => call('dcs_uninstall', { dcsPath }),
    unbindDcsCameraKeys: (dcsPath) => call('dcs_unbind_camera_keys', { dcsPath }),
    restoreDcsCameraKeys: (dcsPath) => call('dcs_restore_camera_keys', { dcsPath }),
    expandCockpitRange: (dcsPath) => call('dcs_expand_cockpit_range', { dcsPath }),
    restoreCockpitRange: (dcsPath) => call('dcs_restore_cockpit_range', { dcsPath }),
    hideBookmarksBar: (dcsPath) => call('dcs_hide_bookmarks_bar', { dcsPath }),
    restoreBookmarksBar: (dcsPath) => call('dcs_restore_bookmarks_bar', { dcsPath }),
    browseDcsPath: () => call('dcs_browse_path'),
    toggleOverlay: (force) => call('window_toggle_overlay', { force }),
    windowControl: (action) => call('window_control', { action }),
    checkForUpdates: () => call('updater_check'),
    downloadUpdate: () => call('updater_download'),
    installUpdate: () => call('updater_install'),
    openReleasePage: () => call('updater_open_release_page'),
    recenterHeadtracker: () => call('headtracker_recenter'),
    getHeadtrackerStatus: () => call('headtracker_status'),
    logError: (scope, message) => call('app_log_error', { scope, message }),
    openLogFolder: () => call('app_open_log_folder'),

    onTelemetry: (cb) => subscribe('event:telemetry', cb),
    onStateUpdated: (cb) => subscribe('event:stateUpdated', cb),
    onSettingsUpdated: (cb) => subscribe('event:settingsUpdated', cb),
    onRecordingResult: (cb) => subscribe('event:recordingResult', cb),
    onInputStatus: (cb) => subscribe('event:inputStatus', cb),
    onUpdateStatus: (cb) => subscribe('event:updateStatus', cb),
    onActivePresetChanged: (cb) => subscribe('event:activePresetChanged', cb),
    onWindowFocus: (cb) => subscribe('event:windowFocus', cb),
  };
}

export function installTauriBridgeIfNeeded(): void {
  if (typeof window !== 'undefined' && !window.dcsCam && isTauriRuntime()) {
    window.dcsCam = createTauriDcsCamApi();
  }
}
