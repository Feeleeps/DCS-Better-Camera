export type CameraMode = 'internal' | 'external';

export type InternalViewType = 'pilot' | 'instrument';

export type ExternalAttachMode = 'rigid' | 'horizon' | 'orbit' | 'free';

export type EasingType = 'linear' | 'easeInOut' | 'smoothDamp';

export type DcsNativeView = 'f3' | 'f5' | 'f6' | 'f7' | 'f9' | 'f10' | 'f11' | 'f12' | 'walkaround';

export interface CameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Basis3 {
  x: Vec3; // Forward
  y: Vec3; // Up
  z: Vec3; // Right
}

export interface Position3 {
  p: Vec3;
  x: Vec3;
  y: Vec3;
  z: Vec3;
}

export type ModifierKey = 'ctrl' | 'alt' | 'shift';

export type MouseBindButton = 'middle' | 'right' | 'x1' | 'x2';

export type InputBinding =
  | {
      kind: 'keyboard';
      vkCode: number;
      modifiers: ModifierKey[];
      display: string;
    }
  | {
      kind: 'mouse';
      button: MouseBindButton;
      modifiers: ModifierKey[];
      display: string;
    }
  | {
      kind: 'joystick';
      joyId: number;
      deviceName: string;
      control: 'button' | 'pov';
      index: number;
      display: string;
    };

export interface CameraPreset {
  id: string;
  name: string;
  mode: CameraMode;
  internalViewType?: InternalViewType;
  attachMode: ExternalAttachMode;
  pose: CameraPose;
  transitionDurationMs: number;
  easing: EasingType;
  releaseToHeadtracker: boolean;
  includeInCycle: boolean;
  binding: InputBinding | null;
  extraBindings?: InputBinding[];
  order: number;
}

export interface AircraftProfile {
  aircraftId: string;
  displayName: string;
  presets: CameraPreset[];
  updatedAt: string;
}

export interface ProfileShareMetadata {
  version: 1;
  app: 'DCS Better Camera';
  exportedAt: string;
  author?: string;
  notes?: string;
  bindingsIncluded: boolean;
}

export interface ExportedProfileDocument extends AircraftProfile {
  shareMeta?: ProfileShareMetadata;
}

export interface ProfileExportOptions {
  includeBindings?: boolean;
  author?: string;
  notes?: string;
}

export type ProfileImportStrategy = 'merge' | 'replace';

export interface ProfileImportOptions {
  targetAircraftId?: string;
  strategy?: ProfileImportStrategy;
  includeBindings?: boolean;
}

export interface ProfileImportPreview {
  aircraftId: string;
  displayName: string;
  presetCount: number;
  internalCount: number;
  externalCount: number;
  bindingsCount: number;
  author?: string;
  notes?: string;
  presetNames: { name: string; mode: CameraMode; attachMode: ExternalAttachMode }[];
  rawText: string;
}

export interface ProfileImportResult {
  aircraftId: string;
  displayName: string;
  importedCount: number;
  updatedCount: number;
  totalCount: number;
  strategy: ProfileImportStrategy;
}

export type ManipulationAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'moveUp'
  | 'moveDown'
  | 'panLeft'
  | 'panRight'
  | 'tiltUp'
  | 'tiltDown'
  | 'rollLeft'
  | 'rollRight'
  | 'zoomIn'
  | 'zoomOut'
  | 'mouseLookHold'
  | 'suppressWheelZoom'
  | 'speedFast'
  | 'speedSlow'
  | 'speedIncrease'
  | 'speedDecrease'
  | 'resetCamera'
  | 'toggleHeadtracker'
  | 'toggleOverlay'
  | 'capturePreset'
  | 'nextInternal'
  | 'prevInternal'
  | 'nextExternal'
  | 'prevExternal'
  | 'dropStaticCam';

export type KeybindMap = Record<ManipulationAction, InputBinding[]>;

export interface AppSettings {
  txPort: number;
  rxPort: number;
  onlyWhenDcsFocused: boolean;
  suppressBoundKeys: boolean;
  moveSpeed: number;
  moveSpeedExternal: number;
  moveSpeedStatic: number;
  rotateSpeed: number;
  zoomSpeed: number;
  fastMultiplier: number;
  slowMultiplier: number;
  inertia: number;
  mouseSensitivity: number;
  mouseLookDeadzonePx: number;
  invertMouseX: boolean;
  invertMouseY: boolean;
  invertWheelZoom: boolean;
  wheelZoomEnabled: boolean;
  defaultTransitionMs: number;
  defaultEasing: EasingType;
  minFov: number;
  maxFov: number;
  overlayOpacity: number;
  alwaysOnTop: boolean;
  compactMode: boolean;
  startupMode: StartupMode;
  onboardingCompleted: boolean;
  showExactMetrics: boolean;
  autoHideExternalInfoBar: boolean;
  autoPauseWalkaroundSeats: boolean;
  autoLaunchWithDcs: boolean;
  autoCloseWithDcs: boolean;
  autoCheckUpdates: boolean;
  customDcsPath: string;
  effects: CameraEffectsSettings;
  headtracker: HeadtrackerSettings;
}

export interface HeadtrackerSettings {
  enabled: boolean;
  port: number;
  positionScale: number;
  rotationScale: number;
  invertYaw: boolean;
  invertPitch: boolean;
  invertRoll: boolean;
  invertX: boolean;
  invertY: boolean;
  invertZ: boolean;
}

export interface HeadtrackerStatus {
  enabled: boolean;
  receiving: boolean;
  port: number;
  error: string | null;
}

export interface CameraEffectsSettings {
  enabled: boolean;
  turnLookAhead: number;
  gForceMovement: number;
  touchdownShake: number;
  groundRollRumble: number;
  airframeBuffet: number;
  engineVibration: number;
  aeroDragRumble: number;
  carrierOpsImpulse: number;
  weaponRecoil: number;
}

export type StartupMode = 'tray' | 'full' | 'compact';

export interface AircraftWorldState {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  bank: number;
}

export interface DcsTelemetry {
  connected: boolean;
  source: 'dcs' | 'none';
  dcsTime: number;
  paused: boolean;
  aircraftName: string;
  activeMode: CameraMode;
  attachMode: ExternalAttachMode;
  overrideActive: boolean;
  headtrackerHandoff: boolean;
  commandsLoaded: boolean;
  activePresetId: string | null;
  nativeView: DcsNativeView | null;
  livePose: CameraPose;
  aircraftWorld: AircraftWorldState;
  packetsReceived: number;
  lastPacketAt: number;
}

export interface DcsInstallation {
  id: string;
  label: string;
  path: string;
  status: 'not_installed' | 'installed' | 'update_available';
  exportLuaExists: boolean;
  cameraKeysUnbound: boolean;
  cameraKeysBackupExists: boolean;
  cameraKeysReady: boolean;
  cockpitRangeExpanded: boolean;
  bookmarksBarHidden: boolean;
  bookmarksBarPatchAvailable: boolean;
}

export interface BindingConflict {
  bindingDisplay: string;
  targets: {
    id: string;
    label: string;
    kind: 'action' | 'preset';
  }[];
}

export interface DcsKeyClash {
  targetId: string;
  targetKind: 'action' | 'preset';
  targetLabel: string;
  bindingDisplay: string;
  dcsActions: string[];
}

export interface InputStatus {
  hooksActive: boolean;
  dcsFocused: boolean;
  dcsRunning: boolean;
  connectedJoysticks: { joyId: number; name: string }[];
  error: string | null;
}

export interface DcsWatcherStatus {
  supported: boolean;
  enabled: boolean;
  running: boolean;
  startupRegistered: boolean;
  pid: number | null;
  scriptPath: string | null;
  error: string | null;
}

export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface AppUpdateStatus {
  phase: UpdatePhase;
  currentVersion: string;
  latestVersion: string | null;
  releaseNotes: string | null;
  downloadPercent: number | null;
  isPortable: boolean;
  releaseUrl: string;
  lastCheckedAt: string | null;
  error: string | null;
}

export interface AppBootstrapState {
  profiles: Record<string, AircraftProfile>;
  activeAircraftId: string;
  keybinds: KeybindMap;
  settings: AppSettings;
  telemetry: DcsTelemetry;
  installations: DcsInstallation[];
  inputStatus: InputStatus;
  watcherStatus: DcsWatcherStatus;
  updateStatus: AppUpdateStatus;
  overlayVisible: boolean;
  dcsClashes: DcsKeyClash[];
}

export type RecordingTarget =
  | { kind: 'action'; action: ManipulationAction; slotIndex?: number }
  | { kind: 'preset'; aircraftId: string; presetId: string; slotIndex?: number };

export interface RecordingResult {
  cancelled: boolean;
  binding: InputBinding | null;
  target: RecordingTarget;
}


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
  setKeybind: (
    action: ManipulationAction,
    binding: InputBinding | null,
    slotIndex?: number
  ) => Promise<void>;
  resetDefaultKeybinds: () => Promise<void>;
  startRecording: (target: RecordingTarget) => Promise<void>;
  cancelRecording: () => Promise<void>;
  submitRecordingWebKey?: (
    vkCode: number,
    isDown: boolean,
    ctrl: boolean,
    alt: boolean,
    shift: boolean
  ) => Promise<void>;
  submitWebHotkey?: (
    vkCode: number,
    ctrl: boolean,
    alt: boolean,
    shift: boolean
  ) => Promise<boolean>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  detectInstallations: () => Promise<DcsInstallation[]>;
  installDcsScript: (dcsPath: string) => Promise<{ backupPath: string | null }>;
  uninstallDcsScript: (dcsPath: string) => Promise<void>;
  unbindDcsCameraKeys: (dcsPath: string) => Promise<{ modifiedCount: number }>;
  restoreDcsCameraKeys: (dcsPath: string) => Promise<{ restoredCount: number }>;
  expandCockpitRange: (dcsPath: string) => Promise<{ expanded: boolean }>;
  restoreCockpitRange: (dcsPath: string) => Promise<{ restored: boolean }>;
  hideBookmarksBar: (dcsPath: string) => Promise<{ hidden: boolean }>;
  restoreBookmarksBar: (dcsPath: string) => Promise<{ restored: boolean }>;
  browseDcsPath: () => Promise<string | null>;
  toggleOverlay: (force?: boolean) => Promise<boolean>;
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
  checkForUpdates: () => Promise<AppUpdateStatus>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  openReleasePage: () => Promise<void>;
  recenterHeadtracker: () => Promise<void>;
  getHeadtrackerStatus: () => Promise<HeadtrackerStatus>;
  logError?: (scope: string, message: string) => Promise<void>;
  openLogFolder?: () => Promise<void>;

  onTelemetry: (cb: (telemetry: DcsTelemetry) => void) => () => void;
  onStateUpdated: (cb: (state: AppBootstrapState) => void) => () => void;
  onSettingsUpdated?: (cb: (settings: AppSettings) => void) => () => void;
  onRecordingResult: (cb: (res: RecordingResult) => void) => () => void;
  onInputStatus: (cb: (status: InputStatus) => void) => () => void;
  onUpdateStatus: (cb: (status: AppUpdateStatus) => void) => () => void;
  onActivePresetChanged: (cb: (presetId: string) => void) => () => void;
  onWindowFocus?: (cb: (focused: boolean) => void) => () => void;
}