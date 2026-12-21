use serde_json::json;
use std::sync::Arc;
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Wry};

use crate::state::RuntimeState;

const TRAY_ICON_PNG: &[u8] = include_bytes!("../../assets/tray-icon.png");

pub fn setup_tray(app: &AppHandle, state: Arc<RuntimeState>) -> tauri::Result<()> {
    let icon = Image::from_bytes(TRAY_ICON_PNG)?;

    let open_full = MenuItem::with_id(app, "open_full", "Open Full UI (Taskbar)", true, None::<&str>)?;
    let toggle_compact = MenuItem::with_id(
        app,
        "toggle_compact",
        "Show / Hide Compact UI",
        true,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let start_in_tray_checked = state.store.lock().unwrap().get_settings().startup_mode
        == dcs_cam_core::types::StartupMode::Tray;
    let start_in_tray = CheckMenuItem::with_id(
        app,
        "start_in_tray",
        "Start in System Tray",
        true,
        start_in_tray_checked,
        None::<&str>,
    )?;
    *state.tray_start_item.lock().unwrap() = Some(start_in_tray.clone());

    let trackir_checked = state.get_telemetry().headtracker_handoff;
    state
        .last_tray_trackir_checked
        .store(trackir_checked, std::sync::atomic::Ordering::Relaxed);
    let toggle_trackir = CheckMenuItem::with_id(
        app,
        "toggle_trackir",
        "TrackIR Hand-off (Pause)",
        true,
        trackir_checked,
        None::<&str>,
    )?;
    *state.tray_trackir_item.lock().unwrap() = Some(toggle_trackir.clone());
    let run_setup = MenuItem::with_id(
        app,
        "run_setup",
        "Run First-Time Setup...",
        true,
        None::<&str>,
    )?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let menu = Menu::<Wry>::with_items(
        app,
        &[
            &open_full,
            &toggle_compact,
            &sep1,
            &start_in_tray,
            &toggle_trackir,
            &run_setup,
            &sep2,
            &quit_item,
        ],
    )?;

    let st_menu = Arc::clone(&state);
    let st_click = Arc::clone(&state);

    TrayIconBuilder::with_id("main-tray")
        .icon(icon)
        .tooltip("DCS Better Camera")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app_handle, event| {
            crate::logger::info("tray", &format!("menu click: {}", event.id().as_ref()));
            match event.id().as_ref() {
            "open_full" => {
                st_menu.open_full_ui_in_taskbar(app_handle);
            }
            "toggle_compact" => {
                st_menu.toggle_overlay_window(app_handle, None, true);
            }
            "start_in_tray" => {
                let (was_compact, updated) = {
                    let mut st = st_menu.store.lock().unwrap();
                    let prev = st.get_settings().clone();
                    let prev_compact = prev.onboarding_completed && prev.compact_mode;
                    let next_mode = if prev.startup_mode == dcs_cam_core::types::StartupMode::Tray {
                        "full"
                    } else {
                        "tray"
                    };
                    let patch = if next_mode == "full" {
                        json!({ "startupMode": next_mode, "compactMode": false })
                    } else {
                        json!({ "startupMode": next_mode })
                    };
                    (prev_compact, st.update_settings_partial(&patch))
                };
                st_menu.apply_window_layout(app_handle, &updated, was_compact);
                st_menu.refresh_tray_checked(app_handle);
                st_menu.broadcast_state(app_handle);
            }
            "toggle_trackir" => {
                let cur = st_menu.get_telemetry().headtracker_handoff;
                let next = !cur;
                st_menu.send_udp(&json!({
                    "type": "set_headtracker_handoff",
                    "enabled": next,
                }));
                st_menu.set_tray_trackir_checked(app_handle, next);
            }
            "run_setup" => {
                let (was_compact, updated) = {
                    let mut st = st_menu.store.lock().unwrap();
                    let prev = st.get_settings().clone();
                    let prev_compact = prev.onboarding_completed && prev.compact_mode;
                    let updated = st.update_settings_partial(&json!({ "onboardingCompleted": false }));
                    (prev_compact, updated)
                };
                st_menu.apply_window_layout(app_handle, &updated, was_compact);
                st_menu.refresh_tray_checked(app_handle);
                st_menu.fade_main_window(app_handle, true, true);
                st_menu.broadcast_state(app_handle);
            }
            "quit" => {
                app_handle.exit(0);
            }
            _ => {}
            }
        })
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = event
            {
                st_click.open_full_ui_in_taskbar(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}
