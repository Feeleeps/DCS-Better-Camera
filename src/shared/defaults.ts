import {
  AppSettings,
  AppUpdateStatus,
  CameraEffectsSettings,
  CameraPose,
  CameraPreset,
  DcsNativeView,
  DcsTelemetry,
  DcsWatcherStatus,
  InternalViewType,
  KeybindMap,
  ManipulationAction,
} from './types';

export const DCS_NATIVE_VIEWS: {
  id: DcsNativeView;
  keyLabel: string;
  label: string;
  title: string;
}[] = [
  { id: 'f3', keyLabel: 'F3', label: 'Fly-By', title: 'F3 Fly-By view' },
  { id: 'f5', keyLabel: 'F5', label: 'Nearest AC', title: 'F5 Nearest aircraft view' },
  { id: 'f6', keyLabel: 'F6', label: 'Weapon', title: 'F6 Released weapon view' },
  { id: 'f7', keyLabel: 'F7', label: 'Ground', title: 'F7 Ground unit view' },
  { id: 'f9', keyLabel: 'F9', label: 'Ship', title: 'F9 Ship view' },
  { id: 'f10', keyLabel: 'F10', label: 'Theater Map', title: 'F10 Theater map view' },
];

export const DEFAULT_POSE: CameraPose = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: -8,
  roll: 0,
  fov: 75,
};

export const DEFAULT_CAMERA_EFFECTS: CameraEffectsSettings = {
  enabled: true,
  turnLookAhead: 0.65,
  gForceMovement: 0.55,
  touchdownShake: 0.7,
  groundRollRumble: 0.5,
  airframeBuffet: 0.45,
  engineVibration: 0.45,
  aeroDragRumble: 0.5,
  carrierOpsImpulse: 0.75,
  weaponRecoil: 0.6,
};

export function inferInternalViewType(name: string): InternalViewType {
  if (/\b(pilot|copilot|co-pilot|first officer|hud|default view|flying|head|eye)\b/i.test(name)) {
    return 'pilot';
  }
  if (
    /\b(console|panel|overhead|pedestal|mcdu|fmc|cdu|mfd|ddi|ampcd|radio|switch|gauge|instrument|throttle|ufc|mirror)\b/i.test(
      name
    )
  ) {
    return 'instrument';
  }
  return 'pilot';
}

export function getPresetInternalViewType(
  preset: Pick<CameraPreset, 'name' | 'internalViewType'>
): InternalViewType {
  if (preset.internalViewType === 'pilot' || preset.internalViewType === 'instrument') {
    return preset.internalViewType;
  }
  return inferInternalViewType(preset.name);
}

export function isWalkaroundAircraft(aircraftId: string): boolean {
  return /c-?130/i.test(aircraftId);
}

export const DEFAULT_SETTINGS: AppSettings = {
  txPort: 16901,
  rxPort: 16902,
  onlyWhenDcsFocused: true,
  suppressBoundKeys: true,
  moveSpeed: 2.5,
  moveSpeedExternal: 5.0,
  moveSpeedStatic: 10.0,
  rotateSpeed: 65,
  zoomSpeed: 40,
  fastMultiplier: 3.5,
  slowMultiplier: 0.25,
  inertia: 0.14,
  mouseSensitivity: 0.22,
  mouseLookDeadzonePx: 8,
  invertMouseX: false,
  invertMouseY: false,
  invertWheelZoom: false,
  wheelZoomEnabled: true,
  defaultTransitionMs: 350,
  defaultEasing: 'easeInOut',
  minFov: 20,
  maxFov: 140,
  overlayOpacity: 0.92,
  alwaysOnTop: false,
  compactMode: true,
  startupMode: 'tray',
  onboardingCompleted: false,
  showExactMetrics: false,
  autoHideExternalInfoBar: true,
  autoPauseWalkaroundSeats: true,
  autoLaunchWithDcs: true,
  autoCloseWithDcs: false,
  autoCheckUpdates: true,
  customDcsPath: '',
  effects: { ...DEFAULT_CAMERA_EFFECTS },
  headtracker: {
    enabled: false,
    port: 4242,
    positionScale: 1.0,
    rotationScale: 1.0,
    invertYaw: false,
    invertPitch: false,
    invertRoll: false,
    invertX: false,
    invertY: false,
    invertZ: false,
  },
};

export const DEFAULT_KEYBINDS: KeybindMap = {
  moveForward: [{ kind: 'keyboard', vkCode: 0x57, modifiers: ['alt'], display: 'Alt+W' }],
  moveBackward: [{ kind: 'keyboard', vkCode: 0x53, modifiers: ['alt'], display: 'Alt+S' }],
  moveLeft: [{ kind: 'keyboard', vkCode: 0x41, modifiers: ['alt'], display: 'Alt+A' }],
  moveRight: [{ kind: 'keyboard', vkCode: 0x44, modifiers: ['alt'], display: 'Alt+D' }],
  moveUp: [{ kind: 'keyboard', vkCode: 0x45, modifiers: ['alt'], display: 'Alt+E' }],
  moveDown: [{ kind: 'keyboard', vkCode: 0x51, modifiers: ['alt'], display: 'Alt+Q' }],
  panLeft: [{ kind: 'keyboard', vkCode: 0x25, modifiers: ['alt'], display: 'Alt+Left' }],
  panRight: [{ kind: 'keyboard', vkCode: 0x27, modifiers: ['alt'], display: 'Alt+Right' }],
  tiltUp: [{ kind: 'keyboard', vkCode: 0x26, modifiers: ['alt'], display: 'Alt+Up' }],
  tiltDown: [{ kind: 'keyboard', vkCode: 0x28, modifiers: ['alt'], display: 'Alt+Down' }],
  rollLeft: [{ kind: 'keyboard', vkCode: 0x5a, modifiers: ['alt'], display: 'Alt+Z' }],
  rollRight: [{ kind: 'keyboard', vkCode: 0x58, modifiers: ['alt'], display: 'Alt+X' }],
  zoomIn: [{ kind: 'keyboard', vkCode: 0xbb, modifiers: ['alt'], display: 'Alt+=' }],
  zoomOut: [{ kind: 'keyboard', vkCode: 0xbd, modifiers: ['alt'], display: 'Alt+-' }],
  mouseLookHold: [{ kind: 'mouse', button: 'right', modifiers: [], display: 'Right Mouse' }],
  suppressWheelZoom: [],
  speedFast: [{ kind: 'keyboard', vkCode: 0x10, modifiers: [], display: 'Shift' }],
  speedSlow: [{ kind: 'keyboard', vkCode: 0x11, modifiers: [], display: 'Ctrl' }],
  speedIncrease: [],
  speedDecrease: [],
  resetCamera: [{ kind: 'keyboard', vkCode: 0x52, modifiers: ['alt'], display: 'Alt+R' }],
  toggleHeadtracker: [{ kind: 'keyboard', vkCode: 0x54, modifiers: ['alt'], display: 'Alt+T' }],
  toggleOverlay: [{ kind: 'keyboard', vkCode: 0x4f, modifiers: ['alt'], display: 'Alt+O' }],
  capturePreset: [{ kind: 'keyboard', vkCode: 0x4b, modifiers: ['alt'], display: 'Alt+K' }],
  nextInternal: [{ kind: 'keyboard', vkCode: 0xdd, modifiers: ['alt'], display: 'Alt+]' }],
  prevInternal: [{ kind: 'keyboard', vkCode: 0xdb, modifiers: ['alt'], display: 'Alt+[' }],
  nextExternal: [{ kind: 'keyboard', vkCode: 0xdd, modifiers: ['alt', 'shift'], display: 'Alt+Shift+]' }],
  prevExternal: [{ kind: 'keyboard', vkCode: 0xdb, modifiers: ['alt', 'shift'], display: 'Alt+Shift+[' }],
  dropStaticCam: [],
};

export interface ActionMeta {
  action: ManipulationAction;
  label: string;
  category: 'translation' | 'orientation' | 'modifiers' | 'system';
  description: string;
}

export const ACTION_METADATA: ActionMeta[] = [
  { action: 'moveForward', label: 'Move Forward', category: 'translation', description: 'Move forward along the view direction' },
  { action: 'moveBackward', label: 'Move Backward', category: 'translation', description: 'Move backward along the view direction' },
  { action: 'moveLeft', label: 'Move Left', category: 'translation', description: 'Slide left relative to the camera' },
  { action: 'moveRight', label: 'Move Right', category: 'translation', description: 'Slide right relative to the camera' },
  { action: 'moveUp', label: 'Move Up', category: 'translation', description: 'Move upward' },
  { action: 'moveDown', label: 'Move Down', category: 'translation', description: 'Move downward' },
  { action: 'panLeft', label: 'Look Left', category: 'orientation', description: 'Turn camera left' },
  { action: 'panRight', label: 'Look Right', category: 'orientation', description: 'Turn camera right' },
  { action: 'tiltUp', label: 'Look Up', category: 'orientation', description: 'Tilt camera upward' },
  { action: 'tiltDown', label: 'Look Down', category: 'orientation', description: 'Tilt camera downward' },
  { action: 'rollLeft', label: 'Roll Left', category: 'orientation', description: 'Tilt horizon counter-clockwise' },
  { action: 'rollRight', label: 'Roll Right', category: 'orientation', description: 'Tilt horizon clockwise' },
  { action: 'zoomIn', label: 'Zoom In', category: 'orientation', description: 'Zoom in closer' },
  { action: 'zoomOut', label: 'Zoom Out', category: 'orientation', description: 'Zoom out wider' },
  { action: 'mouseLookHold', label: 'Hold to Mouse-Look', category: 'modifiers', description: 'Hold while moving the mouse to look around' },
  { action: 'suppressWheelZoom', label: 'Pause Scroll Zoom (Hold)', category: 'modifiers', description: 'Hold to scroll cockpit knobs without zooming the camera' },
  { action: 'speedFast', label: 'Hold for Fast Speed', category: 'modifiers', description: 'Hold to move faster' },
  { action: 'speedSlow', label: 'Hold for Fine Speed', category: 'modifiers', description: 'Hold for slow, precise adjustments' },
  { action: 'speedIncrease', label: 'Increase Move Speed', category: 'modifiers', description: 'Step up base camera movement speed' },
  { action: 'speedDecrease', label: 'Decrease Move Speed', category: 'modifiers', description: 'Step down base camera movement speed' },
  { action: 'resetCamera', label: 'Return to Active View', category: 'system', description: 'Reset camera back to the active preset' },
  { action: 'toggleHeadtracker', label: 'Toggle TrackIR Hand-off', category: 'system', description: 'Pause or resume TrackIR head tracking' },
  { action: 'toggleOverlay', label: 'Show / Hide Window', category: 'system', description: 'Show or hide the compact window inside DCS' },
  { action: 'capturePreset', label: 'Save Current View', category: 'system', description: 'Save where you are looking as a new preset' },
  { action: 'nextInternal', label: 'Next Internal View', category: 'system', description: 'Cycle forward through cockpit views' },
  { action: 'prevInternal', label: 'Previous Internal View', category: 'system', description: 'Cycle backward through cockpit views' },
  { action: 'nextExternal', label: 'Next External View', category: 'system', description: 'Cycle forward through external views' },
  { action: 'prevExternal', label: 'Previous External View', category: 'system', description: 'Cycle backward through external views' },
  { action: 'dropStaticCam', label: 'Temp Static Camera', category: 'system', description: 'Drop a temporary static world camera behind your aircraft' },
];

export function createStarterPresets(): CameraPreset[] {
  return [
    {
      id: 'starter-pilot-default',
      name: 'Pilot Default',
      mode: 'internal',
      internalViewType: 'pilot',
      attachMode: 'rigid',
      pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: -8, roll: 0, fov: 75 },
      transitionDurationMs: 600,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 0,
    },
    {
      id: 'starter-hud-closeup',
      name: 'HUD Close-Up',
      mode: 'internal',
      internalViewType: 'pilot',
      attachMode: 'rigid',
      pose: { x: 0.22, y: 0.03, z: 0, yaw: 0, pitch: -4, roll: 0, fov: 52 },
      transitionDurationMs: 550,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 1,
    },
    {
      id: 'starter-left-console',
      name: 'Left Console',
      mode: 'internal',
      internalViewType: 'instrument',
      attachMode: 'rigid',
      pose: { x: 0.08, y: -0.08, z: -0.14, yaw: -48, pitch: -38, roll: 0, fov: 62 },
      transitionDurationMs: 650,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 2,
    },
    {
      id: 'starter-right-console',
      name: 'Right Console',
      mode: 'internal',
      internalViewType: 'instrument',
      attachMode: 'rigid',
      pose: { x: 0.08, y: -0.08, z: 0.14, yaw: 48, pitch: -38, roll: 0, fov: 62 },
      transitionDurationMs: 650,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 3,
    },
    {
      id: 'starter-tail-chase',
      name: 'Tail Chase',
      mode: 'external',
      attachMode: 'horizon',
      pose: { x: -16, y: 4.5, z: 0, yaw: 0, pitch: -12, roll: 0, fov: 65 },
      transitionDurationMs: 400,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 0,
    },
    {
      id: 'starter-wingtip-mount',
      name: 'Right Wingtip',
      mode: 'external',
      attachMode: 'rigid',
      pose: { x: -2.5, y: 0.6, z: 8.5, yaw: -72, pitch: -4, roll: 0, fov: 62 },
      transitionDurationMs: 350,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 1,
    },
    {
      id: 'starter-belly-cam',
      name: 'Belly / Gear Cam',
      mode: 'external',
      attachMode: 'rigid',
      pose: { x: 3.5, y: -2.2, z: 1.8, yaw: -155, pitch: 12, roll: 0, fov: 70 },
      transitionDurationMs: 350,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 2,
    },
    {
      id: 'starter-orbit-showcase',
      name: 'Orbit Showcase',
      mode: 'external',
      attachMode: 'orbit',
      pose: { x: 14, y: 5, z: 14, yaw: 0, pitch: 0, roll: 0, fov: 58 },
      transitionDurationMs: 450,
      easing: 'easeInOut',
      releaseToHeadtracker: false,
      includeInCycle: true,
      binding: null,
      order: 3,
    },
  ];
}

export function createDefaultWatcherStatus(): DcsWatcherStatus {
  return {
    supported: true,
    enabled: false,
    running: false,
    startupRegistered: false,
    pid: null,
    scriptPath: null,
    error: null,
  };
}

export function createDefaultUpdateStatus(currentVersion = '1.0.4'): AppUpdateStatus {
  return {
    phase: 'idle',
    currentVersion,
    latestVersion: null,
    releaseNotes: null,
    downloadPercent: null,
    isPortable: false,
    releaseUrl: 'https://github.com/Feeleeps/DCS-Better-Camera/releases/latest',
    lastCheckedAt: null,
    error: null,
  };
}

export function createInitialTelemetry(): DcsTelemetry {
  return {
    connected: false,
    source: 'none',
    dcsTime: 0,
    paused: false,
    aircraftName: 'FA-18C_hornet',
    activeMode: 'internal',
    attachMode: 'rigid',
    overrideActive: true,
    headtrackerHandoff: false,
    commandsLoaded: false,
    activePresetId: null,
    nativeView: null,
    livePose: { ...DEFAULT_POSE },
    aircraftWorld: { x: 0, y: 2000, z: 0, heading: 0, pitch: 0, bank: 0 },
    packetsReceived: 0,
    lastPacketAt: 0,
  };
}
