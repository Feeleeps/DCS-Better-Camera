use crate::types::{
    AircraftWorldState, AppSettings, AppUpdateStatus, CameraEffectsSettings, CameraMode,
    CameraPose, CameraPreset, DcsTelemetry, DcsWatcherStatus, EasingType, ExternalAttachMode,
    InputBinding, InternalViewType, KeybindMap, ManipulationAction, ModifierKey, MouseBindButton,
    StartupMode, UpdatePhase,
};
use std::collections::BTreeMap;

pub const DEFAULT_POSE: CameraPose = CameraPose {
    x: 0.0,
    y: 0.0,
    z: 0.0,
    yaw: 0.0,
    pitch: -8.0,
    roll: 0.0,
    fov: 75.0,
};

pub const DEFAULT_CAMERA_EFFECTS: CameraEffectsSettings = CameraEffectsSettings {
    enabled: true,
    turn_look_ahead: 0.65,
    g_force_movement: 0.55,
    touchdown_shake: 0.7,
    ground_roll_rumble: 0.5,
    airframe_buffet: 0.45,
    engine_vibration: 0.45,
    aero_drag_rumble: 0.5,
    carrier_ops_impulse: 0.75,
    weapon_recoil: 0.6,
};

impl Default for CameraEffectsSettings {
    fn default() -> Self {
        DEFAULT_CAMERA_EFFECTS
    }
}

pub fn default_settings() -> AppSettings {
    AppSettings {
        tx_port: 16901,
        rx_port: 16902,
        only_when_dcs_focused: true,
        suppress_bound_keys: true,
        move_speed: 2.5,
        move_speed_external: 5.0,
        move_speed_static: 10.0,
        rotate_speed: 65.0,
        zoom_speed: 40.0,
        fast_multiplier: 3.5,
        slow_multiplier: 0.25,
        inertia: 0.14,
        mouse_sensitivity: 0.22,
        mouse_look_deadzone_px: 8.0,
        invert_mouse_x: false,
        invert_mouse_y: false,
        invert_wheel_zoom: false,
        wheel_zoom_enabled: true,
        default_transition_ms: 350,
        default_easing: EasingType::EaseInOut,
        min_fov: 20.0,
        max_fov: 140.0,
        overlay_opacity: 0.92,
        always_on_top: false,
        compact_mode: true,
        startup_mode: StartupMode::Tray,
        onboarding_completed: false,
        show_exact_metrics: false,
        auto_hide_external_info_bar: true,
        auto_pause_walkaround_seats: true,
        auto_launch_with_dcs: true,
        auto_close_with_dcs: false,
        auto_check_updates: true,
        custom_dcs_path: String::new(),
        effects: DEFAULT_CAMERA_EFFECTS,
        headtracker: default_headtracker_settings(),
    }
}

pub const fn default_headtracker_settings() -> crate::types::HeadtrackerSettings {
    crate::types::HeadtrackerSettings {
        enabled: false,
        port: 4242,
        position_scale: 1.0,
        rotation_scale: 1.0,
        invert_yaw: false,
        invert_pitch: false,
        invert_roll: false,
        invert_x: false,
        invert_y: false,
        invert_z: false,
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        default_settings()
    }
}

pub fn infer_internal_view_type(name: &str) -> InternalViewType {
    let lower = name.to_ascii_lowercase();
    let pilot_words = [
        "pilot",
        "copilot",
        "co-pilot",
        "first officer",
        "hud",
        "default view",
        "flying",
        "head",
        "eye",
    ];
    if contains_any_word(&lower, &pilot_words) {
        return InternalViewType::Pilot;
    }
    let inst_words = [
        "console",
        "panel",
        "overhead",
        "pedestal",
        "mcdu",
        "fmc",
        "cdu",
        "mfd",
        "ddi",
        "ampcd",
        "radio",
        "switch",
        "gauge",
        "instrument",
        "throttle",
        "ufc",
        "mirror",
    ];
    if contains_any_word(&lower, &inst_words) {
        return InternalViewType::Instrument;
    }
    InternalViewType::Pilot
}

fn contains_any_word(lower: &str, words: &[&str]) -> bool {
    for w in words {
        let mut start = 0;
        while let Some(pos) = lower[start..].find(w) {
            let abs = start + pos;
            let before_ok = abs == 0
                || !lower[..abs]
                    .chars()
                    .next_back()
                    .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
            let after_idx = abs + w.len();
            let after_ok = after_idx == lower.len()
                || !lower[after_idx..]
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_ascii_alphanumeric() || c == '_');
            if before_ok && after_ok {
                return true;
            }
            start = abs + 1;
        }
    }
    false
}

pub fn get_preset_internal_view_type(preset: &CameraPreset) -> InternalViewType {
    preset
        .internal_view_type
        .unwrap_or_else(|| infer_internal_view_type(&preset.name))
}

pub fn is_walkaround_aircraft(aircraft_id: &str) -> bool {
    let lower = aircraft_id.to_ascii_lowercase();
    lower.contains("c-130") || lower.contains("c130")
}

fn kb(vk_code: u32, modifiers: Vec<ModifierKey>, display: &str) -> Vec<InputBinding> {
    vec![InputBinding::Keyboard {
        vk_code,
        modifiers,
        display: display.to_string(),
    }]
}

pub fn default_keybinds() -> KeybindMap {
    let mut map = BTreeMap::new();
    map.insert(ManipulationAction::MoveForward, kb(0x57, vec![ModifierKey::Alt], "Alt+W"));
    map.insert(ManipulationAction::MoveBackward, kb(0x53, vec![ModifierKey::Alt], "Alt+S"));
    map.insert(ManipulationAction::MoveLeft, kb(0x41, vec![ModifierKey::Alt], "Alt+A"));
    map.insert(ManipulationAction::MoveRight, kb(0x44, vec![ModifierKey::Alt], "Alt+D"));
    map.insert(ManipulationAction::MoveUp, kb(0x45, vec![ModifierKey::Alt], "Alt+E"));
    map.insert(ManipulationAction::MoveDown, kb(0x51, vec![ModifierKey::Alt], "Alt+Q"));
    map.insert(ManipulationAction::PanLeft, kb(0x25, vec![ModifierKey::Alt], "Alt+Left"));
    map.insert(ManipulationAction::PanRight, kb(0x27, vec![ModifierKey::Alt], "Alt+Right"));
    map.insert(ManipulationAction::TiltUp, kb(0x26, vec![ModifierKey::Alt], "Alt+Up"));
    map.insert(ManipulationAction::TiltDown, kb(0x28, vec![ModifierKey::Alt], "Alt+Down"));
    map.insert(ManipulationAction::RollLeft, kb(0x5a, vec![ModifierKey::Alt], "Alt+Z"));
    map.insert(ManipulationAction::RollRight, kb(0x58, vec![ModifierKey::Alt], "Alt+X"));
    map.insert(ManipulationAction::ZoomIn, kb(0xbb, vec![ModifierKey::Alt], "Alt+="));
    map.insert(ManipulationAction::ZoomOut, kb(0xbd, vec![ModifierKey::Alt], "Alt+-"));
    map.insert(
        ManipulationAction::MouseLookHold,
        vec![InputBinding::Mouse {
            button: MouseBindButton::Right,
            modifiers: vec![],
            display: "Right Mouse".to_string(),
        }],
    );
    map.insert(ManipulationAction::SuppressWheelZoom, Vec::new());
    map.insert(ManipulationAction::SpeedFast, kb(0x10, vec![], "Shift"));
    map.insert(ManipulationAction::SpeedSlow, kb(0x11, vec![], "Ctrl"));
    map.insert(ManipulationAction::SpeedIncrease, Vec::new());
    map.insert(ManipulationAction::SpeedDecrease, Vec::new());
    map.insert(ManipulationAction::ResetCamera, kb(0x52, vec![ModifierKey::Alt], "Alt+R"));
    map.insert(ManipulationAction::ToggleHeadtracker, kb(0x54, vec![ModifierKey::Alt], "Alt+T"));
    map.insert(ManipulationAction::ToggleOverlay, kb(0x4f, vec![ModifierKey::Alt], "Alt+O"));
    map.insert(ManipulationAction::CapturePreset, kb(0x4b, vec![ModifierKey::Alt], "Alt+K"));
    map.insert(ManipulationAction::NextInternal, kb(0xdd, vec![ModifierKey::Alt], "Alt+]"));
    map.insert(ManipulationAction::PrevInternal, kb(0xdb, vec![ModifierKey::Alt], "Alt+["));
    map.insert(
        ManipulationAction::NextExternal,
        kb(0xdd, vec![ModifierKey::Alt, ModifierKey::Shift], "Alt+Shift+]"),
    );
    map.insert(
        ManipulationAction::PrevExternal,
        kb(0xdb, vec![ModifierKey::Alt, ModifierKey::Shift], "Alt+Shift+["),
    );
    map.insert(ManipulationAction::DropStaticCam, Vec::new());
    map
}

pub fn action_label(action: ManipulationAction) -> &'static str {
    match action {
        ManipulationAction::MoveForward => "Move Forward",
        ManipulationAction::MoveBackward => "Move Backward",
        ManipulationAction::MoveLeft => "Strafe Left",
        ManipulationAction::MoveRight => "Strafe Right",
        ManipulationAction::MoveUp => "Move Up",
        ManipulationAction::MoveDown => "Move Down",
        ManipulationAction::PanLeft => "Pan Left",
        ManipulationAction::PanRight => "Pan Right",
        ManipulationAction::TiltUp => "Tilt Up",
        ManipulationAction::TiltDown => "Tilt Down",
        ManipulationAction::RollLeft => "Roll Left",
        ManipulationAction::RollRight => "Roll Right",
        ManipulationAction::ZoomIn => "Zoom In (FOV -)",
        ManipulationAction::ZoomOut => "Zoom Out (FOV +)",
        ManipulationAction::MouseLookHold => "Hold to Mouse-Look",
        ManipulationAction::SuppressWheelZoom => "Pause Scroll Zoom (Hold)",
        ManipulationAction::SpeedFast => "Hold for Fast Speed",
        ManipulationAction::SpeedSlow => "Hold for Fine Speed",
        ManipulationAction::SpeedIncrease => "Increase Move Speed",
        ManipulationAction::SpeedDecrease => "Decrease Move Speed",
        ManipulationAction::ResetCamera => "Reset Camera",
        ManipulationAction::ToggleHeadtracker => "Toggle TrackIR Hand-off",
        ManipulationAction::ToggleOverlay => "Show / Hide UI",
        ManipulationAction::CapturePreset => "Capture Current View",
        ManipulationAction::NextInternal => "Next Internal View",
        ManipulationAction::PrevInternal => "Previous Internal View",
        ManipulationAction::NextExternal => "Next External View",
        ManipulationAction::PrevExternal => "Previous External View",
        ManipulationAction::DropStaticCam => "Drop Static World Cam",
    }
}

pub fn create_starter_presets() -> Vec<CameraPreset> {
    vec![
        CameraPreset {
            id: "starter-pilot-default".to_string(),
            name: "Pilot Default".to_string(),
            mode: CameraMode::Internal,
            internal_view_type: Some(InternalViewType::Pilot),
            attach_mode: ExternalAttachMode::Rigid,
            pose: CameraPose { x: 0.0, y: 0.0, z: 0.0, yaw: 0.0, pitch: -8.0, roll: 0.0, fov: 75.0 },
            transition_duration_ms: 600,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 0,
        },
        CameraPreset {
            id: "starter-hud-closeup".to_string(),
            name: "HUD Close-Up".to_string(),
            mode: CameraMode::Internal,
            internal_view_type: Some(InternalViewType::Pilot),
            attach_mode: ExternalAttachMode::Rigid,
            pose: CameraPose { x: 0.22, y: 0.03, z: 0.0, yaw: 0.0, pitch: -4.0, roll: 0.0, fov: 52.0 },
            transition_duration_ms: 550,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 1,
        },
        CameraPreset {
            id: "starter-left-console".to_string(),
            name: "Left Console".to_string(),
            mode: CameraMode::Internal,
            internal_view_type: Some(InternalViewType::Instrument),
            attach_mode: ExternalAttachMode::Rigid,
            pose: CameraPose { x: 0.08, y: -0.08, z: -0.14, yaw: -48.0, pitch: -38.0, roll: 0.0, fov: 62.0 },
            transition_duration_ms: 650,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 2,
        },
        CameraPreset {
            id: "starter-right-console".to_string(),
            name: "Right Console".to_string(),
            mode: CameraMode::Internal,
            internal_view_type: Some(InternalViewType::Instrument),
            attach_mode: ExternalAttachMode::Rigid,
            pose: CameraPose { x: 0.08, y: -0.08, z: 0.14, yaw: 48.0, pitch: -38.0, roll: 0.0, fov: 62.0 },
            transition_duration_ms: 650,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 3,
        },
        CameraPreset {
            id: "starter-tail-chase".to_string(),
            name: "Tail Chase".to_string(),
            mode: CameraMode::External,
            internal_view_type: None,
            attach_mode: ExternalAttachMode::Horizon,
            pose: CameraPose { x: -16.0, y: 4.5, z: 0.0, yaw: 0.0, pitch: -12.0, roll: 0.0, fov: 65.0 },
            transition_duration_ms: 400,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 0,
        },
        CameraPreset {
            id: "starter-wingtip-mount".to_string(),
            name: "Right Wingtip".to_string(),
            mode: CameraMode::External,
            internal_view_type: None,
            attach_mode: ExternalAttachMode::Rigid,
            pose: CameraPose { x: -2.5, y: 0.6, z: 8.5, yaw: -72.0, pitch: -4.0, roll: 0.0, fov: 62.0 },
            transition_duration_ms: 350,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 1,
        },
        CameraPreset {
            id: "starter-belly-cam".to_string(),
            name: "Belly / Gear Cam".to_string(),
            mode: CameraMode::External,
            internal_view_type: None,
            attach_mode: ExternalAttachMode::Rigid,
            pose: CameraPose { x: 3.5, y: -2.2, z: 1.8, yaw: -155.0, pitch: 12.0, roll: 0.0, fov: 70.0 },
            transition_duration_ms: 350,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 2,
        },
        CameraPreset {
            id: "starter-orbit-showcase".to_string(),
            name: "Orbit Showcase".to_string(),
            mode: CameraMode::External,
            internal_view_type: None,
            attach_mode: ExternalAttachMode::Orbit,
            pose: CameraPose { x: 14.0, y: 5.0, z: 14.0, yaw: 0.0, pitch: 0.0, roll: 0.0, fov: 58.0 },
            transition_duration_ms: 450,
            easing: EasingType::EaseInOut,
            release_to_headtracker: false,
            include_in_cycle: true,
            binding: None,
            extra_bindings: Vec::new(),
            order: 3,
        },
    ]
}

pub fn create_default_watcher_status() -> DcsWatcherStatus {
    DcsWatcherStatus {
        supported: cfg!(windows),
        enabled: false,
        running: false,
        startup_registered: false,
        pid: None,
        script_path: None,
        error: None,
    }
}

pub fn create_default_update_status(current_version: &str) -> AppUpdateStatus {
    AppUpdateStatus {
        phase: UpdatePhase::Idle,
        current_version: current_version.to_string(),
        latest_version: None,
        release_notes: None,
        download_percent: None,
        is_portable: false,
        release_url: "https://github.com/Feeleeps/DCS-Better-Camera/releases/latest".to_string(),
        last_checked_at: None,
        error: None,
    }
}

pub fn create_initial_telemetry() -> DcsTelemetry {
    DcsTelemetry {
        connected: false,
        source: "none".to_string(),
        dcs_time: 0.0,
        paused: false,
        aircraft_name: "FA-18C_hornet".to_string(),
        active_mode: CameraMode::Internal,
        attach_mode: ExternalAttachMode::Rigid,
        override_active: true,
        headtracker_handoff: false,
        commands_loaded: false,
        active_preset_id: None,
        native_view: None,
        live_pose: DEFAULT_POSE,
        aircraft_world: AircraftWorldState {
            x: 0.0,
            y: 2000.0,
            z: 0.0,
            heading: 0.0,
            pitch: 0.0,
            bank: 0.0,
        },
        packets_received: 0,
        last_packet_at: 0,
    }
}
