use dcs_cam_core::input_matcher::{format_modifiers_prefix, modifiers_equal, sort_modifiers};
use dcs_cam_core::types::{
    AppSettings, CameraMode, CameraPreset, DcsNativeView, InputBinding, InputStatus,
    JoystickControl, KeybindMap, ManipulationAction, ModifierKey, MouseBindButton,
    RecordingResult, RecordingTarget,
};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::udp_bridge::AxisRates;
use crate::vk_codes::{is_modifier_vk, normalize_vk_code, vk_to_modifier, vk_to_name};
use crate::win32_hook_thread::{
    HookEvent, SuppressedKeyCombo, SuppressedMouseCombo, Win32HookThread, WorkerConfig,
};

const POV_NAMES: [&str; 4] = ["Up", "Right", "Down", "Left"];

fn native_dcs_view_for_vk(vk: u32) -> Option<DcsNativeView> {
    match vk {
        0x72 => Some(DcsNativeView::F3),
        0x74 => Some(DcsNativeView::F5),
        0x75 => Some(DcsNativeView::F6),
        0x76 => Some(DcsNativeView::F7),
        0x78 => Some(DcsNativeView::F9),
        0x79 => Some(DcsNativeView::F10),
        0x7a => Some(DcsNativeView::F11),
        0x7b => Some(DcsNativeView::F12),
        _ => None,
    }
}

pub struct MouseLookDragFilter {
    active: bool,
    engaged: bool,
    accum_dx: f64,
    accum_dy: f64,
}

impl Default for MouseLookDragFilter {
    fn default() -> Self {
        Self {
            active: false,
            engaged: false,
            accum_dx: 0.0,
            accum_dy: 0.0,
        }
    }
}

impl MouseLookDragFilter {
    pub fn reset(&mut self) {
        self.active = false;
        self.engaged = false;
        self.accum_dx = 0.0;
        self.accum_dy = 0.0;
    }

    pub fn feed(&mut self, held: bool, dx: f64, dy: f64, deadzone_px: f64) -> (f64, f64) {
        if !held {
            self.reset();
            return (0.0, 0.0);
        }
        let threshold = deadzone_px.max(0.0);
        if !self.active {
            self.active = true;
            self.engaged = threshold <= 0.0;
            self.accum_dx = 0.0;
            self.accum_dy = 0.0;
        }
        if self.engaged {
            return (dx, dy);
        }
        self.accum_dx += dx;
        self.accum_dy += dy;
        if self.accum_dx.hypot(self.accum_dy) >= threshold {
            self.engaged = true;
            return (0.0, 0.0);
        }
        (0.0, 0.0)
    }
}

pub trait InputObserver: Send + Sync + 'static {
    fn on_status(&self, status: InputStatus);
    fn on_axis_input(&self, rates: AxisRates);
    fn on_native_dcs_view_key(&self, view: DcsNativeView);
    fn on_seat_key_pressed(&self, seat: u8);
    fn on_trigger_preset_cycle(&self, preset_ids: Vec<String>);
    fn on_trigger_action(&self, action: ManipulationAction);
    fn on_recording_result(&self, result: RecordingResult);
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum HotkeySource {
    Hook,
    Web,
}

struct InputState {
    held_vks: HashSet<u32>,
    held_mouse_buttons: HashSet<MouseBindButton>,
    held_joy_controls: HashSet<String>,
    pending_mouse_dx: f64,
    pending_mouse_dy: f64,
    pending_wheel_delta: f64,
    mouse_look_filter: MouseLookDragFilter,
    keybinds: KeybindMap,
    presets: Vec<CameraPreset>,
    settings: AppSettings,
    recording_target: Option<RecordingTarget>,
    pending_modifier_tap: Option<u32>,
    last_web_recorded_vk: Option<(u32, Instant)>,
    last_dispatched_vk: Option<(u32, HotkeySource, Instant)>,
    hook_recording: Option<Arc<AtomicBool>>,
    hook_joy_wheel_suppressed: Option<Arc<AtomicBool>>,
    app_focused: bool,
    typing_in_input: bool,
    native_view_paused: bool,
    active_mode: dcs_cam_core::types::CameraMode,
    active_attach_mode: dcs_cam_core::types::ExternalAttachMode,
    status: InputStatus,
    sent_zero_last_tick: bool,
}

impl InputState {
    fn sync_modifiers_from_web_excluding(
        &mut self,
        exclude_vk: u32,
        ctrl: bool,
        alt: bool,
        shift: bool,
    ) {
        if exclude_vk != 0x11 {
            if ctrl {
                self.held_vks.insert(0x11);
            } else {
                self.held_vks.remove(&0x11);
            }
        }
        if exclude_vk != 0x12 {
            if alt {
                self.held_vks.insert(0x12);
            } else {
                self.held_vks.remove(&0x12);
            }
        }
        if exclude_vk != 0x10 {
            if shift {
                self.held_vks.insert(0x10);
            } else {
                self.held_vks.remove(&0x10);
            }
        }
    }

    fn sync_modifiers_from_web(&mut self, ctrl: bool, alt: bool, shift: bool) {
        self.sync_modifiers_from_web_excluding(0, ctrl, alt, shift);
    }

    fn get_current_modifiers(&self) -> Vec<ModifierKey> {
        let mut mods = Vec::new();
        if self.held_vks.contains(&0x11) {
            mods.push(ModifierKey::Ctrl);
        }
        if self.held_vks.contains(&0x12) {
            mods.push(ModifierKey::Alt);
        }
        if self.held_vks.contains(&0x10) {
            mods.push(ModifierKey::Shift);
        }
        sort_modifiers(&mods)
    }

    fn is_input_allowed(&self) -> bool {
        if self.typing_in_input {
            return false;
        }
        if !self.settings.only_when_dcs_focused {
            return true;
        }
        self.status.dcs_focused
    }

    fn matches_edge(
        &self,
        binding: Option<&InputBinding>,
        edge: &EdgePayload,
    ) -> bool {
        let Some(b) = binding else {
            return false;
        };
        let mods = self.get_current_modifiers();
        match (b, edge) {
            (
                InputBinding::Keyboard {
                    vk_code,
                    modifiers,
                    ..
                },
                EdgePayload::Keyboard(vk),
            ) => *vk_code == *vk && modifiers_equal(modifiers, &mods),
            (
                InputBinding::Mouse {
                    button, modifiers, ..
                },
                EdgePayload::Mouse(btn),
            ) => *button == *btn && modifiers_equal(modifiers, &mods),
            (
                InputBinding::Joystick {
                    joy_id,
                    control,
                    index,
                    ..
                },
                EdgePayload::Joystick {
                    joy_id: j,
                    control: c,
                    index: i,
                },
            ) => *joy_id == *j && *control == *c && *index == *i,
            _ => false,
        }
    }

    fn is_binding_held(&self, binding: &InputBinding) -> bool {
        match binding {
            InputBinding::Keyboard {
                vk_code, modifiers, ..
            } => {
                if !self.held_vks.contains(vk_code) {
                    return false;
                }
                if is_modifier_vk(*vk_code) {
                    return true;
                }
                let cur_mods = self.get_current_modifiers();
                let mut speed_mods: Vec<ModifierKey> = Vec::new();
                for speed_action in [ManipulationAction::SpeedFast, ManipulationAction::SpeedSlow] {
                    if let Some(bindings) = self.keybinds.get(&speed_action) {
                        for b in bindings {
                            if let InputBinding::Keyboard { vk_code, .. } = b {
                                if let Some(m) = vk_to_modifier(*vk_code) {
                                    speed_mods.push(m);
                                }
                            }
                        }
                    }
                }

                for req in modifiers {
                    if !cur_mods.contains(req) {
                        return false;
                    }
                }
                for held in &cur_mods {
                    if !modifiers.contains(held) && !speed_mods.contains(held) {
                        return false;
                    }
                }
                true
            }
            InputBinding::Mouse { button, .. } => self.held_mouse_buttons.contains(button),
            InputBinding::Joystick {
                joy_id,
                control,
                index,
                ..
            } => {
                let key = format!("joy:{joy_id}:{}:{index}", control.as_str());
                self.held_joy_controls.contains(&key)
            }
        }
    }

    fn is_action_held(&self, action: ManipulationAction) -> bool {
        let Some(bindings) = self.keybinds.get(&action) else {
            return false;
        };
        bindings.iter().any(|b| self.is_binding_held(b))
    }

    fn sync_joy_wheel_suppressed(&self) {
        if let Some(flag) = &self.hook_joy_wheel_suppressed {
            let held = self
                .keybinds
                .get(&ManipulationAction::SuppressWheelZoom)
                .is_some_and(|bindings| {
                    bindings.iter().any(|b| {
                        matches!(b, InputBinding::Joystick { .. }) && self.is_binding_held(b)
                    })
                });
            flag.store(held, Ordering::Relaxed);
        }
    }

    fn finish_recording(
        &mut self,
        binding: Option<InputBinding>,
        cancelled: bool,
    ) -> Option<RecordingResult> {
        let target = self.recording_target.take()?;
        self.pending_modifier_tap = None;
        if let Some(flag) = &self.hook_recording {
            flag.store(false, Ordering::Relaxed);
        }
        Some(RecordingResult {
            cancelled,
            binding,
            target,
        })
    }

    fn record_key_event(&mut self, vk: u32, is_down: bool) -> Option<RecordingResult> {
        if self.recording_target.is_none() {
            return None;
        }
        if is_down {
            let was_held = self.held_vks.contains(&vk);
            self.held_vks.insert(vk);
            if vk == 0x1b {
                self.finish_recording(None, true)
            } else if is_modifier_vk(vk) {
                if !was_held {
                    self.pending_modifier_tap = if self.get_current_modifiers().len() == 1 {
                        Some(vk)
                    } else {
                        None
                    };
                }
                None
            } else {
                let mods = self.get_current_modifiers();
                let prefix = format_modifiers_prefix(&mods);
                let key_name = vk_to_name(vk);
                let display = if prefix.is_empty() {
                    key_name
                } else {
                    format!("{prefix}+{key_name}")
                };
                self.finish_recording(
                    Some(InputBinding::Keyboard {
                        vk_code: vk,
                        modifiers: mods,
                        display,
                    }),
                    false,
                )
            }
        } else {
            self.held_vks.remove(&vk);
            if self.pending_modifier_tap == Some(vk) {
                self.finish_recording(
                    Some(InputBinding::Keyboard {
                        vk_code: vk,
                        modifiers: Vec::new(),
                        display: vk_to_name(vk),
                    }),
                    false,
                )
            } else {
                None
            }
        }
    }

    fn build_worker_config(&self) -> WorkerConfig {
        let mut suppressed_keys = Vec::new();
        let mut suppressed_mouse = Vec::new();
        let mut collect = |b: Option<&InputBinding>| {
            let Some(binding) = b else {
                return;
            };
            match binding {
                InputBinding::Keyboard {
                    vk_code, modifiers, ..
                } if !is_modifier_vk(*vk_code) => {
                    suppressed_keys.push(SuppressedKeyCombo {
                        vk_code: *vk_code,
                        modifiers: sort_modifiers(modifiers),
                    });
                }
                InputBinding::Mouse {
                    button, modifiers, ..
                } => {
                    suppressed_mouse.push(SuppressedMouseCombo {
                        button: *button,
                        modifiers: sort_modifiers(modifiers),
                    });
                }
                _ => {}
            }
        };

        for bindings in self.keybinds.values() {
            for b in bindings {
                collect(Some(b));
            }
        }
        for preset in &self.presets {
            for b in preset.all_bindings() {
                collect(Some(b));
            }
        }

        let mouse_look_buttons = self
            .keybinds
            .get(&ManipulationAction::MouseLookHold)
            .map(|list| {
                list.iter()
                    .filter_map(|b| match b {
                        InputBinding::Mouse {
                            button, modifiers, ..
                        } if modifiers.is_empty() => Some(*button),
                        _ => None,
                    })
                    .collect()
            })
            .unwrap_or_default();

        let suppress_wheel_bindings = self
            .keybinds
            .get(&ManipulationAction::SuppressWheelZoom)
            .cloned()
            .unwrap_or_default();

        WorkerConfig {
            suppress_bound_keys: self.settings.suppress_bound_keys,
            wheel_zoom_enabled: self.settings.wheel_zoom_enabled,
            only_when_dcs_focused: self.settings.only_when_dcs_focused,
            native_view_paused: self.native_view_paused,
            mouse_look_buttons,
            mouse_look_deadzone_px: self.settings.mouse_look_deadzone_px,
            suppress_wheel_bindings,
            suppressed_keys,
            suppressed_mouse,
        }
    }
}

enum EdgePayload {
    Keyboard(u32),
    Mouse(MouseBindButton),
    Joystick {
        joy_id: u32,
        control: JoystickControl,
        index: u32,
    },
}

pub struct InputManager {
    state: Arc<Mutex<InputState>>,
    hook_thread: Win32HookThread,
    running: Arc<AtomicBool>,
    loop_thread: Mutex<Option<JoinHandle<()>>>,
}

impl InputManager {
    pub fn start<O: InputObserver>(
        keybinds: KeybindMap,
        settings: AppSettings,
        observer: Arc<O>,
    ) -> Self {
        let state = Arc::new(Mutex::new(InputState {
            held_vks: HashSet::new(),
            held_mouse_buttons: HashSet::new(),
            held_joy_controls: HashSet::new(),
            pending_mouse_dx: 0.0,
            pending_mouse_dy: 0.0,
            pending_wheel_delta: 0.0,
            mouse_look_filter: MouseLookDragFilter::default(),
            keybinds,
            presets: Vec::new(),
            settings,
            recording_target: None,
            pending_modifier_tap: None,
            last_web_recorded_vk: None,
            last_dispatched_vk: None,
            hook_recording: None,
            hook_joy_wheel_suppressed: None,
            app_focused: false,
            typing_in_input: false,
            native_view_paused: false,
            active_mode: dcs_cam_core::types::CameraMode::Internal,
            active_attach_mode: dcs_cam_core::types::ExternalAttachMode::Rigid,
            status: InputStatus {
                hooks_active: false,
                dcs_focused: false,
                dcs_running: false,
                connected_joysticks: Vec::new(),
                error: None,
            },
            sent_zero_last_tick: true,
        }));

        let initial_cfg = state.lock().unwrap().build_worker_config();
        let (tx, rx) = mpsc::channel();
        let hook_thread = Win32HookThread::start(tx, initial_cfg);
        {
            let mut st = state.lock().unwrap();
            st.hook_recording = Some(hook_thread.recording_flag());
            st.hook_joy_wheel_suppressed = Some(hook_thread.joy_wheel_suppressed_flag());
        }
        let running = Arc::new(AtomicBool::new(true));

        let st_clone = Arc::clone(&state);
        let run_clone = Arc::clone(&running);
        let obs_clone = observer;

        let loop_thread = thread::Builder::new()
            .name("dcs-input-manager".to_string())
            .spawn(move || run_manager_loop(st_clone, rx, run_clone, obs_clone))
            .ok();

        Self {
            state,
            hook_thread,
            running,
            loop_thread: Mutex::new(loop_thread),
        }
    }

    pub fn get_status(&self) -> InputStatus {
        self.state.lock().unwrap().status.clone()
    }

    pub fn update_config(
        &self,
        keybinds: KeybindMap,
        presets: Vec<CameraPreset>,
        settings: AppSettings,
    ) {
        let cfg = {
            let mut s = self.state.lock().unwrap();
            s.keybinds = keybinds;
            s.presets = presets;
            s.settings = settings;
            s.build_worker_config()
        };
        self.hook_thread.set_config(cfg);
    }

    pub fn set_native_view_paused(&self, paused: bool) {
        let cfg_opt = {
            let mut s = self.state.lock().unwrap();
            if s.native_view_paused == paused {
                None
            } else {
                s.native_view_paused = paused;
                if paused {
                    s.pending_mouse_dx = 0.0;
                    s.pending_mouse_dy = 0.0;
                    s.pending_wheel_delta = 0.0;
                }
                Some(s.build_worker_config())
            }
        };
        if let Some(cfg) = cfg_opt {
            self.hook_thread.set_config(cfg);
        }
    }

    pub fn set_app_focused(&self, focused: bool) {
        {
            let mut s = self.state.lock().unwrap();
            s.app_focused = focused;
            if focused {
                s.status.dcs_focused = false;
            } else {
                s.typing_in_input = false;
            }
        }
        if focused {
            self.hook_thread.force_dcs_unfocused();
        } else {
            self.hook_thread.set_typing_in_input(false);
        }
    }

    pub fn set_typing_in_input(&self, typing: bool) {
        self.state.lock().unwrap().typing_in_input = typing;
        self.hook_thread.set_typing_in_input(typing);
    }

    pub fn set_telemetry_connected(&self, connected: bool) {
        self.hook_thread.set_telemetry_connected(connected);
    }

    pub fn set_external_view_active(&self, active: bool) {
        self.hook_thread.set_external_view_active(active);
    }

    pub fn set_active_camera(
        &self,
        mode: dcs_cam_core::types::CameraMode,
        attach_mode: dcs_cam_core::types::ExternalAttachMode,
    ) {
        let mut s = self.state.lock().unwrap();
        if s.active_mode != mode || s.active_attach_mode != attach_mode {
            s.active_mode = mode;
            s.active_attach_mode = attach_mode;
        }
    }

    pub fn start_recording(&self, target: RecordingTarget) {
        {
            let mut s = self.state.lock().unwrap();
            s.recording_target = Some(target);
            s.pending_modifier_tap = None;
            s.last_web_recorded_vk = None;
            s.held_vks.clear();
        }
        self.hook_thread.set_recording(true);
    }

    pub fn handle_web_recording_key<O: InputObserver>(
        &self,
        vk_code: u32,
        is_down: bool,
        ctrl: bool,
        alt: bool,
        shift: bool,
        observer: &O,
    ) {
        handle_web_recording_key_state(
            &self.state,
            observer,
            vk_code,
            is_down,
            ctrl,
            alt,
            shift,
        );
    }

    pub fn handle_web_hotkey<O: InputObserver>(
        &self,
        vk_code: u32,
        ctrl: bool,
        alt: bool,
        shift: bool,
        observer: &O,
    ) -> bool {
        handle_web_hotkey_state(&self.state, observer, vk_code, ctrl, alt, shift)
    }

    pub fn cancel_recording<O: InputObserver>(&self, observer: &O) {
        let res = self.state.lock().unwrap().finish_recording(None, true);
        if let Some(r) = res {
            self.hook_thread.set_recording(false);
            observer.on_recording_result(r);
        }
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::Relaxed);
        self.hook_thread.stop();
        let h = self.loop_thread.lock().ok().and_then(|mut g| g.take());
        if let Some(h) = h {
            let _ = h.join();
        }
    }
}

impl Drop for InputManager {
    fn drop(&mut self) {
        self.stop();
    }
}

fn run_manager_loop<O: InputObserver>(
    state: Arc<Mutex<InputState>>,
    rx: Receiver<HookEvent>,
    running: Arc<AtomicBool>,
    observer: Arc<O>,
) {
    while running.load(Ordering::Relaxed) {
        while let Ok(ev) = rx.try_recv() {
            process_hook_event(&state, &*observer, ev);
        }
        tick_axis_loop(&state, &*observer);
        thread::sleep(Duration::from_millis(16));
    }
}

fn handle_web_recording_key_state<O: InputObserver>(
    state: &Arc<Mutex<InputState>>,
    observer: &O,
    raw_vk: u32,
    is_down: bool,
    ctrl: bool,
    alt: bool,
    shift: bool,
) {
    let vk = normalize_vk_code(raw_vk);
    if vk == 0 {
        return;
    }
    let rec = {
        let mut s = state.lock().unwrap();
        if s.recording_target.is_none() {
            return;
        }
        s.sync_modifiers_from_web_excluding(vk, ctrl, alt, shift);
        let res = s.record_key_event(vk, is_down);
        if res.is_some() && is_down {
            s.last_web_recorded_vk = Some((vk, Instant::now()));
        }
        res
    };
    if let Some(r) = rec {
        observer.on_recording_result(r);
    }
}

fn evaluate_bound_triggers(
    s: &mut InputState,
    edge: &EdgePayload,
) -> (Option<Vec<String>>, Vec<ManipulationAction>) {
    if s.is_input_allowed() || (s.app_focused && !s.typing_in_input) {
        if let Some(ids) = check_preset_cycle(s, edge) {
            return (Some(ids), Vec::new());
        }
        let actions = collect_discrete_actions(s, edge);
        return (None, actions);
    }
    if check_overlay_trigger(s, edge) {
        return (None, vec![ManipulationAction::ToggleOverlay]);
    }
    (None, Vec::new())
}

fn handle_web_hotkey_state<O: InputObserver>(
    state: &Arc<Mutex<InputState>>,
    observer: &O,
    raw_vk: u32,
    ctrl: bool,
    alt: bool,
    shift: bool,
) -> bool {
    let vk = normalize_vk_code(raw_vk);
    if vk == 0 || is_modifier_vk(vk) {
        return false;
    }
    enum WebOutcome {
        None,
        PresetCycle(Vec<String>),
        Actions(Vec<ManipulationAction>),
    }
    let outcome = {
        let mut s = state.lock().unwrap();
        if s.recording_target.is_some() || s.typing_in_input {
            WebOutcome::None
        } else {
            let suppressed_recent_hook = matches!(
                s.last_dispatched_vk,
                Some((d_vk, HotkeySource::Hook, at))
                    if d_vk == vk && at.elapsed() < Duration::from_millis(150)
            );
            if suppressed_recent_hook {
                s.last_dispatched_vk = None;
                WebOutcome::None
            } else {
                s.sync_modifiers_from_web(ctrl, alt, shift);
                let edge = EdgePayload::Keyboard(vk);
                let (presets, actions) = evaluate_bound_triggers(&mut s, &edge);
                if let Some(ids) = presets {
                    s.last_dispatched_vk = Some((vk, HotkeySource::Web, Instant::now()));
                    WebOutcome::PresetCycle(ids)
                } else if !actions.is_empty() {
                    s.last_dispatched_vk = Some((vk, HotkeySource::Web, Instant::now()));
                    WebOutcome::Actions(actions)
                } else {
                    WebOutcome::None
                }
            }
        }
    };
    match outcome {
        WebOutcome::None => false,
        WebOutcome::PresetCycle(ids) => {
            observer.on_trigger_preset_cycle(ids);
            true
        }
        WebOutcome::Actions(acts) => {
            for a in acts {
                observer.on_trigger_action(a);
            }
            true
        }
    }
}

fn process_hook_event<O: InputObserver>(
    state: &Arc<Mutex<InputState>>,
    observer: &O,
    ev: HookEvent,
) {
    match ev {
        HookEvent::Status {
            hooks_active,
            error,
        } => {
            let st = {
                let mut s = state.lock().unwrap();
                s.status.hooks_active = hooks_active;
                s.status.error = error;
                s.status.clone()
            };
            observer.on_status(st);
        }
        HookEvent::DcsFocus(focused) => {
            let st = {
                let mut s = state.lock().unwrap();
                s.status.dcs_focused = focused;
                s.status.clone()
            };
            observer.on_status(st);
        }
        HookEvent::DcsRunning(dcs_running) => {
            let st = {
                let mut s = state.lock().unwrap();
                s.status.dcs_running = dcs_running;
                s.status.clone()
            };
            observer.on_status(st);
        }
        HookEvent::JoyDevices(devices) => {
            let st = {
                let mut s = state.lock().unwrap();
                s.status.connected_joysticks = devices;
                s.status.clone()
            };
            observer.on_status(st);
        }
        HookEvent::KeyDown(raw_vk) => {
            let vk = normalize_vk_code(raw_vk);
            enum KeyOutcome {
                None,
                RecResult(RecordingResult),
                PresetCycle(Vec<String>),
                Actions(Vec<ManipulationAction>),
                NativeView(DcsNativeView),
                SeatKey(u8),
            }
            let outcome = {
                let mut s = state.lock().unwrap();
                let was_held = s.held_vks.contains(&vk);

                if s.recording_target.is_some() {
                    s.record_key_event(vk, true)
                        .map(KeyOutcome::RecResult)
                        .unwrap_or(KeyOutcome::None)
                } else {
                    s.held_vks.insert(vk);
                    let suppressed_recent_web_rec = match s.last_web_recorded_vk {
                        Some((rec_vk, at))
                            if rec_vk == vk && at.elapsed() < Duration::from_millis(150) =>
                        {
                            s.last_web_recorded_vk = None;
                            true
                        }
                        _ => false,
                    };
                    let suppressed_recent_web_hotkey = match s.last_dispatched_vk {
                        Some((d_vk, HotkeySource::Web, at))
                            if d_vk == vk && at.elapsed() < Duration::from_millis(150) =>
                        {
                            s.last_dispatched_vk = None;
                            true
                        }
                        _ => false,
                    };
                    if suppressed_recent_web_rec || suppressed_recent_web_hotkey || was_held {
                        KeyOutcome::None
                    } else {
                        let edge = EdgePayload::Keyboard(vk);
                        let (presets, actions) = evaluate_bound_triggers(&mut s, &edge);
                        if let Some(ids) = presets {
                            s.last_dispatched_vk =
                                Some((vk, HotkeySource::Hook, Instant::now()));
                            KeyOutcome::PresetCycle(ids)
                        } else if !actions.is_empty() {
                            s.last_dispatched_vk =
                                Some((vk, HotkeySource::Hook, Instant::now()));
                            KeyOutcome::Actions(actions)
                        } else if s.is_input_allowed() {
                            if let Some(nv) = native_dcs_view_for_vk(vk) {
                                if s.get_current_modifiers().is_empty() {
                                    s.native_view_paused = true;
                                    KeyOutcome::NativeView(nv)
                                } else {
                                    KeyOutcome::None
                                }
                            } else if s.get_current_modifiers().is_empty()
                                && (0x31..=0x35).contains(&vk)
                            {
                                KeyOutcome::SeatKey((vk - 0x30) as u8)
                            } else {
                                KeyOutcome::None
                            }
                        } else {
                            KeyOutcome::None
                        }
                    }
                }
            };

            match outcome {
                KeyOutcome::None => {}
                KeyOutcome::RecResult(r) => observer.on_recording_result(r),
                KeyOutcome::PresetCycle(ids) => observer.on_trigger_preset_cycle(ids),
                KeyOutcome::Actions(acts) => {
                    for a in acts {
                        observer.on_trigger_action(a);
                    }
                }
                KeyOutcome::NativeView(nv) => observer.on_native_dcs_view_key(nv),
                KeyOutcome::SeatKey(seat) => observer.on_seat_key_pressed(seat),
            }
        }
        HookEvent::KeyUp(raw_vk) => {
            let vk = normalize_vk_code(raw_vk);
            let rec = {
                let mut s = state.lock().unwrap();
                if s.recording_target.is_some() {
                    s.record_key_event(vk, false)
                } else {
                    s.held_vks.remove(&vk);
                    None
                }
            };
            if let Some(r) = rec {
                observer.on_recording_result(r);
            }
        }
        HookEvent::MouseDown(btn) => {
            enum MouseOutcome {
                None,
                RecResult(RecordingResult),
                PresetCycle(Vec<String>),
                Actions(Vec<ManipulationAction>),
            }
            let outcome = {
                let mut s = state.lock().unwrap();
                let was_held = s.held_mouse_buttons.contains(&btn);
                s.held_mouse_buttons.insert(btn);
                if s.recording_target.is_some() {
                    let mods = s.get_current_modifiers();
                    let prefix = format_modifiers_prefix(&mods);
                    let label = match btn {
                        MouseBindButton::Middle => "Middle Mouse",
                        MouseBindButton::Right => "Right Mouse",
                        MouseBindButton::X1 => "Mouse 4",
                        MouseBindButton::X2 => "Mouse 5",
                    };
                    let display = if prefix.is_empty() {
                        label.to_string()
                    } else {
                        format!("{prefix}+{label}")
                    };
                    s.finish_recording(
                        Some(InputBinding::Mouse {
                            button: btn,
                            modifiers: mods,
                            display,
                        }),
                        false,
                    )
                    .map(MouseOutcome::RecResult)
                    .unwrap_or(MouseOutcome::None)
                } else if !was_held {
                    let edge = EdgePayload::Mouse(btn);
                    let (presets, acts) = evaluate_bound_triggers(&mut s, &edge);
                    if let Some(ids) = presets {
                        MouseOutcome::PresetCycle(ids)
                    } else if !acts.is_empty() {
                        MouseOutcome::Actions(acts)
                    } else {
                        MouseOutcome::None
                    }
                } else {
                    MouseOutcome::None
                }
            };
            match outcome {
                MouseOutcome::None => {}
                MouseOutcome::RecResult(r) => observer.on_recording_result(r),
                MouseOutcome::PresetCycle(ids) => observer.on_trigger_preset_cycle(ids),
                MouseOutcome::Actions(acts) => {
                    for a in acts {
                        observer.on_trigger_action(a);
                    }
                }
            }
        }
        HookEvent::MouseUp(btn) => {
            let mut s = state.lock().unwrap();
            s.held_mouse_buttons.remove(&btn);
            if !s.is_action_held(ManipulationAction::MouseLookHold) {
                s.mouse_look_filter.reset();
            }
        }
        HookEvent::MouseMove { dx, dy } => {
            let mut s = state.lock().unwrap();
            if s.recording_target.is_none() && !s.native_view_paused && s.is_input_allowed() {
                let held = s.is_action_held(ManipulationAction::MouseLookHold);
                let deadzone = s.settings.mouse_look_deadzone_px;
                let (fdx, fdy) = s
                    .mouse_look_filter
                    .feed(held, dx as f64, dy as f64, deadzone);
                if fdx != 0.0 || fdy != 0.0 {
                    s.pending_mouse_dx += fdx;
                    s.pending_mouse_dy += fdy;
                }
            } else {
                s.mouse_look_filter.reset();
            }
        }
        HookEvent::MouseWheel(delta) => {
            let mut s = state.lock().unwrap();
            if s.recording_target.is_none() && !s.native_view_paused && s.is_input_allowed() {
                if !s.is_action_held(ManipulationAction::SuppressWheelZoom)
                    && (s.settings.wheel_zoom_enabled
                        || s.is_action_held(ManipulationAction::MouseLookHold))
                {
                    s.pending_wheel_delta += delta as f64;
                }
            }
        }
        HookEvent::JoyButtonDown {
            joy_id,
            device_name,
            button,
        } => {
            handle_joy_down(
                state,
                observer,
                joy_id,
                device_name,
                JoystickControl::Button,
                button,
            );
        }
        HookEvent::JoyButtonUp { joy_id, button } => {
            let key = format!("joy:{joy_id}:button:{button}");
            let mut s = state.lock().unwrap();
            s.held_joy_controls.remove(&key);
            s.sync_joy_wheel_suppressed();
        }
        HookEvent::JoyPovDown {
            joy_id,
            device_name,
            dir,
        } => {
            handle_joy_down(
                state,
                observer,
                joy_id,
                device_name,
                JoystickControl::Pov,
                dir,
            );
        }
        HookEvent::JoyPovUp { joy_id, dir } => {
            let key = format!("joy:{joy_id}:pov:{dir}");
            let mut s = state.lock().unwrap();
            s.held_joy_controls.remove(&key);
            s.sync_joy_wheel_suppressed();
        }
    }
}

fn handle_joy_down<O: InputObserver>(
    state: &Arc<Mutex<InputState>>,
    observer: &O,
    joy_id: u32,
    device_name: String,
    control: JoystickControl,
    index: u32,
) {
    enum JoyOutcome {
        None,
        RecResult(RecordingResult),
        PresetCycle(Vec<String>),
        Actions(Vec<ManipulationAction>),
    }
    let outcome = {
        let mut s = state.lock().unwrap();
        let key = format!("joy:{joy_id}:{}:{index}", control.as_str());
        let was_held = s.held_joy_controls.contains(&key);
        s.held_joy_controls.insert(key);
        s.sync_joy_wheel_suppressed();
        if s.recording_target.is_some() {
            let display = match control {
                JoystickControl::Button => format!("{device_name} Btn {index}"),
                JoystickControl::Pov => format!(
                    "{device_name} POV {}",
                    POV_NAMES.get(index as usize).copied().unwrap_or("?")
                ),
            };
            s.finish_recording(
                Some(InputBinding::Joystick {
                    joy_id,
                    device_name,
                    control,
                    index,
                    display,
                }),
                false,
            )
            .map(JoyOutcome::RecResult)
            .unwrap_or(JoyOutcome::None)
        } else if !was_held || control == JoystickControl::Pov {
            let edge = EdgePayload::Joystick {
                joy_id,
                control,
                index,
            };
            let (presets, acts) = evaluate_bound_triggers(&mut s, &edge);
            if let Some(ids) = presets {
                JoyOutcome::PresetCycle(ids)
            } else if !acts.is_empty() {
                JoyOutcome::Actions(acts)
            } else {
                JoyOutcome::None
            }
        } else {
            JoyOutcome::None
        }
    };
    match outcome {
        JoyOutcome::None => {}
        JoyOutcome::RecResult(r) => observer.on_recording_result(r),
        JoyOutcome::PresetCycle(ids) => observer.on_trigger_preset_cycle(ids),
        JoyOutcome::Actions(acts) => {
            for a in acts {
                observer.on_trigger_action(a);
            }
        }
    }
}

fn check_preset_cycle(s: &mut InputState, edge: &EdgePayload) -> Option<Vec<String>> {
    let mut matching: Vec<&CameraPreset> = s
        .presets
        .iter()
        .filter(|p| {
            p.all_bindings()
                .into_iter()
                .any(|b| s.matches_edge(Some(b), edge))
        })
        .collect();
    if matching.is_empty() {
        return None;
    }
    matching.sort_by(|a, b| {
        if a.mode != b.mode {
            if a.mode == CameraMode::Internal {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            }
        } else {
            a.order.cmp(&b.order)
        }
    });
    let ids = matching.into_iter().map(|p| p.id.clone()).collect();
    s.native_view_paused = false;
    Some(ids)
}

fn collect_discrete_actions(s: &InputState, edge: &EdgePayload) -> Vec<ManipulationAction> {
    const DISCRETE: [ManipulationAction; 11] = [
        ManipulationAction::ResetCamera,
        ManipulationAction::ToggleHeadtracker,
        ManipulationAction::ToggleOverlay,
        ManipulationAction::CapturePreset,
        ManipulationAction::DropStaticCam,
        ManipulationAction::NextInternal,
        ManipulationAction::PrevInternal,
        ManipulationAction::NextExternal,
        ManipulationAction::PrevExternal,
        ManipulationAction::SpeedIncrease,
        ManipulationAction::SpeedDecrease,
    ];
    let mut out = Vec::new();
    for action in DISCRETE {
        if action == ManipulationAction::ToggleOverlay && s.typing_in_input {
            continue;
        }
        if let Some(bindings) = s.keybinds.get(&action) {
            if bindings.iter().any(|b| s.matches_edge(Some(b), edge)) {
                out.push(action);
            }
        }
    }
    out
}

fn check_overlay_trigger(s: &InputState, edge: &EdgePayload) -> bool {
    if s.typing_in_input {
        return false;
    }
    if s.settings.only_when_dcs_focused && !s.status.dcs_focused && !s.app_focused {
        return false;
    }
    s.keybinds
        .get(&ManipulationAction::ToggleOverlay)
        .is_some_and(|bindings| bindings.iter().any(|b| s.matches_edge(Some(b), edge)))
}

fn tick_axis_loop<O: InputObserver>(state: &Arc<Mutex<InputState>>, observer: &O) {
    let emit_rates: Option<AxisRates> = {
        let mut s = state.lock().unwrap();
        if s.recording_target.is_some() || !s.is_input_allowed() {
            s.pending_mouse_dx = 0.0;
            s.pending_mouse_dy = 0.0;
            s.pending_wheel_delta = 0.0;
            if s.recording_target.is_none() {
                s.sync_joy_wheel_suppressed();
            }
            if !s.sent_zero_last_tick {
                s.sent_zero_last_tick = true;
                Some(AxisRates {
                    vx: 0.0,
                    vy: 0.0,
                    vz: 0.0,
                    dyaw: 0.0,
                    dpitch: 0.0,
                    droll: 0.0,
                    dzoom: 0.0,
                    inertia: s.settings.inertia,
                })
            } else {
                None
            }
        } else {
            let mult = if s.is_action_held(ManipulationAction::SpeedFast) {
                s.settings.fast_multiplier
            } else if s.is_action_held(ManipulationAction::SpeedSlow) {
                s.settings.slow_multiplier
            } else {
                1.0
            };

            let mut vx = 0.0;
            let mut vy = 0.0;
            let mut vz = 0.0;
            if s.is_action_held(ManipulationAction::MoveForward) {
                vx += 1.0;
            }
            if s.is_action_held(ManipulationAction::MoveBackward) {
                vx -= 1.0;
            }
            if s.is_action_held(ManipulationAction::MoveUp) {
                vy += 1.0;
            }
            if s.is_action_held(ManipulationAction::MoveDown) {
                vy -= 1.0;
            }
            if s.is_action_held(ManipulationAction::MoveRight) {
                vz += 1.0;
            }
            if s.is_action_held(ManipulationAction::MoveLeft) {
                vz -= 1.0;
            }

            let move_speed = s
                .settings
                .move_speed_for(s.active_mode, s.active_attach_mode);
            vx *= move_speed * mult;
            vy *= move_speed * mult;
            vz *= move_speed * mult;

            let mut dyaw = 0.0;
            let mut dpitch = 0.0;
            let mut droll = 0.0;
            let mut dzoom = 0.0;

            if s.is_action_held(ManipulationAction::PanRight) {
                dyaw += 1.0;
            }
            if s.is_action_held(ManipulationAction::PanLeft) {
                dyaw -= 1.0;
            }
            if s.is_action_held(ManipulationAction::TiltUp) {
                dpitch += 1.0;
            }
            if s.is_action_held(ManipulationAction::TiltDown) {
                dpitch -= 1.0;
            }
            if s.is_action_held(ManipulationAction::RollRight) {
                droll += 1.0;
            }
            if s.is_action_held(ManipulationAction::RollLeft) {
                droll -= 1.0;
            }

            dyaw *= s.settings.rotate_speed * mult;
            dpitch *= s.settings.rotate_speed * mult;
            droll *= s.settings.rotate_speed * mult;

            if s.is_action_held(ManipulationAction::ZoomIn) {
                dzoom -= s.settings.zoom_speed * mult;
            }
            if s.is_action_held(ManipulationAction::ZoomOut) {
                dzoom += s.settings.zoom_speed * mult;
            }

            if s.pending_mouse_dx != 0.0 || s.pending_mouse_dy != 0.0 {
                let sign_x = if s.settings.invert_mouse_x { -1.0 } else { 1.0 };
                let sign_y = if s.settings.invert_mouse_y { 1.0 } else { -1.0 };
                dyaw += s.pending_mouse_dx * s.settings.mouse_sensitivity * 60.0 * sign_x;
                dpitch += s.pending_mouse_dy * s.settings.mouse_sensitivity * 60.0 * sign_y;
                s.pending_mouse_dx = 0.0;
                s.pending_mouse_dy = 0.0;
            }

            if s.pending_wheel_delta != 0.0 {
                let wheel_sign = if s.settings.invert_wheel_zoom { -1.0 } else { 1.0 };
                dzoom -= (s.pending_wheel_delta / 120.0) * 180.0 * wheel_sign;
                s.pending_wheel_delta = 0.0;
            }

            let is_zero = vx == 0.0
                && vy == 0.0
                && vz == 0.0
                && dyaw == 0.0
                && dpitch == 0.0
                && droll == 0.0
                && dzoom == 0.0;

            if !is_zero || !s.sent_zero_last_tick {
                if !is_zero && s.native_view_paused {
                    s.native_view_paused = false;
                }
                s.sent_zero_last_tick = is_zero;
                Some(AxisRates {
                    vx,
                    vy,
                    vz,
                    dyaw,
                    dpitch,
                    droll,
                    dzoom,
                    inertia: s.settings.inertia,
                })
            } else {
                None
            }
        }
    };

    if let Some(rates) = emit_rates {
        observer.on_axis_input(rates);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use dcs_cam_core::defaults::{default_keybinds, default_settings};

    struct TestObserver {
        results: Mutex<Vec<RecordingResult>>,
        actions: Mutex<Vec<ManipulationAction>>,
    }

    impl TestObserver {
        fn new() -> Self {
            Self {
                results: Mutex::new(Vec::new()),
                actions: Mutex::new(Vec::new()),
            }
        }
    }

    impl InputObserver for TestObserver {
        fn on_status(&self, _status: InputStatus) {}
        fn on_axis_input(&self, _rates: AxisRates) {}
        fn on_native_dcs_view_key(&self, _view: DcsNativeView) {}
        fn on_seat_key_pressed(&self, _seat: u8) {}
        fn on_trigger_preset_cycle(&self, _preset_ids: Vec<String>) {}
        fn on_trigger_action(&self, action: ManipulationAction) {
            self.actions.lock().unwrap().push(action);
        }
        fn on_recording_result(&self, result: RecordingResult) {
            self.results.lock().unwrap().push(result);
        }
    }

    fn make_state(hook_flag: Arc<AtomicBool>) -> Arc<Mutex<InputState>> {
        Arc::new(Mutex::new(InputState {
            held_vks: HashSet::new(),
            held_mouse_buttons: HashSet::new(),
            held_joy_controls: HashSet::new(),
            pending_mouse_dx: 0.0,
            pending_mouse_dy: 0.0,
            pending_wheel_delta: 0.0,
            mouse_look_filter: MouseLookDragFilter::default(),
            keybinds: default_keybinds(),
            presets: Vec::new(),
            settings: default_settings(),
            recording_target: None,
            pending_modifier_tap: None,
            last_web_recorded_vk: None,
            last_dispatched_vk: None,
            hook_recording: Some(hook_flag),
            hook_joy_wheel_suppressed: None,
            app_focused: true,
            typing_in_input: false,
            native_view_paused: false,
            active_mode: dcs_cam_core::types::CameraMode::Internal,
            active_attach_mode: dcs_cam_core::types::ExternalAttachMode::Rigid,
            status: InputStatus {
                hooks_active: true,
                dcs_focused: false,
                dcs_running: false,
                connected_joysticks: Vec::new(),
                error: None,
            },
            sent_zero_last_tick: true,
        }))
    }

    #[test]
    fn recording_preserves_modifiers_across_axis_ticks_and_clears_hook_flag() {
        let hook_flag = Arc::new(AtomicBool::new(true));
        let st = make_state(Arc::clone(&hook_flag));
        let obs = TestObserver::new();

        st.lock().unwrap().recording_target = Some(RecordingTarget::Action {
            action: ManipulationAction::MoveForward,
            slot_index: Some(0),
        });

        // Hold Left Alt (0xA4 -> normalized 0x12)
        process_hook_event(&st, &obs, HookEvent::KeyDown(0xA4));
        // Multiple axis ticks pass while DCS is unfocused
        tick_axis_loop(&st, &obs);
        tick_axis_loop(&st, &obs);
        // Press W (0x57)
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x57));

        let results = obs.results.lock().unwrap();
        assert_eq!(results.len(), 1);
        assert!(!results[0].cancelled);
        assert_eq!(
            results[0].binding,
            Some(InputBinding::Keyboard {
                vk_code: 0x57,
                modifiers: vec![ModifierKey::Alt],
                display: "Alt+W".to_string(),
            })
        );
        assert!(!hook_flag.load(Ordering::Relaxed));
    }

    #[test]
    fn recording_captures_standalone_modifier_on_tap_and_combo_otherwise() {
        let hook_flag = Arc::new(AtomicBool::new(true));
        let st = make_state(Arc::clone(&hook_flag));
        let obs = TestObserver::new();

        st.lock().unwrap().recording_target = Some(RecordingTarget::Action {
            action: ManipulationAction::SpeedFast,
            slot_index: Some(0),
        });

        process_hook_event(&st, &obs, HookEvent::KeyDown(0xA0)); // LShift
        tick_axis_loop(&st, &obs);
        process_hook_event(&st, &obs, HookEvent::KeyUp(0xA0));

        assert_eq!(
            obs.results.lock().unwrap()[0].binding,
            Some(InputBinding::Keyboard {
                vk_code: 0x10,
                modifiers: vec![],
                display: "Shift".to_string(),
            })
        );
        assert!(!hook_flag.load(Ordering::Relaxed));

        // Multi-modifier combo: Ctrl + Shift + A
        hook_flag.store(true, Ordering::Relaxed);
        st.lock().unwrap().recording_target = Some(RecordingTarget::Preset {
            aircraft_id: "FA-18C_hornet".to_string(),
            preset_id: "p1".to_string(),
            slot_index: Some(0),
        });
        process_hook_event(&st, &obs, HookEvent::KeyDown(0xA2)); // LCtrl
        process_hook_event(&st, &obs, HookEvent::KeyDown(0xA0)); // LShift
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x41)); // A

        assert_eq!(
            obs.results.lock().unwrap()[1].binding,
            Some(InputBinding::Keyboard {
                vk_code: 0x41,
                modifiers: vec![ModifierKey::Ctrl, ModifierKey::Shift],
                display: "Ctrl+Shift+A".to_string(),
            })
        );
        assert!(!hook_flag.load(Ordering::Relaxed));
    }

    #[test]
    fn recording_mouse_button_resets_hook_flag() {
        let hook_flag = Arc::new(AtomicBool::new(true));
        let st = make_state(Arc::clone(&hook_flag));
        let obs = TestObserver::new();

        st.lock().unwrap().recording_target = Some(RecordingTarget::Action {
            action: ManipulationAction::MouseLookHold,
            slot_index: Some(0),
        });
        process_hook_event(&st, &obs, HookEvent::MouseDown(MouseBindButton::Right));

        assert_eq!(
            obs.results.lock().unwrap()[0].binding,
            Some(InputBinding::Mouse {
                button: MouseBindButton::Right,
                modifiers: vec![],
                display: "Right Mouse".to_string(),
            })
        );
        assert!(!hook_flag.load(Ordering::Relaxed));
    }

    #[test]
    fn recording_types_roundtrip_camel_case_json() {
        let target: RecordingTarget =
            serde_json::from_str(r#"{"kind":"action","action":"moveForward"}"#).unwrap();
        assert_eq!(
            target,
            RecordingTarget::Action {
                action: ManipulationAction::MoveForward,
                slot_index: None,
            }
        );
        let preset_target: RecordingTarget = serde_json::from_str(
            r#"{"kind":"preset","aircraftId":"FA-18C_hornet","presetId":"starter-pilot-hud","slotIndex":1}"#,
        )
        .unwrap();
        assert_eq!(
            preset_target,
            RecordingTarget::Preset {
                aircraft_id: "FA-18C_hornet".to_string(),
                preset_id: "starter-pilot-hud".to_string(),
                slot_index: Some(1),
            }
        );
    }

    #[test]
    fn suppress_wheel_zoom_key_blocks_scroll_zoom_while_held() {
        let hook_flag = Arc::new(AtomicBool::new(false));
        let st = make_state(hook_flag);
        let obs = TestObserver::new();
        {
            let mut s = st.lock().unwrap();
            s.status.dcs_focused = true;
            s.keybinds.insert(
                ManipulationAction::SuppressWheelZoom,
                vec![InputBinding::Keyboard {
                    vk_code: 0x43, // C
                    modifiers: vec![],
                    display: "C".to_string(),
                }],
            );
        }

        // Scroll with key NOT held -> accumulates wheel delta
        process_hook_event(&st, &obs, HookEvent::MouseWheel(120));
        assert_eq!(st.lock().unwrap().pending_wheel_delta, 120.0);
        st.lock().unwrap().pending_wheel_delta = 0.0;

        // Hold C -> scroll should be ignored
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x43));
        process_hook_event(&st, &obs, HookEvent::MouseWheel(120));
        assert_eq!(st.lock().unwrap().pending_wheel_delta, 0.0);

        // Release C -> scroll resumes
        process_hook_event(&st, &obs, HookEvent::KeyUp(0x43));
        process_hook_event(&st, &obs, HookEvent::MouseWheel(-120));
        assert_eq!(st.lock().unwrap().pending_wheel_delta, -120.0);
    }

    #[test]
    fn web_recording_fallback_captures_combos_modifiers_cancel_and_dedups_hook() {
        let hook_flag = Arc::new(AtomicBool::new(true));
        let st = make_state(Arc::clone(&hook_flag));
        let obs = TestObserver::new();

        // Combo via WebView2 DOM events (even without WH_KEYBOARD_LL)
        st.lock().unwrap().recording_target = Some(RecordingTarget::Action {
            action: ManipulationAction::ToggleOverlay,
            slot_index: None,
        });
        handle_web_recording_key_state(&st, &obs, 0x79, true, true, false, false); // Ctrl+F10
        assert!(!hook_flag.load(Ordering::Relaxed));

        // Duplicate KeyDown from hook right after WebView2 capture does not double-emit or toggle overlay
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x79));
        let results = obs.results.lock().unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(
            results[0].binding,
            Some(InputBinding::Keyboard {
                vk_code: 0x79,
                modifiers: vec![ModifierKey::Ctrl],
                display: "Ctrl+F10".to_string(),
            })
        );
        drop(results);

        // Standalone modifier tap via WebView2
        {
            let mut s = st.lock().unwrap();
            s.held_vks.clear();
            s.recording_target = Some(RecordingTarget::Action {
                action: ManipulationAction::SpeedFast,
                slot_index: Some(0),
            });
        }
        handle_web_recording_key_state(&st, &obs, 0x10, true, false, false, true);
        handle_web_recording_key_state(&st, &obs, 0x10, false, false, false, false);
        assert_eq!(
            obs.results.lock().unwrap()[1].binding,
            Some(InputBinding::Keyboard {
                vk_code: 0x10,
                modifiers: vec![],
                display: "Shift".to_string(),
            })
        );

        // Escape cancels recording
        st.lock().unwrap().recording_target = Some(RecordingTarget::Action {
            action: ManipulationAction::MoveForward,
            slot_index: None,
        });
        handle_web_recording_key_state(&st, &obs, 0x1b, true, false, false, false);
        assert!(obs.results.lock().unwrap()[2].cancelled);
    }

    #[test]
    fn alt_o_and_bound_hotkeys_work_when_app_window_is_focused_across_axis_ticks() {
        let hook_flag = Arc::new(AtomicBool::new(false));
        let st = make_state(hook_flag);
        let obs = TestObserver::new();
        {
            let mut s = st.lock().unwrap();
            s.app_focused = true;
            s.status.dcs_focused = false;
            s.typing_in_input = false;
            s.keybinds.insert(
                ManipulationAction::ToggleOverlay,
                vec![
                    InputBinding::Keyboard {
                        vk_code: 0x4F, // O
                        modifiers: vec![ModifierKey::Alt],
                        display: "Alt+O".to_string(),
                    },
                    InputBinding::Keyboard {
                        vk_code: 0x78, // F9
                        modifiers: vec![],
                        display: "F9".to_string(),
                    },
                ],
            );
            s.keybinds.insert(
                ManipulationAction::ResetCamera,
                vec![InputBinding::Keyboard {
                    vk_code: 0x52, // R
                    modifiers: vec![],
                    display: "R".to_string(),
                }],
            );
        }

        // Holding Alt in the app window must NOT be wiped by tick_axis_loop
        process_hook_event(&st, &obs, HookEvent::KeyDown(0xA4)); // LAlt
        tick_axis_loop(&st, &obs);
        tick_axis_loop(&st, &obs);
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x4F)); // O
        process_hook_event(&st, &obs, HookEvent::KeyUp(0x4F));
        process_hook_event(&st, &obs, HookEvent::KeyUp(0xA4));

        // Secondary binding (F9) on ToggleOverlay also triggers!
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x78));
        process_hook_event(&st, &obs, HookEvent::KeyUp(0x78));

        // Pressing another bound keybind (ResetCamera = R) in app window triggers too
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x52));
        process_hook_event(&st, &obs, HookEvent::KeyUp(0x52));

        // Web hotkey fallback also triggers ToggleOverlay once and dedups subsequent hook KeyDown
        assert!(handle_web_hotkey_state(&st, &obs, 0x4F, false, true, false));
        process_hook_event(&st, &obs, HookEvent::KeyDown(0xA4));
        process_hook_event(&st, &obs, HookEvent::KeyDown(0x4F));

        let actions = obs.actions.lock().unwrap();
        assert_eq!(
            *actions,
            vec![
                ManipulationAction::ToggleOverlay,
                ManipulationAction::ToggleOverlay,
                ManipulationAction::ResetCamera,
                ManipulationAction::ToggleOverlay,
            ]
        );
    }
}
