use dcs_cam_core::time_util::now_epoch_ms;
use dcs_cam_core::types::{ConnectedJoystick, InputBinding, ModifierKey, MouseBindButton};
use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use windows_sys::Win32::Foundation::{
    CloseHandle, BOOL, HWND, INVALID_HANDLE_VALUE, LPARAM, LRESULT, POINT, WPARAM,
};
use windows_sys::Win32::Media::Multimedia::{
    joyGetDevCapsW, joyGetNumDevs, joyGetPosEx, JOYCAPSW, JOYINFOEX, JOY_RETURNBUTTONS,
    JOY_RETURNCENTERED, JOY_RETURNPOV,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Registry::{
    RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ,
};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcessId, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
    PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, MOUSEINPUT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, EnumWindows, GetAncestor, GetForegroundWindow, GetMessageW,
    GetWindowThreadProcessId, IsWindow, IsWindowVisible, PeekMessageW, PostThreadMessageW,
    SetForegroundWindow, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx,
    WindowFromPoint, GA_ROOT, HHOOK, KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE,
    WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_MBUTTONDOWN, WM_MBUTTONUP,
    WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_QUIT, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN,
    WM_SYSKEYUP, WM_XBUTTONDOWN, WM_XBUTTONUP,
};

use crate::smart_mouse::{SmartMouseEndAction, SmartMouseSwitchGate};
use crate::vk_codes::{is_modifier_vk, normalize_vk_code};

const SYNTHETIC_MOUSE_TAG: usize = 0x4443_5342;
const JOY_FLAGS: u32 = (JOY_RETURNBUTTONS | JOY_RETURNPOV | JOY_RETURNCENTERED) as u32;

#[derive(Debug, Clone)]
pub struct SuppressedKeyCombo {
    pub vk_code: u32,
    pub modifiers: Vec<ModifierKey>,
}

#[derive(Debug, Clone)]
pub struct SuppressedMouseCombo {
    pub button: MouseBindButton,
    pub modifiers: Vec<ModifierKey>,
}

#[derive(Debug, Clone)]
pub struct WorkerConfig {
    pub suppress_bound_keys: bool,
    pub wheel_zoom_enabled: bool,
    pub only_when_dcs_focused: bool,
    pub native_view_paused: bool,
    pub mouse_look_buttons: Vec<MouseBindButton>,
    pub mouse_look_deadzone_px: f64,
    pub suppress_wheel_bindings: Vec<InputBinding>,
    pub suppressed_keys: Vec<SuppressedKeyCombo>,
    pub suppressed_mouse: Vec<SuppressedMouseCombo>,
}

impl Default for WorkerConfig {
    fn default() -> Self {
        Self {
            suppress_bound_keys: true,
            wheel_zoom_enabled: true,
            only_when_dcs_focused: true,
            native_view_paused: false,
            mouse_look_buttons: vec![MouseBindButton::Right],
            mouse_look_deadzone_px: 8.0,
            suppress_wheel_bindings: Vec::new(),
            suppressed_keys: Vec::new(),
            suppressed_mouse: Vec::new(),
        }
    }
}

#[derive(Debug, Clone)]
pub enum HookEvent {
    Status {
        hooks_active: bool,
        error: Option<String>,
    },
    DcsFocus(bool),
    DcsRunning(bool),
    JoyDevices(Vec<ConnectedJoystick>),
    KeyDown(u32),
    KeyUp(u32),
    MouseDown(MouseBindButton),
    MouseUp(MouseBindButton),
    MouseMove {
        dx: i32,
        dy: i32,
    },
    MouseWheel(i16),
    JoyButtonDown {
        joy_id: u32,
        device_name: String,
        button: u32,
    },
    JoyButtonUp {
        joy_id: u32,
        button: u32,
    },
    JoyPovDown {
        joy_id: u32,
        device_name: String,
        dir: u32,
    },
    JoyPovUp {
        joy_id: u32,
        dir: u32,
    },
}

struct HookRuntime {
    tx: Sender<HookEvent>,
    config: Mutex<WorkerConfig>,
    recording_active: Arc<AtomicBool>,
    joy_wheel_suppressed: Arc<AtomicBool>,
    telemetry_connected: Arc<AtomicBool>,
    external_view_active: Arc<AtomicBool>,
    typing_in_input: Arc<AtomicBool>,
    dcs_focused: AtomicBool,
    held_vks: Mutex<HashSet<u32>>,
    held_mouse: Mutex<HashSet<MouseBindButton>>,
    suppressed_held_vks: Mutex<HashSet<u32>>,
    suppressed_held_mouse: Mutex<HashSet<MouseBindButton>>,
    smart_mouse_gate: Mutex<SmartMouseSwitchGate>,
    last_mouse_pt: Mutex<Option<(i32, i32)>>,
}

static GLOBAL_RUNTIME: OnceLock<Mutex<Option<Arc<HookRuntime>>>> = OnceLock::new();
static KB_HOOK_HANDLE: AtomicIsize = AtomicIsize::new(0);
static MOUSE_HOOK_HANDLE: AtomicIsize = AtomicIsize::new(0);
static LAST_DCS_HWND: AtomicIsize = AtomicIsize::new(0);

fn runtime_slot() -> &'static Mutex<Option<Arc<HookRuntime>>> {
    GLOBAL_RUNTIME.get_or_init(|| Mutex::new(None))
}

fn current_runtime() -> Option<Arc<HookRuntime>> {
    runtime_slot().lock().ok().and_then(|g| g.clone())
}

pub struct Win32HookThread {
    runtime: Arc<HookRuntime>,
    running: Arc<AtomicBool>,
    hook_thread_id: Arc<AtomicU32>,
    hook_join_handle: Mutex<Option<JoinHandle<()>>>,
    poll_join_handle: Mutex<Option<JoinHandle<()>>>,
}

impl Win32HookThread {
    pub fn start(tx: Sender<HookEvent>, initial_config: WorkerConfig) -> Self {
        let runtime = Arc::new(HookRuntime {
            tx,
            config: Mutex::new(initial_config),
            recording_active: Arc::new(AtomicBool::new(false)),
            joy_wheel_suppressed: Arc::new(AtomicBool::new(false)),
            telemetry_connected: Arc::new(AtomicBool::new(false)),
            external_view_active: Arc::new(AtomicBool::new(false)),
            typing_in_input: Arc::new(AtomicBool::new(false)),
            dcs_focused: AtomicBool::new(false),
            held_vks: Mutex::new(HashSet::new()),
            held_mouse: Mutex::new(HashSet::new()),
            suppressed_held_vks: Mutex::new(HashSet::new()),
            suppressed_held_mouse: Mutex::new(HashSet::new()),
            smart_mouse_gate: Mutex::new(SmartMouseSwitchGate::default()),
            last_mouse_pt: Mutex::new(None),
        });
        if let Ok(mut slot) = runtime_slot().lock() {
            *slot = Some(Arc::clone(&runtime));
        }

        let running = Arc::new(AtomicBool::new(true));
        let hook_thread_id = Arc::new(AtomicU32::new(0));

        let rt_hook = Arc::clone(&runtime);
        let run_hook = Arc::clone(&running);
        let tid_hook = Arc::clone(&hook_thread_id);
        let hook_join_handle = thread::Builder::new()
            .name("dcs-win32-hooks".to_string())
            .spawn(move || run_hook_pump(rt_hook, run_hook, tid_hook))
            .ok();

        let rt_poll = Arc::clone(&runtime);
        let run_poll = Arc::clone(&running);
        let poll_join_handle = thread::Builder::new()
            .name("dcs-win32-poll".to_string())
            .spawn(move || run_poll_loop(rt_poll, run_poll))
            .ok();

        Self {
            runtime,
            running,
            hook_thread_id,
            hook_join_handle: Mutex::new(hook_join_handle),
            poll_join_handle: Mutex::new(poll_join_handle),
        }
    }

    pub fn set_config(&self, cfg: WorkerConfig) {
        if let Ok(mut g) = self.runtime.config.lock() {
            *g = cfg;
        }
    }

    pub fn set_recording(&self, active: bool) {
        self.runtime.recording_active.store(active, Ordering::Relaxed);
        if active {
            abort_smart_mouse_safely(&self.runtime);
        }
    }

    pub fn recording_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.runtime.recording_active)
    }

    pub fn joy_wheel_suppressed_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.runtime.joy_wheel_suppressed)
    }

    pub fn set_telemetry_connected(&self, connected: bool) {
        self.runtime
            .telemetry_connected
            .store(connected, Ordering::Relaxed);
        if !connected {
            self.runtime
                .external_view_active
                .store(false, Ordering::Relaxed);
        }
    }

    pub fn set_external_view_active(&self, active: bool) {
        let prev = self
            .runtime
            .external_view_active
            .swap(active, Ordering::Relaxed);
        if active && !prev {
            abort_smart_mouse_safely(&self.runtime);
        }
    }

    pub fn set_typing_in_input(&self, typing: bool) {
        self.runtime
            .typing_in_input
            .store(typing, Ordering::Relaxed);
    }

    pub fn force_dcs_unfocused(&self) {
        self.runtime.dcs_focused.store(false, Ordering::Relaxed);
        abort_smart_mouse_safely(&self.runtime);
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
        let tid = self.hook_thread_id.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                PostThreadMessageW(tid, WM_QUIT, 0, 0);
            }
        }
        let h1 = self.hook_join_handle.lock().ok().and_then(|mut g| g.take());
        if let Some(h) = h1 {
            let _ = h.join();
        }
        let h2 = self.poll_join_handle.lock().ok().and_then(|mut g| g.take());
        if let Some(h) = h2 {
            let _ = h.join();
        }
        if let Ok(mut slot) = runtime_slot().lock() {
            *slot = None;
        }
    }
}

impl Drop for Win32HookThread {
    fn drop(&mut self) {
        self.stop();
    }
}

fn get_worker_modifiers(held_vks: &HashSet<u32>) -> Vec<ModifierKey> {
    let mut mods = Vec::new();
    if held_vks.contains(&0x11) {
        mods.push(ModifierKey::Ctrl);
    }
    if held_vks.contains(&0x12) {
        mods.push(ModifierKey::Alt);
    }
    if held_vks.contains(&0x10) {
        mods.push(ModifierKey::Shift);
    }
    mods
}

fn mods_match(required: &[ModifierKey], held: &[ModifierKey]) -> bool {
    if required.len() != held.len() {
        return false;
    }
    required.iter().all(|m| held.contains(m))
}

fn can_suppress_for_dcs(rt: &HookRuntime, cfg: &WorkerConfig) -> bool {
    !rt.recording_active.load(Ordering::Relaxed)
        && !rt.typing_in_input.load(Ordering::Relaxed)
        && cfg.suppress_bound_keys
        && !cfg.native_view_paused
        && rt.telemetry_connected.load(Ordering::Relaxed)
        && rt.dcs_focused.load(Ordering::Relaxed)
}

fn should_suppress_vk(rt: &HookRuntime, vk_code: u32, is_down: bool, is_up: bool) -> bool {
    let nvk = normalize_vk_code(vk_code);
    if is_up {
        if let Ok(mut held) = rt.suppressed_held_vks.lock() {
            if held.remove(&nvk) {
                return true;
            }
        }
    }
    let cfg = rt.config.lock().unwrap().clone();
    if !can_suppress_for_dcs(rt, &cfg) {
        return false;
    }
    if is_down {
        let held_mods = {
            let vks = rt.held_vks.lock().unwrap();
            get_worker_modifiers(&vks)
        };
        let matched = cfg
            .suppressed_keys
            .iter()
            .any(|c| c.vk_code == nvk && mods_match(&c.modifiers, &held_mods));
        if matched {
            rt.suppressed_held_vks.lock().unwrap().insert(nvk);
            return true;
        }
    }
    false
}

fn should_suppress_mouse_button(
    rt: &HookRuntime,
    btn: MouseBindButton,
    is_down: bool,
    is_up: bool,
) -> bool {
    if is_up {
        if let Ok(mut held) = rt.suppressed_held_mouse.lock() {
            if held.remove(&btn) {
                return true;
            }
        }
    }
    let cfg = rt.config.lock().unwrap().clone();
    if !can_suppress_for_dcs(rt, &cfg) {
        return false;
    }
    if is_down {
        let held_mods = {
            let vks = rt.held_vks.lock().unwrap();
            get_worker_modifiers(&vks)
        };
        let matched = cfg
            .suppressed_mouse
            .iter()
            .any(|c| c.button == btn && mods_match(&c.modifiers, &held_mods));
        if matched {
            rt.suppressed_held_mouse.lock().unwrap().insert(btn);
            return true;
        }
    }
    false
}

fn is_wheel_zoom_paused(rt: &HookRuntime, cfg: &WorkerConfig) -> bool {
    if rt.joy_wheel_suppressed.load(Ordering::Relaxed) {
        return true;
    }
    cfg.suppress_wheel_bindings.iter().any(|b| match b {
        InputBinding::Keyboard {
            vk_code, modifiers, ..
        } => {
            let vks = rt.held_vks.lock().unwrap();
            if !vks.contains(vk_code) {
                return false;
            }
            if is_modifier_vk(*vk_code) {
                return true;
            }
            mods_match(modifiers, &get_worker_modifiers(&vks))
        }
        InputBinding::Mouse {
            button, modifiers, ..
        } => {
            if !rt.held_mouse.lock().unwrap().contains(button) {
                return false;
            }
            if modifiers.is_empty() {
                return true;
            }
            let vks = rt.held_vks.lock().unwrap();
            mods_match(modifiers, &get_worker_modifiers(&vks))
        }
        _ => false,
    })
}

fn should_swallow_wheel(rt: &HookRuntime, cfg: &WorkerConfig) -> bool {
    if !can_suppress_for_dcs(rt, cfg) || is_wheel_zoom_paused(rt, cfg) {
        return false;
    }
    if cfg.wheel_zoom_enabled {
        return true;
    }
    let held = rt.held_mouse.lock().unwrap();
    cfg.mouse_look_buttons.iter().any(|b| held.contains(b))
}

#[derive(Clone, Copy)]
enum SyntheticMouseMode {
    Down,
    Up,
    Click,
}

fn send_synthetic_mouse(button: MouseBindButton, mode: SyntheticMouseMode) {
    let (down_flag, up_flag, mouse_data) = match button {
        MouseBindButton::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 0u32),
        MouseBindButton::Middle => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, 0u32),
        MouseBindButton::X1 => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 1u32),
        MouseBindButton::X2 => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 2u32),
    };
    let make = |dw_flags: u32| INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                dx: 0,
                dy: 0,
                mouseData: mouse_data,
                dwFlags: dw_flags,
                time: 0,
                dwExtraInfo: SYNTHETIC_MOUSE_TAG,
            },
        },
    };
    unsafe {
        match mode {
            SyntheticMouseMode::Click => {
                let inputs = [make(down_flag), make(up_flag)];
                SendInput(2, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
            }
            SyntheticMouseMode::Down => {
                let inputs = [make(down_flag)];
                SendInput(1, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
            }
            SyntheticMouseMode::Up => {
                let inputs = [make(up_flag)];
                SendInput(1, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
            }
        }
    }
}

fn abort_smart_mouse_safely(rt: &HookRuntime) {
    let release_btn = rt.smart_mouse_gate.lock().unwrap().abort();
    if let Some(btn) = release_btn {
        rt.suppressed_held_mouse.lock().unwrap().remove(&btn);
        send_synthetic_mouse(btn, SyntheticMouseMode::Up);
    }
}

fn is_cursor_over_own_window(pt: POINT) -> bool {
    unsafe {
        let hwnd = WindowFromPoint(pt);
        if hwnd.is_null() {
            return false;
        }
        let root = GetAncestor(hwnd, GA_ROOT);
        let check_hwnd = if root.is_null() { hwnd } else { root };
        let mut pid = 0u32;
        GetWindowThreadProcessId(check_hwnd, &mut pid);
        pid != 0 && pid == GetCurrentProcessId()
    }
}

fn handle_mouse_button_event(
    rt: &HookRuntime,
    btn: MouseBindButton,
    is_down: bool,
    over_own_window: bool,
) -> bool {
    if is_down && over_own_window && !rt.recording_active.load(Ordering::Relaxed) {
        return false;
    }
    if is_down {
        rt.held_mouse.lock().unwrap().insert(btn);
        let _ = rt.tx.send(HookEvent::MouseDown(btn));
        let suppress = should_suppress_mouse_button(rt, btn, true, false);
        let cfg = rt.config.lock().unwrap().clone();
        if suppress && cfg.mouse_look_buttons.contains(&btn) && cfg.mouse_look_deadzone_px > 0.0 {
            // In external view, suppress Right Mouse directly without smart-mouse click/hold replay
            // so DCS F4 never receives a right-click that pops up the top Camera Bookmarks toolbar.
            if btn == MouseBindButton::Right && rt.external_view_active.load(Ordering::Relaxed) {
                return true;
            }
            rt.smart_mouse_gate
                .lock()
                .unwrap()
                .begin_press(btn, now_epoch_ms());
            return true;
        }
        return suppress;
    }

    rt.held_mouse.lock().unwrap().remove(&btn);
    let active_matches = rt.smart_mouse_gate.lock().unwrap().active_button() == Some(btn);
    if active_matches {
        let action = rt.smart_mouse_gate.lock().unwrap().end_press(btn);
        rt.suppressed_held_mouse.lock().unwrap().remove(&btn);
        let _ = rt.tx.send(HookEvent::MouseUp(btn));
        match action {
            SmartMouseEndAction::Click => send_synthetic_mouse(btn, SyntheticMouseMode::Click),
            SmartMouseEndAction::Release => send_synthetic_mouse(btn, SyntheticMouseMode::Up),
            SmartMouseEndAction::None => {}
        }
        return true;
    }

    let _ = rt.tx.send(HookEvent::MouseUp(btn));
    should_suppress_mouse_button(rt, btn, false, true)
}

unsafe extern "system" fn kb_hook_proc(n_code: i32, w_param: WPARAM, l_param: LPARAM) -> LRESULT {
    if n_code >= 0 && l_param != 0 {
        if let Some(rt) = current_runtime() {
            let data = &*(l_param as *const KBDLLHOOKSTRUCT);
            let wp = w_param as u32;
            let is_down = wp == WM_KEYDOWN || wp == WM_SYSKEYDOWN;
            let is_up = wp == WM_KEYUP || wp == WM_SYSKEYUP;
            if is_down || is_up {
                let nvk = normalize_vk_code(data.vkCode);
                {
                    let mut held = rt.held_vks.lock().unwrap();
                    if is_down {
                        held.insert(nvk);
                    } else {
                        held.remove(&nvk);
                    }
                }
                let _ = rt.tx.send(if is_down {
                    HookEvent::KeyDown(data.vkCode)
                } else {
                    HookEvent::KeyUp(data.vkCode)
                });
                if should_suppress_vk(&rt, data.vkCode, is_down, is_up) {
                    return 1;
                }
            }
        }
    }
    CallNextHookEx(
        KB_HOOK_HANDLE.load(Ordering::Relaxed) as HHOOK,
        n_code,
        w_param,
        l_param,
    )
}

unsafe extern "system" fn mouse_hook_proc(
    n_code: i32,
    w_param: WPARAM,
    l_param: LPARAM,
) -> LRESULT {
    if n_code >= 0 && l_param != 0 {
        let data = &*(l_param as *const MSLLHOOKSTRUCT);
        if data.dwExtraInfo == SYNTHETIC_MOUSE_TAG {
            return CallNextHookEx(
                MOUSE_HOOK_HANDLE.load(Ordering::Relaxed) as HHOOK,
                n_code,
                w_param,
                l_param,
            );
        }

        if let Some(rt) = current_runtime() {
            let wp = w_param as u32;
            if wp == WM_MOUSEMOVE {
                let mut last = rt.last_mouse_pt.lock().unwrap();
                if let Some((lx, ly)) = *last {
                    let dx = data.pt.x - lx;
                    let dy = data.pt.y - ly;
                    if dx != 0 || dy != 0 {
                        let deadzone = rt.config.lock().unwrap().mouse_look_deadzone_px;
                        {
                            let mut gate = rt.smart_mouse_gate.lock().unwrap();
                            if gate.is_active() {
                                gate.feed_move(dx as f64, dy as f64, deadzone);
                            }
                        }
                        let _ = rt.tx.send(HookEvent::MouseMove { dx, dy });
                    }
                }
                *last = Some((data.pt.x, data.pt.y));
            } else if wp == WM_MOUSEWHEEL {
                let delta = ((data.mouseData >> 16) as u16) as i16;
                if delta != 0
                    && (!is_cursor_over_own_window(data.pt)
                        || rt.recording_active.load(Ordering::Relaxed))
                {
                    let _ = rt.tx.send(HookEvent::MouseWheel(delta));
                    let cfg = rt.config.lock().unwrap().clone();
                    if should_swallow_wheel(&rt, &cfg) {
                        return 1;
                    }
                }
            } else if wp == WM_MBUTTONDOWN || wp == WM_MBUTTONUP {
                let is_down = wp == WM_MBUTTONDOWN;
                let over_own = is_down && is_cursor_over_own_window(data.pt);
                if handle_mouse_button_event(&rt, MouseBindButton::Middle, is_down, over_own) {
                    return 1;
                }
            } else if wp == WM_RBUTTONDOWN || wp == WM_RBUTTONUP {
                let is_down = wp == WM_RBUTTONDOWN;
                let over_own = is_down && is_cursor_over_own_window(data.pt);
                if handle_mouse_button_event(&rt, MouseBindButton::Right, is_down, over_own) {
                    return 1;
                }
            } else if wp == WM_XBUTTONDOWN || wp == WM_XBUTTONUP {
                let is_down = wp == WM_XBUTTONDOWN;
                let x_btn = (data.mouseData >> 16) & 0xffff;
                let btn = match x_btn {
                    1 => Some(MouseBindButton::X1),
                    2 => Some(MouseBindButton::X2),
                    _ => None,
                };
                if let Some(b) = btn {
                    let over_own = is_down && is_cursor_over_own_window(data.pt);
                    if handle_mouse_button_event(&rt, b, is_down, over_own) {
                        return 1;
                    }
                }
            }
        }
    }
    CallNextHookEx(
        MOUSE_HOOK_HANDLE.load(Ordering::Relaxed) as HHOOK,
        n_code,
        w_param,
        l_param,
    )
}

fn decode_utf16_z(slice: &[u16]) -> String {
    let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
    String::from_utf16_lossy(&slice[..end])
}

fn is_hwnd_dcs(hwnd: HWND) -> bool {
    if hwnd.is_null() {
        return false;
    }
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return false;
        }
        let h_proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h_proc.is_null() {
            return false;
        }
        let mut buf = [0u16; 260];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h_proc, 0, buf.as_mut_ptr(), &mut size);
        CloseHandle(h_proc);
        if ok == 0 {
            return false;
        }
        let full = String::from_utf16_lossy(&buf[..size as usize]);
        Path::new(&full)
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("dcs.exe"))
    }
}

fn check_foreground_dcs() -> bool {
    unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if is_hwnd_dcs(hwnd) {
            LAST_DCS_HWND.store(hwnd as isize, Ordering::Relaxed);
            true
        } else {
            false
        }
    }
}

unsafe extern "system" fn enum_dcs_wnd_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if IsWindowVisible(hwnd) != 0 && is_hwnd_dcs(hwnd) {
        let out = &mut *(lparam as *mut isize);
        *out = hwnd as isize;
        return 0;
    }
    1
}

pub fn focus_dcs_window() -> bool {
    unsafe {
        let cached = LAST_DCS_HWND.load(Ordering::Relaxed) as HWND;
        let target = if !cached.is_null()
            && IsWindow(cached) != 0
            && IsWindowVisible(cached) != 0
            && is_hwnd_dcs(cached)
        {
            cached
        } else {
            let mut found: isize = 0;
            EnumWindows(
                Some(enum_dcs_wnd_proc),
                &mut found as *mut isize as LPARAM,
            );
            if found != 0 {
                LAST_DCS_HWND.store(found, Ordering::Relaxed);
            }
            found as HWND
        };
        if !target.is_null() {
            SetForegroundWindow(target) != 0
        } else {
            false
        }
    }
}

pub fn check_dcs_process_running() -> bool {
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap.is_null() || snap == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut found = false;
        if Process32FirstW(snap, &mut entry) != 0 {
            loop {
                let exe = decode_utf16_z(&entry.szExeFile);
                if exe.eq_ignore_ascii_case("dcs.exe") {
                    found = true;
                    break;
                }
                entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
                if Process32NextW(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
        found
    }
}

fn read_registry_string(hkcu: bool, sub_key: &str, value_name: &str) -> Option<String> {
    let hkey = if hkcu {
        HKEY_CURRENT_USER
    } else {
        HKEY_LOCAL_MACHINE
    };
    let sub_w: Vec<u16> = OsStr::new(sub_key).encode_wide().chain(Some(0)).collect();
    let val_w: Vec<u16> = OsStr::new(value_name).encode_wide().chain(Some(0)).collect();
    let mut buf = [0u16; 256];
    let mut cb = (buf.len() * 2) as u32;
    let rc = unsafe {
        RegGetValueW(
            hkey,
            sub_w.as_ptr(),
            val_w.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut _,
            &mut cb,
        )
    };
    if rc != 0 {
        return None;
    }
    let s = decode_utf16_z(&buf).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn resolve_joystick_name(id: u32) -> String {
    let mut caps: JOYCAPSW = unsafe { std::mem::zeroed() };
    let res = unsafe {
        joyGetDevCapsW(
            id as usize,
            &mut caps,
            std::mem::size_of::<JOYCAPSW>() as u32,
        )
    };
    if res != 0 {
        return format!("Joystick {}", id + 1);
    }

    let w_mid = caps.wMid;
    let w_pid = caps.wPid;
    let pname_raw = unsafe { std::ptr::addr_of!(caps.szPname).read_unaligned() };
    let reg_raw = unsafe { std::ptr::addr_of!(caps.szRegKey).read_unaligned() };
    let sz_pname = decode_utf16_z(&pname_raw).trim().to_string();
    let sz_reg_key = decode_utf16_z(&reg_raw).trim().to_string();

    if w_mid > 0 && w_pid > 0 {
        let vid_pid = format!("VID_{w_mid:04X}&PID_{w_pid:04X}");
        let hkcu_key = format!(
            r"System\CurrentControlSet\Control\MediaProperties\PrivateProperties\Joystick\OEM\{vid_pid}"
        );
        if let Some(name) = read_registry_string(true, &hkcu_key, "OEMName") {
            return name;
        }
        let hklm_key = format!(
            r"SYSTEM\CurrentControlSet\Control\MediaProperties\PrivateProperties\Joystick\OEM\{vid_pid}"
        );
        if let Some(name) = read_registry_string(false, &hklm_key, "OEMName") {
            return name;
        }
    }

    if !sz_reg_key.is_empty() {
        let drv_key = format!(
            r"System\CurrentControlSet\Control\MediaResources\Joystick\{sz_reg_key}\CurrentJoystickSettings"
        );
        if let Some(name) = read_registry_string(true, &drv_key, &format!("Joystick{}OEMName", id + 1)) {
            return name;
        }
    }

    if !sz_pname.is_empty() && !sz_pname.eq_ignore_ascii_case("microsoft pc-joystick driver") {
        return sz_pname;
    }

    if w_mid > 0 && w_pid > 0 {
        return format!("Joystick {} (VID_{w_mid:04X}&PID_{w_pid:04X})", id + 1);
    }

    format!("Joystick {}", id + 1)
}

fn pov_angle_to_dir(dw_pov: u32) -> i32 {
    if dw_pov == 65535 || dw_pov > 35999 {
        return -1;
    }
    (((dw_pov % 36000) as f64 / 9000.0).round() as i32) % 4
}

struct JoyPollState {
    joy_names: HashMap<u32, String>,
    prev_buttons: HashMap<u32, u32>,
    prev_pov_dir: HashMap<u32, i32>,
    scan_counter: u64,
    last_signature: String,
}

impl JoyPollState {
    fn new() -> Self {
        Self {
            joy_names: HashMap::new(),
            prev_buttons: HashMap::new(),
            prev_pov_dir: HashMap::new(),
            scan_counter: 0,
            last_signature: String::new(),
        }
    }

    fn poll(&mut self, tx: &Sender<HookEvent>) {
        let max_devs = unsafe { joyGetNumDevs() }.min(16);
        self.scan_counter += 1;
        let mut connected = Vec::new();
        let mut info: JOYINFOEX = unsafe { std::mem::zeroed() };

        for id in 0..max_devs {
            info.dwSize = std::mem::size_of::<JOYINFOEX>() as u32;
            info.dwFlags = JOY_FLAGS;
            let res = unsafe { joyGetPosEx(id, &mut info) };
            if res != 0 {
                self.joy_names.remove(&id);
                self.prev_buttons.remove(&id);
                self.prev_pov_dir.remove(&id);
                continue;
            }

            if !self.joy_names.contains_key(&id) || self.scan_counter % 300 == 0 {
                self.joy_names.insert(id, resolve_joystick_name(id));
            }
            let name = self
                .joy_names
                .get(&id)
                .cloned()
                .unwrap_or_else(|| format!("Joystick {}", id + 1));
            connected.push(ConnectedJoystick {
                joy_id: id,
                name: name.clone(),
            });

            let prev_btn = self.prev_buttons.get(&id).copied().unwrap_or(0);
            let cur_btn = info.dwButtons;
            if prev_btn != cur_btn {
                for b in 0..32u32 {
                    let mask = 1u32 << b;
                    let was_down = (prev_btn & mask) != 0;
                    let is_down = (cur_btn & mask) != 0;
                    if is_down && !was_down {
                        let _ = tx.send(HookEvent::JoyButtonDown {
                            joy_id: id,
                            device_name: name.clone(),
                            button: b + 1,
                        });
                    } else if !is_down && was_down {
                        let _ = tx.send(HookEvent::JoyButtonUp {
                            joy_id: id,
                            button: b + 1,
                        });
                    }
                }
                self.prev_buttons.insert(id, cur_btn);
            }

            let prev_dir = self.prev_pov_dir.get(&id).copied().unwrap_or(-1);
            let cur_dir = pov_angle_to_dir(info.dwPOV);
            if prev_dir != cur_dir {
                if prev_dir >= 0 {
                    let _ = tx.send(HookEvent::JoyPovUp {
                        joy_id: id,
                        dir: prev_dir as u32,
                    });
                }
                if cur_dir >= 0 {
                    let _ = tx.send(HookEvent::JoyPovDown {
                        joy_id: id,
                        device_name: name.clone(),
                        dir: cur_dir as u32,
                    });
                }
                self.prev_pov_dir.insert(id, cur_dir);
            }
        }

        let sig = connected
            .iter()
            .map(|d| format!("{}:{}", d.joy_id, d.name))
            .collect::<Vec<_>>()
            .join("|");
        if sig != self.last_signature || self.scan_counter % 120 == 1 {
            self.last_signature = sig;
            let _ = tx.send(HookEvent::JoyDevices(connected));
        }
    }
}

fn run_hook_pump(rt: Arc<HookRuntime>, running: Arc<AtomicBool>, hook_thread_id: Arc<AtomicU32>) {
    unsafe {
        let mut msg: MSG = std::mem::zeroed();
        // Force creation of this thread's message queue before publishing its ID so WM_QUIT is never lost.
        PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
        hook_thread_id.store(GetCurrentThreadId(), Ordering::SeqCst);
        if !running.load(Ordering::SeqCst) {
            hook_thread_id.store(0, Ordering::SeqCst);
            return;
        }

        let hmod = GetModuleHandleW(std::ptr::null());
        let kb = SetWindowsHookExW(WH_KEYBOARD_LL, Some(kb_hook_proc), hmod, 0);
        let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), hmod, 0);
        KB_HOOK_HANDLE.store(kb as isize, Ordering::Relaxed);
        MOUSE_HOOK_HANDLE.store(mouse as isize, Ordering::Relaxed);

        let hooks_active = !kb.is_null() && !mouse.is_null();
        let _ = rt.tx.send(HookEvent::Status {
            hooks_active,
            error: if hooks_active {
                None
            } else {
                Some("Failed to install Win32 low-level hooks".to_string())
            },
        });

        // Dedicated pure message pump: never sleeps or performs joystick/process polling,
        // preventing Windows LowLevelHooksTimeout from dropping hooks during DCS reloads.
        while running.load(Ordering::SeqCst) {
            let ret = GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0);
            if ret <= 0 {
                break;
            }
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        abort_smart_mouse_safely(&rt);
        if !kb.is_null() {
            UnhookWindowsHookEx(kb);
        }
        if !mouse.is_null() {
            UnhookWindowsHookEx(mouse);
        }
        KB_HOOK_HANDLE.store(0, Ordering::Relaxed);
        MOUSE_HOOK_HANDLE.store(0, Ordering::Relaxed);
        hook_thread_id.store(0, Ordering::SeqCst);
    }
}

fn run_poll_loop(rt: Arc<HookRuntime>, running: Arc<AtomicBool>) {
    let mut joy_state = JoyPollState::new();
    let mut tick_count: u64 = 0;
    let mut prev_focused = false;
    let mut prev_running = false;

    while running.load(Ordering::Relaxed) {
        tick_count += 1;
        let hold_btn = rt.smart_mouse_gate.lock().unwrap().tick(now_epoch_ms());
        if let Some(btn) = hold_btn {
            let _ = rt.tx.send(HookEvent::MouseUp(btn));
            send_synthetic_mouse(btn, SyntheticMouseMode::Down);
        }

        if tick_count % 2 == 0 {
            joy_state.poll(&rt.tx);
        }
        if tick_count % 15 == 0 {
            let focused = check_foreground_dcs();
            if focused != prev_focused {
                prev_focused = focused;
                rt.dcs_focused.store(focused, Ordering::Relaxed);
                if !focused {
                    abort_smart_mouse_safely(&rt);
                }
                let _ = rt.tx.send(HookEvent::DcsFocus(focused));
            }
        }
        if tick_count == 1 || tick_count % 125 == 0 {
            let is_running = prev_focused || check_dcs_process_running();
            if is_running != prev_running {
                prev_running = is_running;
                let _ = rt.tx.send(HookEvent::DcsRunning(is_running));
            }
        }

        thread::sleep(Duration::from_millis(8));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn win32_ll_hooks_install_successfully() {
        let (tx, rx) = std::sync::mpsc::channel();
        let mut th = Win32HookThread::start(tx, WorkerConfig::default());
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        let mut got_status = None;
        while std::time::Instant::now() < deadline {
            if let Ok(ev) = rx.recv_timeout(Duration::from_millis(50)) {
                if let HookEvent::Status { hooks_active, error } = ev {
                    got_status = Some((hooks_active, error));
                    break;
                }
            }
        }
        th.stop();
        assert_eq!(got_status, Some((true, None)));
    }

    #[test]
    fn does_not_suppress_bound_keys_when_disconnected_or_typing() {
        let (tx, _rx) = std::sync::mpsc::channel();
        let cfg = WorkerConfig {
            suppressed_keys: vec![SuppressedKeyCombo {
                vk_code: 0x51, // Q
                modifiers: vec![],
            }],
            ..WorkerConfig::default()
        };
        let rt = HookRuntime {
            tx,
            config: Mutex::new(cfg),
            recording_active: Arc::new(AtomicBool::new(false)),
            joy_wheel_suppressed: Arc::new(AtomicBool::new(false)),
            telemetry_connected: Arc::new(AtomicBool::new(false)),
            external_view_active: Arc::new(AtomicBool::new(false)),
            typing_in_input: Arc::new(AtomicBool::new(false)),
            dcs_focused: AtomicBool::new(true),
            held_vks: Mutex::new(HashSet::new()),
            held_mouse: Mutex::new(HashSet::new()),
            suppressed_held_vks: Mutex::new(HashSet::new()),
            suppressed_held_mouse: Mutex::new(HashSet::new()),
            smart_mouse_gate: Mutex::new(SmartMouseSwitchGate::default()),
            last_mouse_pt: Mutex::new(None),
        };

        // DCS focused in menu/controls (telemetry_connected = false) -> must NOT suppress
        assert!(!should_suppress_vk(&rt, 0x51, true, false));

        // Active flight + DCS focused -> suppresses Q
        rt.telemetry_connected.store(true, Ordering::Relaxed);
        assert!(should_suppress_vk(&rt, 0x51, true, false));
        assert!(should_suppress_vk(&rt, 0x51, false, true));

        // Typing in Better Camera input -> must NOT suppress
        rt.typing_in_input.store(true, Ordering::Relaxed);
        assert!(!should_suppress_vk(&rt, 0x51, true, false));
    }
}
