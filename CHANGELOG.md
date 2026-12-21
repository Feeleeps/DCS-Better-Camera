# Changelog

## v1.0.6

### New Features
- **TrackIR / OpenTrack UDP Head Tracking:** Added native OpenTrack UDP receiver (`127.0.0.1:4242` by default) under **Settings → Head tracking (OpenTrack UDP)**. Layers head movement directly on top of **Pilot** cockpit views, automatically pauses on **Fixed panel** and **External** views, and includes **Re-center**, **Position scale**, **Rotation scale**, and axis **Invert** controls.
- **Per-Camera-Type Movement Speeds:** Split movement speed into three saved settings — **Internal / cockpit** (`0.1–6 m/s`), **External** (`0.5–20 m/s`), and **Static camera** (`1–50 m/s`). Your Increase / Decrease Move Speed keybinds now adjust and save the speed for whichever camera type you're currently in.
- **Temporary Static Camera Recall:** Switching away from the temporary **Static** camera now remembers its last world position and angle. Pressing **Static** again within `250 m` jumps back to that spot; pressing **Static** again while already in Static resets it behind your aircraft's tail.
- **Lightweight Rotating Crash & Event Log:** Added a self-rotating log (`%APPDATA%\dcs-better-camera\logs\app.log`, max `1 MB` total) capturing panics, UI errors, key lifecycle events, and a `2.5s` main-thread stall watchdog, plus an **Open log folder** button under **Setup → Advanced and diagnostics**.

### Fixes & Improvements
- **Fixed App Hang / Freeze on Focus & `Alt+O`:** Switched `RuntimeState::input_manager` to `Arc<InputManager>` so locks are released immediately instead of being held across calls, moved `WindowEvent::Focused` work and `broadcast_state()` off the main thread, cached the window handle for background checks, and skipped redundant `SetWindowPos` calls.
- **Fixed Static Camera Zoom-In on Open:** Aligned fresh temporary Static camera FOV with DCS's default `78°` (`EXT_FOV_DEFAULT`) instead of `65°` so it no longer zooms in by a few stops right after opening.
- **Clearer TrackIR Status Indicator:** Updated the title-bar and Compact View pill to show **Green (`TrackIR Active`)**, **Yellow (`TrackIR Paused`)**, or **Red (`TrackIR Off`)** with descriptive hover tooltips.
- **System Tray Checkmark Fixes:** Converted `Toggle TrackIR Hand-off` into a checkable **TrackIR Hand-off (Pause)** item and synced both tray checkmarks reliably on the main thread.
- **Fixed Settings Checkbox Layout:** Kept invert checkboxes right next to their labels in both the Mouse and Head tracking grids.
- **Documentation Updates:** Added OpenTrack / TrackIR setup instructions and a use-at-your-own-risk disclaimer across the README and User Manual.

## v1.0.5

### Fixes
- **Silky-Smooth External Cameras (Fixes #2):** Switched aircraft-attached external views (`Rigid`, `Horizon`, `Orbit`) in `DCSBetterCamera.lua` from `F11` (`iCommandViewFree`) to **`F4` (`iCommandViewRear = 359`)** so DCS carries the camera with the aircraft inside C++ on the exact same simulation frame (zero judder and exact 6DOF offsets). World-locked `Free` and **Temp Static Camera** views remain on `F11`, switching cleanly between `F4` and `F11` as needed. Removed the legacy `extTrack` velocity prediction/extrapolation code and temporary `ExtDiag` logging.
- **Reliable External Info Bar Auto-Hide:** Added a `+0.15s` settle delay and spaced the two `LCtrl+Y` (`iCommandInfoOnOff`) pulses `0.25s` apart so DCS reliably hides the bottom info bar on first external view.
- **Fixed `Alt+O` Close Freeze & Post-Reload Hook Drop:** Isolated `WH_KEYBOARD_LL` / `WH_MOUSE_LL` onto a dedicated pure `GetMessageW` message-pump thread (separate from joystick/HID and DCS process polling) so Windows does not drop hooks during heavy DCS mission reloads, moved `im.stop()` / `u.stop()` teardown to `RunEvent::Exit`, and dispatched Win32 overlay/focus/opacity mutations onto Tauri's main thread (`run_on_main_thread`).
- **Protected DCS Bookmarks Shortcuts:** Added `iCommandViewBookmarksMenu`, `iCommandViewBookmarksEditor`, and `iCommandViewPieMenu` to `skipNames` in `DCSBetterCameraHook.lua` so keybind conflict cleanup no longer unbinds them, and exported `iCommandViewRear` in `commands.lua`.
- **Skipped Right-Click Replay in External View:** Suppressed `SmartMouseSwitchGate` click/hold replay for Right Mouse while actively in external view.

### New Optional Feature
- **Hide Top F4 Camera Bar (Single-Player Only):** Added an opt-in **Hide F4 top bar (SP only)** / **Restore F4 top bar** toggle to both **First-Time Setup (Step 2)** and the **Setup** page. Backs up `MenuBarBookmarksDialog.lua` to `Saved Games/Scripts/DCSBetterCamera/backups/`, auto-detects when a DCS update resets it so you can re-apply in one click, and stays **off by default** (editing a core DCS UI script may trip multiplayer Integrity Check).

## v1.0.4

### Fixes
- **Model-Time External Camera Tracking:** Switched attached external camera tracking in `DCSBetterCamera.lua` to use DCS's simulation clock (`LoGetModelTime()`) instead of post-hook wall time, removed the 45 ms rubber-band spring filter and velocity smoothing delay, and added a 15-frame diagnostic burst (`ExtDiag`) to `dcs.log` on entering External view.
- **Formatted GitHub Release Notes:** Parsed Markdown headings, bold labels, inline code, and links in the update banner and **Settings → App updates** instead of displaying raw `#` / `**` / `` ` `` syntax.

## v1.0.3

### New Features & Fixes
- **Multiple Keybinds per Action & View:** Click the **`+`** button next to any camera control, system action, or view preset hotkey to bind multiple keys, mouse buttons, or HOTAS controls to the same action (e.g., keyboard + stick/throttle).
- **Smooth, Instant Sliders & Practical Speed Ranges:** Made both Settings and Camera pose sliders respond instantaneously while dragging, cached DCS installation and `.diff.lua` key-clash scans on the backend, and tightened upper slider limits (`Move speed` to `6 m/s`, `Look / roll speed` to `120°/s`, `Zoom speed` to `80°/s`, `Fast multiplier` to `5x`, `Mouse sensitivity` to `0.60`, `Pilot head effects` to `150%`).
- **Fixed Drag-and-Drop View Reordering:** Disabled Tauri's native file-drop interception (`dragDropEnabled: false`) in WebView2 and set move drop effects on preset lists so dragging camera cards to reorder views works again.
- **Clearer Walkaround Pause Button:** Clarified the native pause toggle (`Pause for DCS / Walkaround` → `Paused for DCS (Resume)`) so it is clear this hands camera control back to DCS rather than triggering walkaround on its own.

## v1.0.2

### Fixes & Improvements
- **Reliable Keyboard Keybind Pickup & Window Hotkeys:** Added WebView2 keyboard capture & hotkey fallback so binding keyboard keys and pressing hotkeys (`Alt+O`, presets, camera controls) while focused in Better Camera works reliably without dropping held modifiers.
- **Seamless In-Sim Overlay & Temp Static Camera Keybind:** Kept the in-sim `Alt+O` overlay marked as a tool window and returned focus directly to DCS on close so the Windows taskbar no longer pops up, allowed scrolling/clicking inside the unfocused Compact Menu without zooming or panning the DCS camera, expanded **View switching and window** by default, and surfaced **Temp Static Camera** in **Keybinds → View hotkeys**.
- **Search Keybinds & DCS Menu Typing:** Stopped intercepting bound Better Camera keys in DCS when not actively in a flight (Main Menu, Settings → Controls → Search, Mission Editor, or Singleplayer Pause/Controls), cleared DCS focus immediately when clicking into Better Camera, respected text inputs everywhere, and added a **Search keybinds** bar to the Keybinds tab.
- **Smooth External Camera Tracking:** Added velocity-feedforward tracking in `DCSBetterCamera.lua` for attached external views (`Rigid`, `Horizon`, `Orbit`) and debounced pause detection to eliminate forward aircraft judder.
- **Natural Pilot Cockpit Motion Effects:** Lowered shake/rumble frequencies out of frame-rate aliasing ranges, added 50 ms motion smoothing, and prevented ground rumble from triggering mid-air when AGL telemetry is unavailable.
- **Prominent Auto-Update Alerts:** Added a full-width top update banner (with progress bar and one-click **Update now** / **Restart to update**), brighter title-bar update badge, Settings tab indicator dot, and faster startup update checks.

## v1.0.1

### Fixes & Improvements
- **Fixed Setting Keybinds:** Preserved held modifier keys (`Alt`, `Ctrl`, `Shift`) while recording combos, added support for binding standalone modifier keys (`Shift`/`Ctrl`/`Alt`), prevented WebView2 from hijacking `Space`/`Enter`/`Right Mouse` during capture, and properly re-enabled key suppression when capture finishes.
- **Pause Scroll Zoom Keybind:** Added a **Pause Scroll Zoom (Hold)** binding under **Keybinds → Mouse, zoom and speed modifiers** so you can hold a key/button while scrolling cockpit knobs without zooming the camera.
- **Cleaner UI & One-Time Snap Views Import:** Clarified labels across Cameras, Compact View, Keybinds, Settings, and Setup, and shrunk **Import snap views** into a compact icon button after first use for each aircraft.

## v1.0.0

### Highlights
- **Tiny, Fast Native App (~1.7 MB Installer):** Rebuilt with a native Rust backend (~1.74 MiB installer and ~4.67 MiB standalone `.exe`).
- **Per-Aircraft Cockpit & Outside Views:** Save cockpit views (Pilot views with head movement, or steady Mounted views for clicking switches) and outside views (attached, horizon-level, orbit, free camera, and quick static tail view), plus built-in DCS views.
- **Realistic Pilot Head Movement:** Adjustable sliders for turn look-ahead, G-forces, landing shake, runway rumble, stall/speed buffet, engine hum, airbrake/flap rumble, carrier launches/landings, and weapon recoil.
- **Smart Right-Click Mouse Look:** Drag to look around the cockpit while quick right-clicks and holds still flip cockpit switches and turn knobs.
- **In-Sim Menu (`Alt+O`) with Active Highlight:** Smoothly fades over borderless DCS without stealing flight controls, and lights up with a blue border when you click into it.
- **Auto-Starts Quietly in System Tray:** Enabled by default during First-Time Setup so the app opens into your tray when DCS starts (and can auto-close when DCS exits).
- **DCS Setup & Profile Sharing:** One-click script install, Snap Views import, wider cockpit range option, key clash detection & backup/restore, `DCSBC1:` share codes, and built-in GitHub auto-updates.
