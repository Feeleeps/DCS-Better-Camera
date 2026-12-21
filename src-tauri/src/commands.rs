use dcs_cam_core::dcs_installer::{detect_installations, install_dcs_script, uninstall_dcs_script};
use dcs_cam_core::dcs_key_unbinder::{restore_camera_keys, unbind_camera_keys};
use dcs_cam_core::dcs_view_limits::{
    expand_cockpit_range, hide_bookmarks_bar, restore_bookmarks_bar, restore_cockpit_range,
};
use dcs_cam_core::profile_codec::preview_imported_profile;
use dcs_cam_core::snap_views::import_snap_views_for_aircraft;
use dcs_cam_core::types::{
    AppBootstrapState, AppUpdateStatus, CameraMode, CameraPose, CameraPreset, DcsInstallation,
    DcsNativeView, ExternalAttachMode, InputBinding, InternalViewType, ManipulationAction,
    ProfileExportOptions, ProfileImportOptions, ProfileImportPreview, ProfileImportResult,
    RecordingTarget,
};
use dcs_cam_win32::clipboard::{read_clipboard_text, write_clipboard_text};
use dcs_cam_win32::headtracker::HeadtrackerStatus;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::state::{RuntimeState, TauriBridgeObserver};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSnapResult {
    pub imported_count: usize,
    pub source_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDialogResult {
    pub saved: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportCodeResult {
    pub code: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickImportResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<ProfileImportPreview>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParseImportResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<ProfileImportPreview>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub backup_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnbindResult {
    pub modified_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreKeysResult {
    pub restored_count: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpandRangeResult {
    pub expanded: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreRangeResult {
    pub restored: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HideBookmarksBarResult {
    pub hidden: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreBookmarksBarResult {
    pub restored: bool,
}

#[tauri::command]
pub fn app_get_bootstrap_state(state: State<'_, Arc<RuntimeState>>) -> AppBootstrapState {
    state.build_bootstrap_state()
}

#[tauri::command]
pub fn app_refresh_state(app: AppHandle, state: State<'_, Arc<RuntimeState>>) -> AppBootstrapState {
    let auto_launch = state.store.lock().unwrap().get_settings().auto_launch_with_dcs;
    let watcher_status = state.watcher_service.lock().unwrap().get_status(auto_launch);
    *state.cached_watcher_status.lock().unwrap() = watcher_status;
    state.invalidate_dcs_caches(true, true);
    state.broadcast_state(&app);
    state.build_bootstrap_state()
}

#[tauri::command]
pub fn app_set_active_aircraft(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
) {
    crate::logger::info("ui", &format!("app_set_active_aircraft -> {aircraft_id}"));
    *state.active_aircraft_id.lock().unwrap() = aircraft_id.clone();
    state
        .store
        .lock()
        .unwrap()
        .get_or_create_profile(&aircraft_id, None);
    state.invalidate_dcs_caches(false, true);
    state.sync_input_config();
    state.send_aircraft_view_limits(&aircraft_id);
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn camera_activate_preset(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    preset_id: String,
) {
    state.activate_preset(&app, &aircraft_id, &preset_id);
}

#[tauri::command]
pub fn profile_upsert_preset(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    preset: CameraPreset,
) {
    let binding_changed = {
        let mut st = state.store.lock().unwrap();
        let prev_bindings = st
            .get_profiles()
            .get(&aircraft_id)
            .and_then(|p| p.presets.iter().find(|item| item.id == preset.id))
            .map(|item| (item.binding.clone(), item.extra_bindings.clone()));
        let changed = prev_bindings
            != Some((preset.binding.clone(), preset.extra_bindings.clone()));
        st.upsert_preset(&aircraft_id, preset);
        changed
    };
    if binding_changed {
        state.invalidate_dcs_caches(false, true);
    }
    state.sync_input_config();
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn profile_delete_preset(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    preset_id: String,
) {
    state
        .store
        .lock()
        .unwrap()
        .delete_preset(&aircraft_id, &preset_id);
    state.invalidate_dcs_caches(false, true);
    state.sync_input_config();
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn profile_duplicate_preset(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    preset_id: String,
) -> Option<CameraPreset> {
    let (_, created) = state
        .store
        .lock()
        .unwrap()
        .duplicate_preset(&aircraft_id, &preset_id);
    state.sync_input_config();
    state.broadcast_state(&app);
    created
}

#[tauri::command]
pub fn profile_reorder_presets(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    mode: CameraMode,
    ordered_ids: Vec<String>,
) {
    state
        .store
        .lock()
        .unwrap()
        .reorder_presets(&aircraft_id, mode, &ordered_ids);
    state.sync_input_config();
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn profile_import_starter_presets(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
) {
    state
        .store
        .lock()
        .unwrap()
        .import_starter_presets(&aircraft_id);
    state.invalidate_dcs_caches(false, true);
    state.sync_input_config();
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn profile_import_snap_views(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
) -> ImportSnapResult {
    let (settings, existing) = {
        let mut st = state.store.lock().unwrap();
        let profile = st.get_or_create_profile(&aircraft_id, None);
        (st.get_settings().clone(), profile.presets)
    };
    let internal_count = existing
        .iter()
        .filter(|p| p.mode == CameraMode::Internal)
        .count() as i32;
    let (imported, source_path) = import_snap_views_for_aircraft(
        &aircraft_id,
        settings.default_transition_ms,
        settings.default_easing,
        internal_count,
        None,
        &settings.custom_dcs_path,
    );
    let count = imported.len();
    if count > 0 {
        let prev_map: HashMap<String, CameraPreset> =
            existing.into_iter().map(|p| (p.id.clone(), p)).collect();
        {
            let mut st = state.store.lock().unwrap();
            for mut p in imported {
                if let Some(prev) = prev_map.get(&p.id) {
                    p.binding = prev.binding.clone();
                    p.extra_bindings = prev.extra_bindings.clone();
                    p.order = prev.order;
                }
                st.upsert_preset(&aircraft_id, p);
            }
        }
        state.sync_input_config();
        state.broadcast_state(&app);
    }
    ImportSnapResult {
        imported_count: count,
        source_path,
    }
}

#[tauri::command]
pub async fn profile_export_dialog(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    options: Option<ProfileExportOptions>,
) -> Result<ExportDialogResult, String> {
    let json_text = state
        .store
        .lock()
        .unwrap()
        .export_profile_json(&aircraft_id, options.as_ref())?;
    let default_name = format!("{aircraft_id}.dcs-cam.json");
    let picked = app
        .dialog()
        .file()
        .set_title("Export Aircraft Camera Profile")
        .set_file_name(&default_name)
        .add_filter("DCS Better Camera Profile", &["dcs-cam.json", "json"])
        .blocking_save_file();

    let Some(FilePath::Path(path)) = picked else {
        return Ok(ExportDialogResult {
            saved: false,
            file_name: None,
        });
    };
    fs::write(&path, json_text).map_err(|e| e.to_string())?;
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::to_string);
    Ok(ExportDialogResult {
        saved: true,
        file_name,
    })
}

#[tauri::command]
pub fn profile_export_code(
    state: State<'_, Arc<RuntimeState>>,
    aircraft_id: String,
    options: Option<ProfileExportOptions>,
) -> Result<ExportCodeResult, String> {
    let code = state
        .store
        .lock()
        .unwrap()
        .export_profile_code(&aircraft_id, options.as_ref())?;
    write_clipboard_text(&code);
    Ok(ExportCodeResult { code })
}

#[tauri::command]
pub async fn profile_pick_import_file(app: AppHandle) -> PickImportResult {
    let picked = app
        .dialog()
        .file()
        .set_title("Import Aircraft Camera Profile")
        .add_filter("DCS Camera Profiles", &["json", "dcscam", "txt"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file();
    let Some(FilePath::Path(path)) = picked else {
        return PickImportResult {
            cancelled: Some(true),
            preview: None,
            error: None,
        };
    };
    match fs::read_to_string(&path).and_then(|raw| {
        preview_imported_profile(&raw).map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
    }) {
        Ok(preview) => PickImportResult {
            cancelled: None,
            preview: Some(preview),
            error: None,
        },
        Err(e) => PickImportResult {
            cancelled: None,
            preview: None,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub fn profile_parse_import_text(raw_text: String) -> ParseImportResult {
    match preview_imported_profile(&raw_text) {
        Ok(preview) => ParseImportResult {
            preview: Some(preview),
            error: None,
        },
        Err(e) => ParseImportResult {
            preview: None,
            error: Some(e),
        },
    }
}

#[tauri::command]
pub fn profile_read_clipboard_preview() -> ParseImportResult {
    let raw = read_clipboard_text();
    if raw.trim().is_empty() {
        return ParseImportResult {
            preview: None,
            error: Some("Clipboard is empty.".to_string()),
        };
    }
    match preview_imported_profile(&raw) {
        Ok(preview) => ParseImportResult {
            preview: Some(preview),
            error: None,
        },
        Err(e) => ParseImportResult {
            preview: None,
            error: Some(e),
        },
    }
}

#[tauri::command]
pub fn profile_import_apply(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    raw_text: String,
    options: Option<ProfileImportOptions>,
) -> Result<ProfileImportResult, String> {
    let res = state
        .store
        .lock()
        .unwrap()
        .import_profile(&raw_text, options.as_ref())?;
    *state.active_aircraft_id.lock().unwrap() = res.aircraft_id.clone();
    state.sync_input_config();
    state.send_aircraft_view_limits(&res.aircraft_id);
    state.broadcast_state(&app);
    Ok(res)
}

#[tauri::command]
pub fn input_set_typing(state: State<'_, Arc<RuntimeState>>, typing: bool) {
    if let Some(im) = state.input_manager_handle() {
        im.set_typing_in_input(typing);
    }
}

#[tauri::command]
pub fn camera_stream_live_pose(
    state: State<'_, Arc<RuntimeState>>,
    mode: CameraMode,
    attach_mode: ExternalAttachMode,
    pose: CameraPose,
    internal_view_type: Option<InternalViewType>,
) {
    let settings = state.store.lock().unwrap().get_settings().clone();
    let active_id = state.active_aircraft_id.lock().unwrap().clone();
    let limits =
        dcs_cam_core::dcs_view_limits::resolve_for_aircraft(&active_id, None, &settings.custom_dcs_path);
    state.send_udp(&json!({
        "type": "set_pose",
        "mode": mode,
        "internalViewType": internal_view_type,
        "attachMode": attach_mode,
        "pose": pose,
        "minFov": settings.min_fov,
        "maxFov": settings.max_fov,
        "autoHideExternalInfoBar": settings.auto_hide_external_info_bar,
        "effects": settings.effects,
        "viewLimits": limits,
    }));
}

#[tauri::command]
pub async fn camera_capture_current_view(
    state: State<'_, Arc<RuntimeState>>,
    mode: CameraMode,
    attach_mode: ExternalAttachMode,
) -> Result<CameraPose, String> {
    let st = Arc::clone(&state);
    Ok(tokio_or_std_capture(st, mode, attach_mode))
}

fn tokio_or_std_capture(
    state: Arc<RuntimeState>,
    mode: CameraMode,
    attach_mode: ExternalAttachMode,
) -> CameraPose {
    state.capture_current_to_preset(mode, attach_mode)
}

#[tauri::command]
pub fn camera_drop_static_cam(app: AppHandle, state: State<'_, Arc<RuntimeState>>) {
    state.trigger_static_world_cam(&app);
}

#[tauri::command]
pub fn dcs_activate_native_view(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    view: DcsNativeView,
) {
    state.activate_dcs_view(&app, view);
}

#[tauri::command]
pub fn camera_reset_camera(state: State<'_, Arc<RuntimeState>>) {
    state.walkaround_paused.store(false, Ordering::Relaxed);
    if let Some(im) = state.input_manager_handle() {
        im.set_native_view_paused(false);
    }
    state.send_udp(&json!({ "type": "reset_camera" }));
}

#[tauri::command]
pub fn camera_set_headtracker_handoff(state: State<'_, Arc<RuntimeState>>, enabled: bool) {
    crate::logger::info("ui", &format!("camera_set_headtracker_handoff -> {enabled}"));
    state.send_udp(&json!({ "type": "set_headtracker_handoff", "enabled": enabled }));
}

#[tauri::command]
pub fn keybinds_set(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    action: ManipulationAction,
    binding: Option<InputBinding>,
    slot_index: Option<usize>,
) {
    state
        .store
        .lock()
        .unwrap()
        .set_keybind(action, slot_index, binding);
    state.invalidate_dcs_caches(false, true);
    state.sync_input_config();
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn keybinds_reset_defaults(app: AppHandle, state: State<'_, Arc<RuntimeState>>) {
    state.store.lock().unwrap().reset_default_keybinds();
    state.invalidate_dcs_caches(false, true);
    state.sync_input_config();
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn input_start_recording(state: State<'_, Arc<RuntimeState>>, target: RecordingTarget) {
    if let Some(im) = state.input_manager_handle() {
        im.start_recording(target);
    }
}

#[tauri::command]
pub fn input_cancel_recording(app: AppHandle, state: State<'_, Arc<RuntimeState>>) {
    let obs = TauriBridgeObserver {
        app,
        state: Arc::clone(&state),
    };
    if let Some(im) = state.input_manager_handle() {
        im.cancel_recording(&obs);
    }
}

#[tauri::command]
pub fn input_recording_web_key(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    vk_code: u32,
    is_down: bool,
    ctrl: bool,
    alt: bool,
    shift: bool,
) {
    let obs = TauriBridgeObserver {
        app,
        state: Arc::clone(&state),
    };
    if let Some(im) = state.input_manager_handle() {
        im.handle_web_recording_key(vk_code, is_down, ctrl, alt, shift, &obs);
    }
}

#[tauri::command]
pub fn input_web_hotkey(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    vk_code: u32,
    ctrl: bool,
    alt: bool,
    shift: bool,
) -> bool {
    let obs = TauriBridgeObserver {
        app,
        state: Arc::clone(&state),
    };
    if let Some(im) = state.input_manager_handle() {
        im.handle_web_hotkey(vk_code, ctrl, alt, shift, &obs)
    } else {
        false
    }
}

#[tauri::command]
pub fn settings_update(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    partial: Value,
) {
    let (prev, was_showing_compact, updated) = {
        let mut st = state.store.lock().unwrap();
        let prev = st.get_settings().clone();
        let was_compact = prev.onboarding_completed && prev.compact_mode;
        let updated = st.update_settings_partial(&partial);
        (prev, was_compact, updated)
    };
    let touches_auto_launch = partial.get("autoLaunchWithDcs").is_some()
        || updated.auto_launch_with_dcs != prev.auto_launch_with_dcs;
    let touches_ports = partial.get("txPort").is_some()
        || partial.get("rxPort").is_some()
        || updated.tx_port != prev.tx_port
        || updated.rx_port != prev.rx_port;
    let touches_window = partial.get("compactMode").is_some()
        || partial.get("alwaysOnTop").is_some()
        || partial.get("startupMode").is_some()
        || partial.get("onboardingCompleted").is_some()
        || touches_auto_launch;
    let touches_paths = partial.get("customDcsPath").is_some()
        && updated.custom_dcs_path != prev.custom_dcs_path;
    let touches_input = partial.as_object().is_none_or(|obj| {
        obj.keys().any(|k| {
            !matches!(
                k.as_str(),
                "effects"
                    | "headtracker"
                    | "autoHideExternalInfoBar"
                    | "showExactMetrics"
                    | "checkUpdatesOnLaunch"
                    | "autoCloseWithDcs"
                    | "autoLaunchWithDcs"
                    | "txPort"
                    | "rxPort"
            )
        })
    });

    if !updated.auto_close_with_dcs {
        state.auto_close_gen.fetch_add(1, Ordering::SeqCst);
    }
    if touches_auto_launch {
        let ws = state
            .watcher_service
            .lock()
            .unwrap()
            .sync(updated.auto_launch_with_dcs);
        *state.cached_watcher_status.lock().unwrap() = ws;
    }
    if touches_ports {
        if let Some(udp) = state.udp_bridge.lock().unwrap().as_ref() {
            udp.update_ports(updated.tx_port, updated.rx_port);
        }
    }
    if partial.get("effects").is_some() || partial.get("autoHideExternalInfoBar").is_some() {
        state.send_lua_settings(&updated);
    }
    if partial.get("headtracker").is_some() {
        if let Some(ht) = state.headtracker.lock().unwrap().as_ref() {
            ht.update_settings(updated.headtracker);
        }
    }
    if touches_input {
        state.sync_input_config();
    }
    if touches_window {
        state.apply_window_layout(&app, &updated, was_showing_compact);
        state.refresh_tray_checked(&app);
    }
    if touches_paths || touches_auto_launch {
        if touches_paths {
            state.invalidate_dcs_caches(true, true);
        }
        state.broadcast_state(&app);
    } else {
        state.emit_settings_updated(&app, &updated);
    }
}

#[tauri::command]
pub fn dcs_detect_installations(state: State<'_, Arc<RuntimeState>>) -> Vec<DcsInstallation> {
    let custom_path = state.store.lock().unwrap().get_settings().custom_dcs_path.clone();
    detect_installations(None, &custom_path)
}

#[tauri::command]
pub fn dcs_install(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<InstallResult, String> {
    let backup_path = install_dcs_script(Path::new(&dcs_path))?;
    state.invalidate_dcs_caches(true, false);
    state.broadcast_state(&app);
    Ok(InstallResult { backup_path })
}

#[tauri::command]
pub fn dcs_uninstall(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) {
    uninstall_dcs_script(Path::new(&dcs_path));
    state.invalidate_dcs_caches(true, false);
    state.broadcast_state(&app);
}

#[tauri::command]
pub fn dcs_unbind_camera_keys(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<UnbindResult, String> {
    let modified_count = unbind_camera_keys(Path::new(&dcs_path))?;
    state.invalidate_dcs_caches(true, true);
    state.broadcast_state(&app);
    Ok(UnbindResult { modified_count })
}

#[tauri::command]
pub fn dcs_restore_camera_keys(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<RestoreKeysResult, String> {
    let restored_count = restore_camera_keys(Path::new(&dcs_path))?;
    state.invalidate_dcs_caches(true, true);
    state.broadcast_state(&app);
    Ok(RestoreKeysResult { restored_count })
}

#[tauri::command]
pub fn dcs_expand_cockpit_range(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<ExpandRangeResult, String> {
    let expanded = expand_cockpit_range(Path::new(&dcs_path))?;
    let active_id = state.active_aircraft_id.lock().unwrap().clone();
    state.send_aircraft_view_limits(&active_id);
    state.invalidate_dcs_caches(true, false);
    state.broadcast_state(&app);
    Ok(ExpandRangeResult { expanded })
}

#[tauri::command]
pub fn dcs_restore_cockpit_range(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<RestoreRangeResult, String> {
    let restored = restore_cockpit_range(Path::new(&dcs_path))?;
    let active_id = state.active_aircraft_id.lock().unwrap().clone();
    state.send_aircraft_view_limits(&active_id);
    state.invalidate_dcs_caches(true, false);
    state.broadcast_state(&app);
    Ok(RestoreRangeResult { restored })
}

#[tauri::command]
pub fn dcs_hide_bookmarks_bar(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<HideBookmarksBarResult, String> {
    let hidden = hide_bookmarks_bar(Path::new(&dcs_path))?;
    state.invalidate_dcs_caches(true, false);
    state.broadcast_state(&app);
    Ok(HideBookmarksBarResult { hidden })
}

#[tauri::command]
pub fn dcs_restore_bookmarks_bar(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    dcs_path: String,
) -> Result<RestoreBookmarksBarResult, String> {
    let restored = restore_bookmarks_bar(Path::new(&dcs_path))?;
    state.invalidate_dcs_caches(true, false);
    state.broadcast_state(&app);
    Ok(RestoreBookmarksBarResult { restored })
}

#[tauri::command]
pub async fn dcs_browse_path(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Select DCS Saved Games Folder")
        .blocking_pick_folder();
    let Some(FilePath::Path(path)) = picked else {
        return Ok(None);
    };
    let chosen = path.to_string_lossy().to_string();
    state
        .store
        .lock()
        .unwrap()
        .update_settings_partial(&json!({ "customDcsPath": chosen }));
    state.invalidate_dcs_caches(true, true);
    state.broadcast_state(&app);
    Ok(Some(chosen))
}

#[tauri::command]
pub fn window_toggle_overlay(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    force: Option<bool>,
) -> bool {
    state.toggle_overlay_window(&app, force, false)
}

#[tauri::command]
pub fn window_control(
    app: AppHandle,
    state: State<'_, Arc<RuntimeState>>,
    action: String,
) {
    let Some(win) = RuntimeState::main_window(&app) else {
        return;
    };
    let cur = state.store.lock().unwrap().get_settings().clone();
    match action.as_str() {
        "minimize" => {
            if cur.onboarding_completed
                && cur.startup_mode == dcs_cam_core::types::StartupMode::Tray
                && cur.compact_mode
            {
                state.fade_main_window(&app, false, false);
            } else {
                let _ = win.minimize();
            }
        }
        "maximize" => {
            if win.is_maximized().unwrap_or(false) {
                let _ = win.unmaximize();
            } else {
                let _ = win.maximize();
            }
        }
        "close" => {
            let _ = win.close();
        }
        _ => {}
    }
}

#[tauri::command]
pub fn headtracker_recenter(state: State<'_, Arc<RuntimeState>>) {
    if let Some(ht) = state.headtracker.lock().unwrap().as_ref() {
        ht.recenter();
    }
}

#[tauri::command]
pub fn headtracker_status(state: State<'_, Arc<RuntimeState>>) -> HeadtrackerStatus {
    if let Some(ht) = state.headtracker.lock().unwrap().as_ref() {
        ht.get_status()
    } else {
        let cfg = state.store.lock().unwrap().get_settings().headtracker;
        HeadtrackerStatus {
            enabled: cfg.enabled,
            receiving: false,
            port: cfg.port,
            error: None,
        }
    }
}

#[tauri::command]
pub fn updater_check(app: AppHandle, state: State<'_, Arc<RuntimeState>>) -> AppUpdateStatus {
    let obs = Arc::new(TauriBridgeObserver {
        app,
        state: Arc::clone(&state),
    });
    state.updater_service.check_for_updates(true, obs)
}

#[tauri::command]
pub fn updater_download(app: AppHandle, state: State<'_, Arc<RuntimeState>>) {
    let obs = Arc::new(TauriBridgeObserver {
        app,
        state: Arc::clone(&state),
    });
    state.updater_service.download_update(obs);
}

#[tauri::command]
pub fn updater_install(app: AppHandle, state: State<'_, Arc<RuntimeState>>) {
    state.watcher_service.lock().unwrap().stop_for_update();
    if let Some(im) = state.input_manager.lock().unwrap().take() {
        im.stop();
    }
    if let Some(mut u) = state.udp_bridge.lock().unwrap().take() {
        u.stop();
    }
    if state.updater_service.quit_and_install() {
        app.exit(0);
    }
}

#[tauri::command]
pub fn updater_open_release_page(state: State<'_, Arc<RuntimeState>>) {
    state.updater_service.open_release_page();
}

#[tauri::command]
pub fn app_log_error(scope: String, message: String) {
    crate::logger::error(&scope, &message);
}

#[tauri::command]
pub fn app_open_log_folder() -> Result<(), String> {
    let dir = crate::logger::log_dir()
        .unwrap_or_else(|| crate::state::resolve_data_dir().join("logs"));
    let _ = fs::create_dir_all(&dir);
    std::process::Command::new("explorer.exe")
        .arg(&dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
