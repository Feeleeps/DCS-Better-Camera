use dcs_cam_core::dcs_clash::find_dcs_clashes;
use dcs_cam_core::dcs_installer::detect_installations;
use dcs_cam_core::dcs_view_limits::resolve_for_aircraft;
use dcs_cam_core::defaults::{
    create_default_watcher_status, get_preset_internal_view_type, is_walkaround_aircraft,
};
use dcs_cam_core::profile_store::ProfileStore;
use dcs_cam_core::time_util::now_epoch_ms;
use dcs_cam_core::types::{
    AppBootstrapState, AppSettings, AppUpdateStatus, CameraMode, CameraPose, CameraPreset,
    DcsInstallation, DcsKeyClash, DcsNativeView, DcsTelemetry, DcsWatcherStatus,
    ExternalAttachMode, InputStatus, ManipulationAction, RecordingResult,
};
use dcs_cam_win32::headtracker::{HeadtrackerBridge, HeadtrackerObserver, HeadtrackerPose};
use dcs_cam_win32::input_manager::{InputManager, InputObserver};
use dcs_cam_win32::overlay_win32;
use dcs_cam_win32::udp_bridge::{AxisRates, UdpBridge, UdpObserver};
use dcs_cam_win32::updater::{AppUpdaterService, UpdateObserver};
use dcs_cam_win32::watcher::DcsWatcherService;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI8, AtomicIsize, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::menu::CheckMenuItem;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewWindow, Wry};

#[derive(Debug, Clone, Copy)]
pub struct SavedBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub struct RuntimeState {
    pub store: Mutex<ProfileStore>,
    pub watcher_service: Mutex<DcsWatcherService>,
    pub cached_watcher_status: Mutex<DcsWatcherStatus>,
    pub updater_service: AppUpdaterService,
    pub udp_bridge: Mutex<Option<UdpBridge>>,
    pub headtracker: Mutex<Option<HeadtrackerBridge>>,
    pub input_manager: Mutex<Option<Arc<InputManager>>>,

    pub active_aircraft_id: Mutex<String>,
    pub last_activated_preset_id: Mutex<Option<String>>,
    pub was_telemetry_connected: AtomicBool,
    pub walkaround_paused: AtomicBool,
    pub external_activated_while_unfocused: AtomicBool,
    pub prev_dcs_focused: AtomicBool,
    pub saw_dcs_running_this_session: AtomicBool,
    pub launched_by_watcher: bool,
    pub opened_manually_since_watcher_launch: AtomicBool,

    pub main_target_visible: AtomicBool,
    pub shown_over_dcs: AtomicBool,
    pub main_hwnd: AtomicIsize,
    pub last_topmost: AtomicI8,
    pub saved_full_bounds: Mutex<Option<SavedBounds>>,
    pub fade_gen: AtomicU64,
    pub blur_gen: AtomicU64,
    pub auto_close_gen: AtomicU64,
    pub current_opacity: Mutex<f64>,

    pub pending_capture_tx: Mutex<Option<mpsc::Sender<CameraPose>>>,
    pub tray_start_item: Mutex<Option<CheckMenuItem<Wry>>>,
    pub tray_trackir_item: Mutex<Option<CheckMenuItem<Wry>>>,
    pub last_tray_trackir_checked: AtomicBool,
    pub cached_installations: Mutex<Option<Vec<DcsInstallation>>>,
    pub cached_clashes: Mutex<Option<(String, Vec<DcsKeyClash>)>>,
}

pub fn resolve_data_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("dcs-better-camera")
}

impl RuntimeState {
    pub fn new(launched_by_watcher: bool, version: &str) -> Arc<Self> {
        let data_dir = resolve_data_dir();
        let store = ProfileStore::new(&data_dir);
        let exe_path = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("dcs-better-camera.exe"));
        let watcher_service = DcsWatcherService::new(&data_dir, exe_path);
        let updater_service = AppUpdaterService::new(version);

        Arc::new(Self {
            store: Mutex::new(store),
            watcher_service: Mutex::new(watcher_service),
            cached_watcher_status: Mutex::new(create_default_watcher_status()),
            updater_service,
            udp_bridge: Mutex::new(None),
            headtracker: Mutex::new(None),
            input_manager: Mutex::new(None),
            active_aircraft_id: Mutex::new("FA-18C_hornet".to_string()),
            last_activated_preset_id: Mutex::new(None),
            was_telemetry_connected: AtomicBool::new(false),
            walkaround_paused: AtomicBool::new(false),
            external_activated_while_unfocused: AtomicBool::new(false),
            prev_dcs_focused: AtomicBool::new(false),
            saw_dcs_running_this_session: AtomicBool::new(false),
            launched_by_watcher,
            opened_manually_since_watcher_launch: AtomicBool::new(false),
            main_target_visible: AtomicBool::new(true),
            shown_over_dcs: AtomicBool::new(false),
            main_hwnd: AtomicIsize::new(0),
            last_topmost: AtomicI8::new(-1),
            saved_full_bounds: Mutex::new(None),
            fade_gen: AtomicU64::new(0),
            blur_gen: AtomicU64::new(0),
            auto_close_gen: AtomicU64::new(0),
            current_opacity: Mutex::new(0.0),
            pending_capture_tx: Mutex::new(None),
            tray_start_item: Mutex::new(None),
            tray_trackir_item: Mutex::new(None),
            last_tray_trackir_checked: AtomicBool::new(false),
            cached_installations: Mutex::new(None),
            cached_clashes: Mutex::new(None),
        })
    }

    pub fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
        app.get_webview_window("main")
    }

    pub fn hwnd_of(win: &WebviewWindow) -> Option<isize> {
        win.hwnd().ok().map(|h| h.0 as isize)
    }

    pub fn cached_hwnd(&self) -> Option<isize> {
        let h = self.main_hwnd.load(Ordering::Relaxed);
        if h != 0 {
            Some(h)
        } else {
            None
        }
    }

    fn apply_topmost_if_changed(&self, hwnd: isize, topmost: bool) {
        let want = if topmost { 1 } else { 0 };
        if self.last_topmost.swap(want, Ordering::Relaxed) != want {
            crate::logger::set_main_op(if topmost { "set_topmost:true" } else { "set_topmost:false" });
            overlay_win32::set_topmost(hwnd, topmost);
        }
    }

    pub fn get_telemetry(&self) -> DcsTelemetry {
        self.udp_bridge
            .lock()
            .unwrap()
            .as_ref()
            .map(|u| u.get_telemetry())
            .unwrap_or_else(dcs_cam_core::defaults::create_initial_telemetry)
    }

    pub fn input_manager_handle(&self) -> Option<Arc<InputManager>> {
        self.input_manager.lock().unwrap().clone()
    }

    pub fn get_input_status(&self) -> InputStatus {
        self.input_manager_handle()
            .map(|im| im.get_status())
            .unwrap_or(InputStatus {
                hooks_active: false,
                dcs_focused: false,
                dcs_running: false,
                connected_joysticks: Vec::new(),
                error: None,
            })
    }

    pub fn send_udp(&self, payload: &Value) {
        if let Some(u) = self.udp_bridge.lock().unwrap().as_ref() {
            u.send_command(payload);
        }
    }

    pub fn sync_input_config(&self) {
        let active_id = self.active_aircraft_id.lock().unwrap().clone();
        let (keybinds, presets, settings) = {
            let mut st = self.store.lock().unwrap();
            let profile = st.get_or_create_profile(&active_id, None);
            (
                st.get_keybinds().clone(),
                profile.presets,
                st.get_settings().clone(),
            )
        };
        if let Some(im) = self.input_manager_handle() {
            im.update_config(keybinds, presets, settings);
        }
    }

    pub fn send_lua_settings(&self, settings: &AppSettings) {
        self.send_udp(&json!({
            "type": "set_settings",
            "autoHideExternalInfoBar": settings.auto_hide_external_info_bar,
            "effects": settings.effects,
        }));
    }

    pub fn send_aircraft_view_limits(&self, aircraft_id: &str) {
        let custom_path = self.store.lock().unwrap().get_settings().custom_dcs_path.clone();
        let limits = resolve_for_aircraft(aircraft_id, None, &custom_path);
        self.send_udp(&json!({
            "type": "set_view_limits",
            "viewLimits": limits,
        }));
    }

    pub fn invalidate_dcs_caches(&self, installations: bool, clashes: bool) {
        if installations {
            *self.cached_installations.lock().unwrap() = None;
        }
        if clashes {
            *self.cached_clashes.lock().unwrap() = None;
        }
    }

    pub fn build_bootstrap_state(&self) -> AppBootstrapState {
        let active_id = self.active_aircraft_id.lock().unwrap().clone();
        let (profiles, keybinds, settings) = {
            let st = self.store.lock().unwrap();
            (
                st.get_profiles().clone(),
                st.get_keybinds().clone(),
                st.get_settings().clone(),
            )
        };
        let dcs_clashes = {
            let cached = self.cached_clashes.lock().unwrap().clone();
            match cached {
                Some((ref cached_id, ref clashes)) if cached_id == &active_id => clashes.clone(),
                _ => {
                    let active_presets = profiles
                        .get(&active_id)
                        .map(|p| p.presets.clone())
                        .unwrap_or_default();
                    let clashes = find_dcs_clashes(
                        &active_id,
                        &keybinds,
                        &active_presets,
                        None,
                        &settings.custom_dcs_path,
                    );
                    *self.cached_clashes.lock().unwrap() =
                        Some((active_id.clone(), clashes.clone()));
                    clashes
                }
            }
        };
        let installations = {
            let cached = self.cached_installations.lock().unwrap().clone();
            if let Some(inst) = cached {
                inst
            } else {
                let inst = detect_installations(None, &settings.custom_dcs_path);
                *self.cached_installations.lock().unwrap() = Some(inst.clone());
                inst
            }
        };
        AppBootstrapState {
            profiles,
            active_aircraft_id: active_id,
            keybinds,
            settings,
            telemetry: self.get_telemetry(),
            installations,
            input_status: self.get_input_status(),
            watcher_status: self.cached_watcher_status.lock().unwrap().clone(),
            update_status: self.updater_service.get_status(),
            overlay_visible: self.main_target_visible.load(Ordering::Relaxed),
            dcs_clashes,
        }
    }

    pub fn broadcast_state(&self, app: &AppHandle) {
        crate::logger::set_bg_op("broadcast_state");
        let state = self.build_bootstrap_state();
        let _ = app.emit("event:stateUpdated", state);
    }

    pub fn emit_settings_updated(&self, app: &AppHandle, settings: &AppSettings) {
        crate::logger::set_bg_op("emit_settings_updated");
        let _ = app.emit("event:settingsUpdated", settings);
    }

    pub fn activate_preset(&self, app: &AppHandle, aircraft_id: &str, preset_id: &str) {
        let (preset, settings) = {
            let mut st = self.store.lock().unwrap();
            let profile = st.get_or_create_profile(aircraft_id, None);
            let Some(preset) = profile.presets.into_iter().find(|p| p.id == preset_id) else {
                return;
            };
            (preset, st.get_settings().clone())
        };

        *self.last_activated_preset_id.lock().unwrap() = Some(preset.id.clone());
        self.walkaround_paused.store(false, Ordering::Relaxed);
        let dcs_focused = self.get_input_status().dcs_focused;
        self.external_activated_while_unfocused.store(
            preset.mode == CameraMode::External && !dcs_focused,
            Ordering::Relaxed,
        );
        if let Some(im) = self.input_manager_handle() {
            im.set_native_view_paused(false);
        }
        let _ = app.emit("event:activePresetChanged", &preset.id);

        let view_limits = resolve_for_aircraft(aircraft_id, None, &settings.custom_dcs_path);
        let internal_view_type = if preset.mode == CameraMode::Internal {
            Some(get_preset_internal_view_type(&preset))
        } else {
            None
        };
        self.send_udp(&json!({
            "type": "apply_preset",
            "presetId": preset.id,
            "mode": preset.mode,
            "internalViewType": internal_view_type,
            "attachMode": preset.attach_mode,
            "pose": preset.pose,
            "transitionDurationMs": preset.transition_duration_ms,
            "easing": preset.easing,
            "releaseToHeadtracker": preset.release_to_headtracker,
            "minFov": settings.min_fov,
            "maxFov": settings.max_fov,
            "autoHideExternalInfoBar": settings.auto_hide_external_info_bar,
            "effects": settings.effects,
            "viewLimits": view_limits,
        }));
    }

    pub fn cycle_preset(&self, app: &AppHandle, mode: CameraMode, direction: i32) {
        let active_id = self.active_aircraft_id.lock().unwrap().clone();
        let mut list: Vec<CameraPreset> = {
            let mut st = self.store.lock().unwrap();
            st.get_or_create_profile(&active_id, None)
                .presets
                .into_iter()
                .filter(|p| p.mode == mode && p.include_in_cycle)
                .collect()
        };
        if list.is_empty() {
            return;
        }
        list.sort_by_key(|p| p.order);
        let current_id = self
            .get_telemetry()
            .active_preset_id
            .or_else(|| self.last_activated_preset_id.lock().unwrap().clone());
        let cur_idx = current_id
            .as_deref()
            .and_then(|cid| list.iter().position(|p| p.id == cid));
        let len = list.len() as i32;
        let next_idx = match cur_idx {
            None => 0usize,
            Some(i) => ((i as i32 + direction).rem_euclid(len)) as usize,
        };
        self.activate_preset(app, &active_id, &list[next_idx].id);
    }

    pub fn capture_current_to_preset(
        &self,
        mode: CameraMode,
        attach_mode: ExternalAttachMode,
    ) -> CameraPose {
        let (tx, rx) = mpsc::channel();
        *self.pending_capture_tx.lock().unwrap() = Some(tx);
        self.send_udp(&json!({
            "type": "capture_current",
            "mode": mode,
            "attachMode": attach_mode,
        }));
        match rx.recv_timeout(Duration::from_millis(600)) {
            Ok(pose) => pose,
            Err(_) => {
                *self.pending_capture_tx.lock().unwrap() = None;
                self.get_telemetry().live_pose
            }
        }
    }

    pub fn trigger_static_world_cam(&self, app: &AppHandle) {
        self.walkaround_paused.store(false, Ordering::Relaxed);
        let dcs_focused = self.get_input_status().dcs_focused;
        self.external_activated_while_unfocused
            .store(!dcs_focused, Ordering::Relaxed);
        if let Some(im) = self.input_manager_handle() {
            im.set_native_view_paused(false);
        }
        let settings = self.store.lock().unwrap().get_settings().clone();
        self.send_udp(&json!({
            "type": "drop_static_cam",
            "minFov": settings.min_fov,
            "maxFov": settings.max_fov,
            "autoHideExternalInfoBar": settings.auto_hide_external_info_bar,
        }));
        let _ = app.emit("event:telemetry", self.get_telemetry());
    }

    pub fn capture_and_activate_preset(
        &self,
        app: &AppHandle,
        mode: CameraMode,
        attach_mode: ExternalAttachMode,
    ) {
        let pose = self.capture_current_to_preset(mode, attach_mode);
        let active_id = self.active_aircraft_id.lock().unwrap().clone();
        let preset_id = {
            let mut st = self.store.lock().unwrap();
            let profile = st.get_or_create_profile(&active_id, None);
            let same_mode_count = profile.presets.iter().filter(|p| p.mode == mode).count() + 1;
            let is_static_world =
                mode == CameraMode::External && attach_mode == ExternalAttachMode::Free;
            let base_name = if mode == CameraMode::Internal {
                "Cockpit"
            } else if is_static_world {
                "Static World"
            } else {
                "External"
            };
            let name_count = if is_static_world {
                profile
                    .presets
                    .iter()
                    .filter(|p| p.name.starts_with(base_name))
                    .count()
                    + 1
            } else {
                same_mode_count
            };
            let settings = st.get_settings().clone();
            let preset = CameraPreset {
                id: format!("preset-{}", now_epoch_ms()),
                name: format!("{base_name} {name_count}"),
                mode,
                internal_view_type: if mode == CameraMode::Internal {
                    Some(dcs_cam_core::types::InternalViewType::Pilot)
                } else {
                    None
                },
                attach_mode,
                pose,
                transition_duration_ms: if is_static_world {
                    0
                } else {
                    settings.default_transition_ms
                },
                easing: settings.default_easing,
                release_to_headtracker: false,
                include_in_cycle: true,
                binding: None,
                extra_bindings: Vec::new(),
                order: (same_mode_count as i32) - 1,
            };
            let id = preset.id.clone();
            st.upsert_preset(&active_id, preset);
            id
        };
        self.sync_input_config();
        self.broadcast_state(app);
        self.activate_preset(app, &active_id, &preset_id);
    }

    pub fn should_show_in_taskbar(&self, settings: &AppSettings) -> bool {
        if !settings.onboarding_completed {
            return true;
        }
        if self.launched_by_watcher && !self.opened_manually_since_watcher_launch.load(Ordering::Relaxed)
        {
            return false;
        }
        if !settings.compact_mode {
            return true;
        }
        settings.startup_mode != dcs_cam_core::types::StartupMode::Tray
    }

    pub fn sync_taskbar_style(&self, win: &tauri::WebviewWindow, settings: &AppSettings) {
        let show_in_taskbar =
            !self.shown_over_dcs.load(Ordering::Relaxed) && self.should_show_in_taskbar(settings);
        let _ = win.set_skip_taskbar(!show_in_taskbar);
        if let Some(hwnd) = Self::hwnd_of(win) {
            overlay_win32::set_tool_window(hwnd, !show_in_taskbar);
        }
    }

    pub fn apply_window_layout(
        &self,
        app: &AppHandle,
        updated: &AppSettings,
        was_showing_compact: bool,
    ) {
        let Some(win) = Self::main_window(app) else {
            return;
        };
        let now_showing_compact = updated.onboarding_completed && updated.compact_mode;
        self.sync_taskbar_style(&win, updated);
        let _ = win.set_always_on_top(updated.always_on_top);

        if now_showing_compact != was_showing_compact {
            if now_showing_compact {
                let was_max = win.is_maximized().unwrap_or(false);
                if !was_max {
                    if let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) {
                        let scale = win.scale_factor().unwrap_or(1.0);
                        *self.saved_full_bounds.lock().unwrap() = Some(SavedBounds {
                            x: (pos.x as f64 / scale).round() as i32,
                            y: (pos.y as f64 / scale).round() as i32,
                            width: (size.width as f64 / scale).round() as u32,
                            height: (size.height as f64 / scale).round() as u32,
                        });
                    }
                } else {
                    let _ = win.unmaximize();
                }
                let _ = win.set_min_size(Some(LogicalSize::new(340.0, 400.0)));
                let _ = win.set_size(LogicalSize::new(420.0, 560.0));
            } else {
                let _ = win.set_min_size(Some(LogicalSize::new(960.0, 640.0)));
                let saved = *self.saved_full_bounds.lock().unwrap();
                if let Some(b) = saved.filter(|b| b.width >= 960 && b.height >= 640) {
                    let _ = win.set_position(LogicalPosition::new(b.x as f64, b.y as f64));
                    let _ = win.set_size(LogicalSize::new(b.width as f64, b.height as f64));
                } else {
                    let _ = win.set_size(LogicalSize::new(1240.0, 800.0));
                }
            }
        }
    }

    pub fn sync_overlay_top_most(self: &Arc<Self>, app: &AppHandle) {
        let gen = self.blur_gen.fetch_add(1, Ordering::SeqCst) + 1;
        let settings = self.store.lock().unwrap().get_settings().clone();
        if settings.always_on_top {
            let st_ui = Arc::clone(self);
            let _ = app.run_on_main_thread(move || {
                if let Some(hwnd) = st_ui.cached_hwnd() {
                    st_ui.apply_topmost_if_changed(hwnd, true);
                }
            });
            return;
        }
        let dcs_focused = self.get_input_status().dcs_focused;
        let shown_over_dcs = self.shown_over_dcs.load(Ordering::Relaxed);
        let app_focused = self
            .cached_hwnd()
            .is_some_and(overlay_win32::is_focused);
        if dcs_focused || (app_focused && shown_over_dcs) {
            let st_ui = Arc::clone(self);
            let _ = app.run_on_main_thread(move || {
                if let Some(hwnd) = st_ui.cached_hwnd() {
                    st_ui.apply_topmost_if_changed(hwnd, true);
                }
            });
            return;
        }

        let st_clone = Arc::clone(self);
        let app_clone = app.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(200));
            if st_clone.blur_gen.load(Ordering::SeqCst) != gen {
                return;
            }
            let st_ui = Arc::clone(&st_clone);
            let app_ui = app_clone.clone();
            let _ = app_clone.run_on_main_thread(move || {
                if st_ui.blur_gen.load(Ordering::SeqCst) != gen {
                    return;
                }
                let Some(hwnd) = st_ui.cached_hwnd() else {
                    return;
                };
                crate::logger::set_main_op("sync_overlay_top_most_delayed");
                let latest = st_ui.store.lock().unwrap().get_settings().clone();
                if latest.always_on_top {
                    return;
                }
                let now_dcs = st_ui.get_input_status().dcs_focused;
                let now_app = overlay_win32::is_focused(hwnd);
                let now_shown = st_ui.shown_over_dcs.load(Ordering::Relaxed);
                if now_dcs || (now_app && now_shown) {
                    st_ui.apply_topmost_if_changed(hwnd, true);
                    return;
                }
                st_ui.apply_topmost_if_changed(hwnd, false);
                if now_shown
                    && latest.only_when_dcs_focused
                    && latest.startup_mode == dcs_cam_core::types::StartupMode::Tray
                    && latest.compact_mode
                    && st_ui.main_target_visible.load(Ordering::Relaxed)
                {
                    st_ui.shown_over_dcs.store(false, Ordering::Relaxed);
                    st_ui.fade_main_window(&app_ui, false, false);
                }
            });
        });
    }

    pub fn fade_main_window(self: &Arc<Self>, app: &AppHandle, should_show: bool, focus_window: bool) {
        let gen = self.fade_gen.fetch_add(1, Ordering::SeqCst) + 1;
        self.main_target_visible.store(should_show, Ordering::Relaxed);
        let settings = self.store.lock().unwrap().get_settings().clone();
        crate::logger::info(
            "overlay",
            &format!("fade_main_window show={should_show} focus={focus_window}"),
        );

        // Dispatch initial Win32 window state mutations strictly on the main thread
        // to avoid cross-thread ShowWindow / SetWindowPos / WebView2 deadlocks.
        let st_init = Arc::clone(self);
        let app_init = app.clone();
        let settings_init = settings.clone();
        let _ = app.run_on_main_thread(move || {
            if st_init.fade_gen.load(Ordering::SeqCst) != gen {
                return;
            }
            crate::logger::set_main_op("fade_init");
            let Some(win) = Self::main_window(&app_init) else {
                return;
            };
            let Some(hwnd) = st_init.cached_hwnd().or_else(|| Self::hwnd_of(&win)) else {
                return;
            };
            let currently_visible = overlay_win32::is_visible_unminimized(hwnd);
            if should_show {
                crate::logger::set_main_op("fade_init:sync_taskbar");
                st_init.sync_taskbar_style(&win, &settings_init);
                overlay_win32::restore_if_minimized(hwnd);
                if !currently_visible {
                    *st_init.current_opacity.lock().unwrap() = 0.0;
                    overlay_win32::set_opacity(hwnd, 0.0);
                    if focus_window {
                        crate::logger::set_main_op("fade_init:show_and_focus");
                        overlay_win32::show_and_focus(hwnd);
                    } else {
                        crate::logger::set_main_op("fade_init:show_inactive");
                        overlay_win32::show_inactive(hwnd);
                    }
                } else if focus_window {
                    crate::logger::set_main_op("fade_init:show_and_focus");
                    overlay_win32::show_and_focus(hwnd);
                }
                let dcs_focused = st_init.get_input_status().dcs_focused;
                let keep_top = settings_init.always_on_top
                    || dcs_focused
                    || st_init.shown_over_dcs.load(Ordering::Relaxed);
                st_init.apply_topmost_if_changed(hwnd, keep_top);
            } else {
                st_init.shown_over_dcs.store(false, Ordering::Relaxed);
                if overlay_win32::is_focused(hwnd) {
                    crate::logger::set_main_op("fade_init:focus_dcs_window");
                    overlay_win32::focus_dcs_window();
                }
            }
            crate::logger::set_main_op("fade_init:done");
        });

        let start_opacity = *self.current_opacity.lock().unwrap();
        let target_opacity = if should_show { 1.0 } else { 0.0 };
        let duration_ms = if should_show { 190.0 } else { 160.0 };
        let st_clone = Arc::clone(self);
        let app_clone = app.clone();
        thread::spawn(move || {
            let start = Instant::now();
            loop {
                if st_clone.fade_gen.load(Ordering::SeqCst) != gen {
                    return;
                }
                let elapsed = start.elapsed().as_secs_f64() * 1000.0;
                let raw_t = (elapsed / duration_ms).min(1.0);
                let eased = if should_show {
                    1.0 - (1.0 - raw_t).powi(3)
                } else {
                    1.0 - (1.0 - raw_t).powi(2)
                };
                let next = (start_opacity + (target_opacity - start_opacity) * eased).clamp(0.0, 1.0);
                *st_clone.current_opacity.lock().unwrap() = next;

                let st_ui = Arc::clone(&st_clone);
                let app_ui = app_clone.clone();
                let done = raw_t >= 1.0;
                let always_on_top = settings.always_on_top;
                let _ = app_clone.run_on_main_thread(move || {
                    if st_ui.fade_gen.load(Ordering::SeqCst) != gen {
                        return;
                    }
                    let Some(hwnd) = st_ui.cached_hwnd() else {
                        return;
                    };
                    if done {
                        crate::logger::set_main_op("fade_done");
                        *st_ui.current_opacity.lock().unwrap() = target_opacity;
                        overlay_win32::set_opacity(hwnd, target_opacity);
                        if !should_show {
                            if !always_on_top {
                                st_ui.apply_topmost_if_changed(hwnd, false);
                            }
                            if overlay_win32::is_focused(hwnd) {
                                crate::logger::set_main_op("fade_done:focus_dcs_window");
                                overlay_win32::focus_dcs_window();
                            }
                            crate::logger::set_main_op("fade_done:hide_window");
                            overlay_win32::hide_window(hwnd);
                            // Broadcast off the main thread so disk I/O never stalls the message loop.
                            let st_bg = Arc::clone(&st_ui);
                            let app_bg = app_ui.clone();
                            thread::spawn(move || {
                                st_bg.broadcast_state(&app_bg);
                            });
                        }
                        crate::logger::set_main_op("fade_done:ok");
                    } else {
                        crate::logger::set_main_op("fade_step:set_opacity");
                        overlay_win32::set_opacity(hwnd, next);
                    }
                });

                if done {
                    return;
                }
                thread::sleep(Duration::from_millis(16));
            }
        });
    }

    pub fn toggle_overlay_window(
        self: &Arc<Self>,
        app: &AppHandle,
        force: Option<bool>,
        focus_on_show: bool,
    ) -> bool {
        let currently_visible = self
            .cached_hwnd()
            .is_some_and(|hwnd| {
                overlay_win32::is_visible_unminimized(hwnd)
                    && self.main_target_visible.load(Ordering::Relaxed)
            });
        let should_show = force.unwrap_or(!currently_visible);
        if should_show {
            let status = self.get_input_status();
            let over_dcs = status.dcs_focused
                || status.dcs_running
                    && self.store.lock().unwrap().get_settings().compact_mode;
            self.shown_over_dcs.store(over_dcs, Ordering::Relaxed);
        } else {
            self.shown_over_dcs.store(false, Ordering::Relaxed);
        }
        self.fade_main_window(app, should_show, focus_on_show);
        self.broadcast_state(app);
        should_show
    }

    pub fn open_full_ui_in_taskbar(self: &Arc<Self>, app: &AppHandle) {
        self.opened_manually_since_watcher_launch
            .store(true, Ordering::Relaxed);
        self.shown_over_dcs.store(false, Ordering::Relaxed);
        let (was_compact, updated) = {
            let mut st = self.store.lock().unwrap();
            let prev = st.get_settings().clone();
            let was_compact = prev.onboarding_completed && prev.compact_mode;
            let updated = st.update_settings_partial(&json!({ "compactMode": false }));
            (was_compact, updated)
        };
        self.apply_window_layout(app, &updated, was_compact);
        self.refresh_tray_checked(app);
        self.fade_main_window(app, true, true);
        self.sync_overlay_top_most(app);
        self.broadcast_state(app);
    }

    pub fn refresh_tray_checked(&self, app: &AppHandle) {
        let is_tray = self.store.lock().unwrap().get_settings().startup_mode
            == dcs_cam_core::types::StartupMode::Tray;
        let is_handoff = self.get_telemetry().headtracker_handoff;
        self.last_tray_trackir_checked
            .store(is_handoff, Ordering::Relaxed);
        let start_item = self.tray_start_item.lock().unwrap().clone();
        let trackir_item = self.tray_trackir_item.lock().unwrap().clone();
        let _ = app.run_on_main_thread(move || {
            crate::logger::set_main_op("refresh_tray_checked");
            if let Some(item) = start_item.as_ref() {
                let _ = item.set_checked(is_tray);
            }
            if let Some(item) = trackir_item.as_ref() {
                let _ = item.set_checked(is_handoff);
            }
        });
    }

    pub fn set_tray_trackir_checked(&self, app: &AppHandle, checked: bool) {
        self.last_tray_trackir_checked
            .store(checked, Ordering::Relaxed);
        let trackir_item = self.tray_trackir_item.lock().unwrap().clone();
        let _ = app.run_on_main_thread(move || {
            crate::logger::set_main_op("set_tray_trackir_checked");
            if let Some(item) = trackir_item.as_ref() {
                let _ = item.set_checked(checked);
            }
        });
    }

    pub fn activate_dcs_view(&self, app: &AppHandle, view: DcsNativeView) {
        if view == DcsNativeView::Walkaround {
            let t = self.get_telemetry();
            if !t.override_active && t.native_view == Some(DcsNativeView::Walkaround) {
                self.walkaround_paused.store(false, Ordering::Relaxed);
                if let Some(im) = self.input_manager.lock().unwrap().as_ref() {
                    im.set_native_view_paused(false);
                }
                let active_id = self.active_aircraft_id.lock().unwrap().clone();
                let last_id = self.last_activated_preset_id.lock().unwrap().clone();
                let found_id = {
                    let mut st = self.store.lock().unwrap();
                    let profile = st.get_or_create_profile(&active_id, None);
                    last_id.and_then(|lid| {
                        profile
                            .presets
                            .into_iter()
                            .find(|p| p.id == lid && p.mode == CameraMode::Internal)
                            .map(|p| p.id)
                    })
                };
                if let Some(pid) = found_id {
                    self.activate_preset(app, &active_id, &pid);
                } else {
                    self.send_udp(&json!({ "type": "set_override", "enabled": true }));
                }
            } else {
                self.walkaround_paused.store(true, Ordering::Relaxed);
                if let Some(im) = self.input_manager_handle() {
                    im.set_native_view_paused(true);
                }
                self.send_udp(&json!({ "type": "dcs_view", "view": "walkaround", "skipCommand": true }));
            }
            return;
        }
        self.walkaround_paused.store(false, Ordering::Relaxed);
        if let Some(im) = self.input_manager_handle() {
            im.set_native_view_paused(true);
        }
        self.send_udp(&json!({ "type": "dcs_view", "view": view.as_str() }));
    }
}

pub struct TauriBridgeObserver {
    pub app: AppHandle,
    pub state: Arc<RuntimeState>,
}

impl UdpObserver for TauriBridgeObserver {
    fn on_telemetry(&self, telemetry: DcsTelemetry) {
        let prev_conn = self
            .state
            .was_telemetry_connected
            .swap(telemetry.connected, Ordering::Relaxed);
        let just_connected = telemetry.connected && !prev_conn;
        if telemetry.connected {
            self.state
                .saw_dcs_running_this_session
                .store(true, Ordering::Relaxed);
        }

        let was_connected = telemetry.connected != prev_conn;
        if was_connected {
            crate::logger::info(
                "telemetry",
                &format!(
                    "DCS telemetry connected={} aircraft={}",
                    telemetry.connected, telemetry.aircraft_name
                ),
            );
        }
        if telemetry.connected && !telemetry.aircraft_name.is_empty() && telemetry.aircraft_name != "Unknown" {
            let cur_id = self.state.active_aircraft_id.lock().unwrap().clone();
            if telemetry.aircraft_name != cur_id || just_connected {
                let switched = telemetry.aircraft_name != cur_id;
                if switched {
                    crate::logger::info(
                        "telemetry",
                        &format!("Aircraft switched: {} -> {}", cur_id, telemetry.aircraft_name),
                    );
                }
                *self.state.active_aircraft_id.lock().unwrap() = telemetry.aircraft_name.clone();
                let settings = {
                    let mut st = self.state.store.lock().unwrap();
                    st.get_or_create_profile(&telemetry.aircraft_name, None);
                    st.get_settings().clone()
                };
                self.state.sync_input_config();
                self.state.send_lua_settings(&settings);
                self.state.send_aircraft_view_limits(&telemetry.aircraft_name);
                if switched {
                    self.state.broadcast_state(&self.app);
                }
            }
        }

        if let Some(im) = self.state.input_manager_handle() {
            if telemetry.connected != prev_conn {
                im.set_telemetry_connected(telemetry.connected);
            }
            let ext_active = telemetry.connected
                && telemetry.override_active
                && telemetry.active_mode == dcs_cam_core::types::CameraMode::External;
            im.set_external_view_active(ext_active);
            if telemetry.connected {
                im.set_active_camera(telemetry.active_mode, telemetry.attach_mode);
                im.set_native_view_paused(
                    !telemetry.override_active && telemetry.native_view.is_some(),
                );
            }
        }
        let prev_handoff = self
            .state
            .last_tray_trackir_checked
            .load(Ordering::Relaxed);
        if telemetry.headtracker_handoff != prev_handoff {
            crate::logger::info(
                "telemetry",
                &format!("headtrackerHandoff -> {}", telemetry.headtracker_handoff),
            );
            self.state
                .set_tray_trackir_checked(&self.app, telemetry.headtracker_handoff);
        }
        crate::logger::set_bg_op("emit_telemetry");
        let _ = self.app.emit("event:telemetry", telemetry);
    }

    fn on_captured_pose(&self, pose: CameraPose) {
        if let Some(tx) = self.state.pending_capture_tx.lock().unwrap().take() {
            let _ = tx.send(pose);
        }
    }
}

impl HeadtrackerObserver for TauriBridgeObserver {
    fn on_headtracker_pose(&self, pose: HeadtrackerPose) {
        self.state.send_udp(&json!({
            "type": "headtracker_pose",
            "x": pose.x,
            "y": pose.y,
            "z": pose.z,
            "yaw": pose.yaw,
            "pitch": pose.pitch,
            "roll": pose.roll,
        }));
    }
}

impl InputObserver for TauriBridgeObserver {
    fn on_status(&self, status: InputStatus) {
        if let Some(ref err) = status.error {
            crate::logger::warn("input", &format!("Input hook error: {err}"));
        }
        if status.dcs_running {
            let was_seen = self
                .state
                .saw_dcs_running_this_session
                .swap(true, Ordering::Relaxed);
            if !was_seen {
                crate::logger::info("dcs", "DCS process detected running");
            }
            self.state.auto_close_gen.fetch_add(1, Ordering::SeqCst);
        } else if self
            .state
            .saw_dcs_running_this_session
            .load(Ordering::Relaxed)
            && self.state.store.lock().unwrap().get_settings().auto_close_with_dcs
        {
            let gen = self.state.auto_close_gen.fetch_add(1, Ordering::SeqCst) + 1;
            crate::logger::info(
                "dcs",
                &format!("DCS process no longer detected; auto-close timer #{gen} started (5s)"),
            );
            let st_clone = Arc::clone(&self.state);
            let app_clone = self.app.clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(5000));
                if st_clone.auto_close_gen.load(Ordering::SeqCst) != gen {
                    return;
                }
                let auto_close = st_clone.store.lock().unwrap().get_settings().auto_close_with_dcs;
                if auto_close && !st_clone.get_input_status().dcs_running {
                    crate::logger::info("dcs", "Auto-close with DCS triggered app exit");
                    app_clone.exit(0);
                }
            });
        }

        let prev_focused = self
            .state
            .prev_dcs_focused
            .swap(status.dcs_focused, Ordering::Relaxed);
        if status.dcs_focused
            && !prev_focused
            && self
                .state
                .external_activated_while_unfocused
                .swap(false, Ordering::Relaxed)
        {
            self.state
                .send_udp(&json!({ "type": "recalibrate_external_zoom" }));
        }

        self.state.sync_overlay_top_most(&self.app);
        let _ = self.app.emit("event:inputStatus", status);
    }

    fn on_axis_input(&self, rates: AxisRates) {
        self.state.send_udp(&json!({
            "type": "axis_input",
            "vx": rates.vx,
            "vy": rates.vy,
            "vz": rates.vz,
            "dyaw": rates.dyaw,
            "dpitch": rates.dpitch,
            "droll": rates.droll,
            "dzoom": rates.dzoom,
            "inertia": rates.inertia,
        }));
    }

    fn on_native_dcs_view_key(&self, view: DcsNativeView) {
        self.state.walkaround_paused.store(false, Ordering::Relaxed);
        self.state.send_udp(&json!({
            "type": "dcs_view",
            "view": view.as_str(),
            "skipCommand": true,
        }));
    }

    fn on_seat_key_pressed(&self, seat: u8) {
        let active_id = self.state.active_aircraft_id.lock().unwrap().clone();
        let auto_pause = self
            .state
            .store
            .lock()
            .unwrap()
            .get_settings()
            .auto_pause_walkaround_seats;
        if !auto_pause || !is_walkaround_aircraft(&active_id) {
            return;
        }
        let t = self.state.get_telemetry();
        if (3..=5).contains(&seat) {
            if t.override_active && t.active_mode == CameraMode::Internal {
                self.state.walkaround_paused.store(true, Ordering::Relaxed);
                if let Some(im) = self.state.input_manager_handle() {
                    im.set_native_view_paused(true);
                }
                self.state.send_udp(&json!({
                    "type": "dcs_view",
                    "view": "walkaround",
                    "skipCommand": true,
                }));
            }
        } else if seat == 1 && self.state.walkaround_paused.load(Ordering::Relaxed) {
            self.state.walkaround_paused.store(false, Ordering::Relaxed);
            if let Some(im) = self.state.input_manager_handle() {
                im.set_native_view_paused(false);
            }
            let return_preset_id = self.state.last_activated_preset_id.lock().unwrap().clone();
            let st_clone = Arc::clone(&self.state);
            let app_clone = self.app.clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_millis(120));
                if st_clone.walkaround_paused.load(Ordering::Relaxed) {
                    return;
                }
                let found_id = {
                    let mut st = st_clone.store.lock().unwrap();
                    let profile = st.get_or_create_profile(&active_id, None);
                    return_preset_id.and_then(|rpid| {
                        profile
                            .presets
                            .into_iter()
                            .find(|p| p.id == rpid && p.mode == CameraMode::Internal)
                            .map(|p| p.id)
                    })
                };
                if let Some(pid) = found_id {
                    st_clone.activate_preset(&app_clone, &active_id, &pid);
                } else {
                    st_clone.send_udp(&json!({ "type": "set_override", "enabled": true }));
                }
            });
        }
    }

    fn on_trigger_preset_cycle(&self, preset_ids: Vec<String>) {
        if preset_ids.is_empty() {
            return;
        }
        let active_id = self.state.active_aircraft_id.lock().unwrap().clone();
        if preset_ids.len() == 1 {
            self.state.activate_preset(&self.app, &active_id, &preset_ids[0]);
            return;
        }
        let t_id = self.state.get_telemetry().active_preset_id;
        let last_id = self.state.last_activated_preset_id.lock().unwrap().clone();
        let current_id = match last_id {
            Some(lid) if preset_ids.contains(&lid) => Some(lid),
            _ => t_id,
        };
        let cur_idx = current_id
            .as_deref()
            .and_then(|cid| preset_ids.iter().position(|id| id == cid));
        let next_idx = match cur_idx {
            Some(i) => (i + 1) % preset_ids.len(),
            None => 0,
        };
        self.state
            .activate_preset(&self.app, &active_id, &preset_ids[next_idx]);
    }

    fn on_trigger_action(&self, action: ManipulationAction) {
        let t = self.state.get_telemetry();
        match action {
            ManipulationAction::ResetCamera => {
                self.state.walkaround_paused.store(false, Ordering::Relaxed);
                if let Some(im) = self.state.input_manager_handle() {
                    im.set_native_view_paused(false);
                }
                self.state.send_udp(&json!({ "type": "reset_camera" }));
            }
            ManipulationAction::ToggleOverlay => {
                crate::logger::info("action", "ToggleOverlay");
                self.state.toggle_overlay_window(&self.app, None, false);
            }
            ManipulationAction::CapturePreset => {
                crate::logger::info("action", "CapturePreset");
                let st_clone = Arc::clone(&self.state);
                let app_clone = self.app.clone();
                thread::spawn(move || {
                    st_clone.capture_and_activate_preset(&app_clone, t.active_mode, t.attach_mode);
                });
            }
            ManipulationAction::DropStaticCam => {
                crate::logger::info("action", "DropStaticCam");
                self.state.trigger_static_world_cam(&self.app);
            }
            ManipulationAction::ToggleHeadtracker => {
                let next = !t.headtracker_handoff;
                crate::logger::info("action", &format!("ToggleHeadtracker -> {next}"));
                self.state.send_udp(&json!({
                    "type": "set_headtracker_handoff",
                    "enabled": next,
                }));
            }
            ManipulationAction::NextInternal => {
                self.state.cycle_preset(&self.app, CameraMode::Internal, 1);
            }
            ManipulationAction::PrevInternal => {
                self.state.cycle_preset(&self.app, CameraMode::Internal, -1);
            }
            ManipulationAction::NextExternal => {
                self.state.cycle_preset(&self.app, CameraMode::External, 1);
            }
            ManipulationAction::PrevExternal => {
                self.state.cycle_preset(&self.app, CameraMode::External, -1);
            }
            ManipulationAction::SpeedIncrease | ManipulationAction::SpeedDecrease => {
                let (key, label, next_speed, updated) = {
                    let mut st = self.state.store.lock().unwrap();
                    let settings = st.get_settings();
                    let cur = settings.move_speed_for(t.active_mode, t.attach_mode);
                    let (min_s, max_s, min_step) =
                        AppSettings::move_speed_bounds(t.active_mode, t.attach_mode);
                    let raw = if action == ManipulationAction::SpeedIncrease {
                        (cur + min_step).max(cur * 1.25)
                    } else {
                        (cur - min_step).min(cur * 0.8)
                    };
                    let next_speed = (raw.clamp(min_s, max_s) * 100.0).round() / 100.0;
                    let (key, label) = match (t.active_mode, t.attach_mode) {
                        (CameraMode::Internal, _) => ("moveSpeed", "Internal"),
                        (CameraMode::External, ExternalAttachMode::Free) => {
                            ("moveSpeedStatic", "Static")
                        }
                        (CameraMode::External, _) => ("moveSpeedExternal", "External"),
                    };
                    let updated = st.update_settings_partial(&json!({ key: next_speed }));
                    (key, label, next_speed, updated)
                };
                let _ = key;
                crate::logger::info(
                    "speed",
                    &format!("{label} move speed -> {next_speed:.2} m/s"),
                );
                self.state.sync_input_config();
                self.state.emit_settings_updated(&self.app, &updated);
            }
            _ => {}
        }
    }

    fn on_recording_result(&self, result: RecordingResult) {
        let _ = self.app.emit("event:recordingResult", result);
    }
}

impl UpdateObserver for TauriBridgeObserver {
    fn on_update_status(&self, status: AppUpdateStatus) {
        let _ = self.app.emit("event:updateStatus", status);
    }
}
