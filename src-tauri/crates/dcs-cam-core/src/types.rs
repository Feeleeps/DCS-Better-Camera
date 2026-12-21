use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CameraMode {
    Internal,
    External,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InternalViewType {
    Pilot,
    Instrument,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExternalAttachMode {
    Rigid,
    Horizon,
    Orbit,
    Free,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EasingType {
    Linear,
    EaseInOut,
    SmoothDamp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DcsNativeView {
    F3,
    F5,
    F6,
    F7,
    F9,
    F10,
    F11,
    F12,
    Walkaround,
}

impl DcsNativeView {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::F3 => "f3",
            Self::F5 => "f5",
            Self::F6 => "f6",
            Self::F7 => "f7",
            Self::F9 => "f9",
            Self::F10 => "f10",
            Self::F11 => "f11",
            Self::F12 => "f12",
            Self::Walkaround => "walkaround",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraPose {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
    pub fov: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Basis3 {
    pub x: Vec3,
    pub y: Vec3,
    pub z: Vec3,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Position3 {
    pub p: Vec3,
    pub x: Vec3,
    pub y: Vec3,
    pub z: Vec3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ModifierKey {
    Ctrl,
    Alt,
    Shift,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MouseBindButton {
    Middle,
    Right,
    X1,
    X2,
}

impl MouseBindButton {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Middle => "middle",
            Self::Right => "right",
            Self::X1 => "x1",
            Self::X2 => "x2",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JoystickControl {
    Button,
    Pov,
}

impl JoystickControl {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Button => "button",
            Self::Pov => "pov",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum InputBinding {
    #[serde(rename_all = "camelCase")]
    Keyboard {
        vk_code: u32,
        modifiers: Vec<ModifierKey>,
        display: String,
    },
    #[serde(rename_all = "camelCase")]
    Mouse {
        button: MouseBindButton,
        modifiers: Vec<ModifierKey>,
        display: String,
    },
    #[serde(rename_all = "camelCase")]
    Joystick {
        joy_id: u32,
        device_name: String,
        control: JoystickControl,
        index: u32,
        display: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraPreset {
    pub id: String,
    pub name: String,
    pub mode: CameraMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub internal_view_type: Option<InternalViewType>,
    pub attach_mode: ExternalAttachMode,
    pub pose: CameraPose,
    pub transition_duration_ms: u32,
    pub easing: EasingType,
    pub release_to_headtracker: bool,
    pub include_in_cycle: bool,
    pub binding: Option<InputBinding>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extra_bindings: Vec<InputBinding>,
    pub order: i32,
}

impl CameraPreset {
    pub fn all_bindings(&self) -> Vec<&InputBinding> {
        let mut out = Vec::with_capacity(1 + self.extra_bindings.len());
        if let Some(b) = self.binding.as_ref() {
            out.push(b);
        }
        for b in &self.extra_bindings {
            out.push(b);
        }
        out
    }

    pub fn set_binding_at(&mut self, slot_index: usize, binding: Option<InputBinding>) {
        let mut list: Vec<InputBinding> = self.all_bindings().into_iter().cloned().collect();
        apply_binding_slot(&mut list, Some(slot_index), binding);
        self.binding = list.first().cloned();
        self.extra_bindings = if list.len() > 1 {
            list.into_iter().skip(1).collect()
        } else {
            Vec::new()
        };
    }

    pub fn clear_all_bindings(&mut self) {
        self.binding = None;
        self.extra_bindings.clear();
    }
}

pub fn apply_binding_slot(
    list: &mut Vec<InputBinding>,
    slot_index: Option<usize>,
    binding: Option<InputBinding>,
) {
    match binding {
        Some(new_b) => {
            if let Some(idx) = slot_index {
                if idx < list.len() {
                    list[idx] = new_b;
                } else {
                    list.push(new_b);
                }
            } else if list.is_empty() {
                list.push(new_b);
            } else {
                list[0] = new_b;
            }
            // Deduplicate while preserving first occurrence
            let mut deduped: Vec<InputBinding> = Vec::with_capacity(list.len());
            for item in list.drain(..) {
                if !deduped.iter().any(|existing| existing == &item) {
                    deduped.push(item);
                }
            }
            *list = deduped;
        }
        None => match slot_index {
            Some(idx) if idx < list.len() => {
                list.remove(idx);
            }
            None => list.clear(),
            _ => {}
        },
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AircraftProfile {
    pub aircraft_id: String,
    pub display_name: String,
    pub presets: Vec<CameraPreset>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileShareMetadata {
    pub version: u32,
    pub app: String,
    pub exported_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    pub bindings_included: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedProfileDocument {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub share_meta: Option<ProfileShareMetadata>,
    pub aircraft_id: String,
    pub display_name: String,
    pub presets: Vec<CameraPreset>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileExportOptions {
    #[serde(default)]
    pub include_bindings: bool,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProfileImportStrategy {
    Merge,
    Replace,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileImportOptions {
    #[serde(default)]
    pub target_aircraft_id: Option<String>,
    #[serde(default)]
    pub strategy: Option<ProfileImportStrategy>,
    #[serde(default)]
    pub include_bindings: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewPresetSummary {
    pub name: String,
    pub mode: CameraMode,
    pub attach_mode: ExternalAttachMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileImportPreview {
    pub aircraft_id: String,
    pub display_name: String,
    pub preset_count: usize,
    pub internal_count: usize,
    pub external_count: usize,
    pub bindings_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    pub preset_names: Vec<PreviewPresetSummary>,
    pub raw_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileImportResult {
    pub aircraft_id: String,
    pub display_name: String,
    pub imported_count: usize,
    pub updated_count: usize,
    pub total_count: usize,
    pub strategy: ProfileImportStrategy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ManipulationAction {
    MoveForward,
    MoveBackward,
    MoveLeft,
    MoveRight,
    MoveUp,
    MoveDown,
    PanLeft,
    PanRight,
    TiltUp,
    TiltDown,
    RollLeft,
    RollRight,
    ZoomIn,
    ZoomOut,
    MouseLookHold,
    SuppressWheelZoom,
    SpeedFast,
    SpeedSlow,
    SpeedIncrease,
    SpeedDecrease,
    ResetCamera,
    ToggleHeadtracker,
    ToggleOverlay,
    CapturePreset,
    NextInternal,
    PrevInternal,
    NextExternal,
    PrevExternal,
    DropStaticCam,
}

impl ManipulationAction {
    pub const ALL: [ManipulationAction; 29] = [
        Self::MoveForward,
        Self::MoveBackward,
        Self::MoveLeft,
        Self::MoveRight,
        Self::MoveUp,
        Self::MoveDown,
        Self::PanLeft,
        Self::PanRight,
        Self::TiltUp,
        Self::TiltDown,
        Self::RollLeft,
        Self::RollRight,
        Self::ZoomIn,
        Self::ZoomOut,
        Self::MouseLookHold,
        Self::SuppressWheelZoom,
        Self::SpeedFast,
        Self::SpeedSlow,
        Self::SpeedIncrease,
        Self::SpeedDecrease,
        Self::ResetCamera,
        Self::ToggleHeadtracker,
        Self::ToggleOverlay,
        Self::CapturePreset,
        Self::NextInternal,
        Self::PrevInternal,
        Self::NextExternal,
        Self::PrevExternal,
        Self::DropStaticCam,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::MoveForward => "moveForward",
            Self::MoveBackward => "moveBackward",
            Self::MoveLeft => "moveLeft",
            Self::MoveRight => "moveRight",
            Self::MoveUp => "moveUp",
            Self::MoveDown => "moveDown",
            Self::PanLeft => "panLeft",
            Self::PanRight => "panRight",
            Self::TiltUp => "tiltUp",
            Self::TiltDown => "tiltDown",
            Self::RollLeft => "rollLeft",
            Self::RollRight => "rollRight",
            Self::ZoomIn => "zoomIn",
            Self::ZoomOut => "zoomOut",
            Self::MouseLookHold => "mouseLookHold",
            Self::SuppressWheelZoom => "suppressWheelZoom",
            Self::SpeedFast => "speedFast",
            Self::SpeedSlow => "speedSlow",
            Self::SpeedIncrease => "speedIncrease",
            Self::SpeedDecrease => "speedDecrease",
            Self::ResetCamera => "resetCamera",
            Self::ToggleHeadtracker => "toggleHeadtracker",
            Self::ToggleOverlay => "toggleOverlay",
            Self::CapturePreset => "capturePreset",
            Self::NextInternal => "nextInternal",
            Self::PrevInternal => "prevInternal",
            Self::NextExternal => "nextExternal",
            Self::PrevExternal => "prevExternal",
            Self::DropStaticCam => "dropStaticCam",
        }
    }
}

pub type KeybindMap = BTreeMap<ManipulationAction, Vec<InputBinding>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StartupMode {
    Tray,
    Full,
    Compact,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraEffectsSettings {
    pub enabled: bool,
    pub turn_look_ahead: f64,
    pub g_force_movement: f64,
    pub touchdown_shake: f64,
    pub ground_roll_rumble: f64,
    pub airframe_buffet: f64,
    pub engine_vibration: f64,
    pub aero_drag_rumble: f64,
    pub carrier_ops_impulse: f64,
    pub weapon_recoil: f64,
}

fn default_move_speed_external() -> f64 {
    5.0
}

fn default_move_speed_static() -> f64 {
    10.0
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub tx_port: u16,
    pub rx_port: u16,
    pub only_when_dcs_focused: bool,
    pub suppress_bound_keys: bool,
    pub move_speed: f64,
    #[serde(default = "default_move_speed_external")]
    pub move_speed_external: f64,
    #[serde(default = "default_move_speed_static")]
    pub move_speed_static: f64,
    pub rotate_speed: f64,
    pub zoom_speed: f64,
    pub fast_multiplier: f64,
    pub slow_multiplier: f64,
    pub inertia: f64,
    pub mouse_sensitivity: f64,
    pub mouse_look_deadzone_px: f64,
    pub invert_mouse_x: bool,
    pub invert_mouse_y: bool,
    pub invert_wheel_zoom: bool,
    pub wheel_zoom_enabled: bool,
    pub default_transition_ms: u32,
    pub default_easing: EasingType,
    pub min_fov: f64,
    pub max_fov: f64,
    pub overlay_opacity: f64,
    pub always_on_top: bool,
    pub compact_mode: bool,
    pub startup_mode: StartupMode,
    pub onboarding_completed: bool,
    pub show_exact_metrics: bool,
    pub auto_hide_external_info_bar: bool,
    pub auto_pause_walkaround_seats: bool,
    pub auto_launch_with_dcs: bool,
    pub auto_close_with_dcs: bool,
    pub auto_check_updates: bool,
    pub custom_dcs_path: String,
    pub effects: CameraEffectsSettings,
    pub headtracker: HeadtrackerSettings,
}

impl AppSettings {
    pub fn move_speed_for(&self, mode: CameraMode, attach_mode: ExternalAttachMode) -> f64 {
        match (mode, attach_mode) {
            (CameraMode::Internal, _) => self.move_speed,
            (CameraMode::External, ExternalAttachMode::Free) => self.move_speed_static,
            (CameraMode::External, _) => self.move_speed_external,
        }
    }

    /// Returns (min, max, min_step) for the active camera type's move speed.
    pub fn move_speed_bounds(mode: CameraMode, attach_mode: ExternalAttachMode) -> (f64, f64, f64) {
        match (mode, attach_mode) {
            (CameraMode::Internal, _) => (0.1, 6.0, 0.1),
            (CameraMode::External, ExternalAttachMode::Free) => (1.0, 50.0, 0.5),
            (CameraMode::External, _) => (0.5, 20.0, 0.25),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeadtrackerSettings {
    pub enabled: bool,
    pub port: u16,
    pub position_scale: f64,
    pub rotation_scale: f64,
    pub invert_yaw: bool,
    pub invert_pitch: bool,
    pub invert_roll: bool,
    pub invert_x: bool,
    pub invert_y: bool,
    pub invert_z: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AircraftWorldState {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub heading: f64,
    pub pitch: f64,
    pub bank: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DcsTelemetry {
    pub connected: bool,
    pub source: String,
    pub dcs_time: f64,
    pub paused: bool,
    pub aircraft_name: String,
    pub active_mode: CameraMode,
    pub attach_mode: ExternalAttachMode,
    pub override_active: bool,
    pub headtracker_handoff: bool,
    pub commands_loaded: bool,
    pub active_preset_id: Option<String>,
    pub native_view: Option<DcsNativeView>,
    pub live_pose: CameraPose,
    pub aircraft_world: AircraftWorldState,
    pub packets_received: u64,
    pub last_packet_at: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstallStatus {
    NotInstalled,
    Installed,
    UpdateAvailable,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DcsInstallation {
    pub id: String,
    pub label: String,
    pub path: String,
    pub status: InstallStatus,
    pub export_lua_exists: bool,
    pub camera_keys_unbound: bool,
    pub camera_keys_backup_exists: bool,
    pub camera_keys_ready: bool,
    pub cockpit_range_expanded: bool,
    pub bookmarks_bar_hidden: bool,
    pub bookmarks_bar_patch_available: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClashTargetKind {
    Action,
    Preset,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BindingTargetRef {
    pub id: String,
    pub label: String,
    pub kind: ClashTargetKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BindingConflict {
    pub binding_display: String,
    pub targets: Vec<BindingTargetRef>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DcsKeyClash {
    pub target_id: String,
    pub target_kind: ClashTargetKind,
    pub target_label: String,
    pub binding_display: String,
    pub dcs_actions: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedJoystick {
    pub joy_id: u32,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InputStatus {
    pub hooks_active: bool,
    pub dcs_focused: bool,
    pub dcs_running: bool,
    pub connected_joysticks: Vec<ConnectedJoystick>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DcsWatcherStatus {
    pub supported: bool,
    pub enabled: bool,
    pub running: bool,
    pub startup_registered: bool,
    pub pid: Option<u32>,
    pub script_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePhase {
    Idle,
    Checking,
    Available,
    UpToDate,
    Downloading,
    Downloaded,
    Error,
    Unsupported,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateStatus {
    pub phase: UpdatePhase,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub download_percent: Option<u8>,
    pub is_portable: bool,
    pub release_url: String,
    pub last_checked_at: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppBootstrapState {
    pub profiles: BTreeMap<String, AircraftProfile>,
    pub active_aircraft_id: String,
    pub keybinds: KeybindMap,
    pub settings: AppSettings,
    pub telemetry: DcsTelemetry,
    pub installations: Vec<DcsInstallation>,
    pub input_status: InputStatus,
    pub watcher_status: DcsWatcherStatus,
    pub update_status: AppUpdateStatus,
    pub overlay_visible: bool,
    pub dcs_clashes: Vec<DcsKeyClash>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RecordingTarget {
    #[serde(rename_all = "camelCase")]
    Action {
        action: ManipulationAction,
        #[serde(default)]
        slot_index: Option<usize>,
    },
    #[serde(rename_all = "camelCase")]
    Preset {
        aircraft_id: String,
        preset_id: String,
        #[serde(default)]
        slot_index: Option<usize>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordingResult {
    pub cancelled: bool,
    pub binding: Option<InputBinding>,
    pub target: RecordingTarget,
}
