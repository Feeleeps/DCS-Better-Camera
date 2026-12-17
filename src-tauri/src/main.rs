#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod state;
mod tray;

use dcs_cam_core::dcs_installer::sync_installed;
use dcs_cam_core::types::StartupMode;
use dcs_cam_win32::input_manager::InputManager;
use dcs_cam_win32::overlay_win32;
use dcs_cam_win32::udp_bridge::UdpBridge;
use dcs_cam_win32::watcher::run_idle_watcher_loop;
use serde_json::json;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use tauri::{Emitter, LogicalSize, Manager, WindowEvent};

use crate::state::{RuntimeState, TauriBridgeObserver};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--watcher") {
        run_idle_watcher_loop();
        return;
    }

    let launched_by_watcher = args.iter().any(|a| a == "--launched-by-watcher");
    let version = env!("CARGO_PKG_VERSION");
    let runtime_state = RuntimeState::new(launched_by_watcher, version);

    let st_single = Arc::clone(&runtime_state);
    let st_setup = Arc::clone(&runtime_state);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(move |app, argv, _cwd| {
            if argv.iter().any(|a| a == "--launched-by-watcher") {
                return;
            }
            st_single.open_full_ui_in_taskbar(app);
        }))
        .manage(runtime_state)
        .setup(move |app| {
            let app_handle = app.handle().clone();

            {
                let mut st = st_setup.store.lock().unwrap();
                let s = st.get_settings().clone();
                if s.onboarding_completed && s.startup_mode == StartupMode::Full && s.compact_mode {
                    st.update_settings_partial(&json!({ "compactMode": false }));
                }
            }

            let settings = st_setup.store.lock().unwrap().get_settings().clone();
            sync_installed(&settings.custom_dcs_path);

            let watcher_status = st_setup
                .watcher_service
                .lock()
                .unwrap()
                .sync(settings.auto_launch_with_dcs);
            *st_setup.cached_watcher_status.lock().unwrap() = watcher_status;

            let observer = Arc::new(TauriBridgeObserver {
                app: app_handle.clone(),
                state: Arc::clone(&st_setup),
            });

            let udp = UdpBridge::start(settings.tx_port, settings.rx_port, Arc::clone(&observer));
            *st_setup.udp_bridge.lock().unwrap() = Some(udp);

            let keybinds = st_setup.store.lock().unwrap().get_keybinds().clone();
            let im = InputManager::start(keybinds, settings.clone(), Arc::clone(&observer));
            *st_setup.input_manager.lock().unwrap() = Some(im);
            st_setup.sync_input_config();

            if settings.auto_check_updates {
                let st_upd = Arc::clone(&st_setup);
                let obs_upd = Arc::clone(&observer);
                thread::spawn(move || {
                    thread::sleep(Duration::from_millis(2500));
                    st_upd.updater_service.check_for_updates(false, obs_upd);
                });
            }

            tray::setup_tray(&app_handle, Arc::clone(&st_setup))?;

            if let Some(win) = app_handle.get_webview_window("main") {
                let is_compact = settings.onboarding_completed && settings.compact_mode;
                let start_hidden = settings.onboarding_completed
                    && (st_setup.launched_by_watcher || settings.startup_mode == StartupMode::Tray);
                st_setup
                    .main_target_visible
                    .store(!start_hidden, Ordering::Relaxed);

                st_setup.sync_taskbar_style(&win, &settings);
                let _ = win.set_always_on_top(settings.always_on_top);
                if is_compact {
                    let _ = win.set_min_size(Some(LogicalSize::new(340.0, 400.0)));
                    let _ = win.set_size(LogicalSize::new(420.0, 560.0));
                } else {
                    let _ = win.set_min_size(Some(LogicalSize::new(960.0, 640.0)));
                    let _ = win.set_size(LogicalSize::new(1240.0, 800.0));
                    if !settings.onboarding_completed {
                        let _ = win.center();
                    }
                }

                if let Some(hwnd) = RuntimeState::hwnd_of(&win) {
                    overlay_win32::ensure_layered(hwnd);
                    overlay_win32::set_opacity(hwnd, 0.0);
                }

                if !start_hidden {
                    let focus_on_start =
                        !settings.onboarding_completed || settings.startup_mode != StartupMode::Tray;
                    st_setup.fade_main_window(&app_handle, true, focus_on_start);
                }

                let st_ev = Arc::clone(&st_setup);
                let app_ev = app_handle.clone();
                win.on_window_event(move |event| match event {
                    WindowEvent::Focused(focused) => {
                        if let Some(im) = st_ev.input_manager.lock().unwrap().as_ref() {
                            im.set_app_focused(*focused);
                        }
                        let _ = app_ev.emit("event:windowFocus", *focused);
                        st_ev.sync_overlay_top_most(&app_ev);
                        if *focused {
                            st_ev.broadcast_state(&app_ev);
                        }
                    }
                    WindowEvent::CloseRequested { .. } => {
                        if let Some(mut im) = st_ev.input_manager.lock().unwrap().take() {
                            im.stop();
                        }
                        if let Some(mut u) = st_ev.udp_bridge.lock().unwrap().take() {
                            u.stop();
                        }
                    }
                    WindowEvent::Destroyed => {
                        if let Some(mut im) = st_ev.input_manager.lock().unwrap().take() {
                            im.stop();
                        }
                        if let Some(mut u) = st_ev.udp_bridge.lock().unwrap().take() {
                            u.stop();
                        }
                    }
                    _ => {}
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_get_bootstrap_state,
            commands::app_refresh_state,
            commands::app_set_active_aircraft,
            commands::camera_activate_preset,
            commands::profile_upsert_preset,
            commands::profile_delete_preset,
            commands::profile_duplicate_preset,
            commands::profile_reorder_presets,
            commands::profile_import_starter_presets,
            commands::profile_import_snap_views,
            commands::profile_export_dialog,
            commands::profile_export_code,
            commands::profile_pick_import_file,
            commands::profile_parse_import_text,
            commands::profile_read_clipboard_preview,
            commands::profile_import_apply,
            commands::input_set_typing,
            commands::camera_stream_live_pose,
            commands::camera_capture_current_view,
            commands::camera_drop_static_cam,
            commands::dcs_activate_native_view,
            commands::camera_reset_camera,
            commands::camera_set_headtracker_handoff,
            commands::keybinds_set,
            commands::keybinds_reset_defaults,
            commands::input_start_recording,
            commands::input_cancel_recording,
            commands::input_recording_web_key,
            commands::input_web_hotkey,
            commands::settings_update,
            commands::dcs_detect_installations,
            commands::dcs_install,
            commands::dcs_uninstall,
            commands::dcs_unbind_camera_keys,
            commands::dcs_restore_camera_keys,
            commands::dcs_expand_cockpit_range,
            commands::dcs_restore_cockpit_range,
            commands::dcs_browse_path,
            commands::window_toggle_overlay,
            commands::window_control,
            commands::updater_check,
            commands::updater_download,
            commands::updater_install,
            commands::updater_open_release_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DCS Better Camera");
}
