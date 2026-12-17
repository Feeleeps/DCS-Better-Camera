# Changelog

## v1.0.0

### Highlights
- **Native Rust + Tauri v2 Architecture (~93–98% Smaller):** Built on a native Rust backend (`dcs-cam-core` + `dcs-cam-win32`) and Windows WebView2 (~1.7 MB NSIS installer, ~4.7 MB standalone executable).
- **Per-Aircraft 6DOF Presets & Native DCS Views:** Full internal (`Pilot` vs. `Hard Mounted`) and external (`Rigid`, `Horizon`, `Orbit`, `Free` drone, plus `Static World Cam`) presets with smooth transitions and native `F3`–`F10` / Walkaround integration.
- **Realistic Pilot Head Effects:** Tunable turn look-ahead, G-inertia, touchdown thump, ground roll, stall/transonic buffet, engine vibration, aero drag rumble, carrier catapult/wire snap, and weapon recoil.
- **Right-Click Cockpit Switches & Rotaries:** Smart mouse-look gate passes quick clicks and sustained switch/rotary holds straight to DCS without shifting the camera, while drags engage smooth look.
- **In-Sim Fade Overlay (`Alt+O`) & Active Focus Highlight:** Smoothly fades the Compact UI over borderless DCS without stealing focus, and highlights the window with a sky-blue bounding box when clicked onto.
- **Built-In `--watcher` Idle Mode (Enabled by Default):** Automatically launches into the system tray whenever `DCS.exe` starts (and optionally auto-closes 5 seconds after DCS exits), configurable in First-Time Setup and Settings.
- **DCS Integration & Profile Sharing:** Auto-discovery across DCS installations, `SnapViews.lua` import, `View.lua` 6DOF range expansion, DCS key clash detection & non-destructive unbind/restore, compact `DCSBC1:` share codes, and built-in GitHub Releases auto-updater.
