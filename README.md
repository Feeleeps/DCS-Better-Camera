# DCS Better Camera

A **ChasePlane-style camera management system for DCS World** on Windows.  
Create, organize, transition between, and share per-aircraft internal 6DOF cockpit views and external airframe/orbit/free cameras — complete with realistic, tunable pilot head effects, in-sim `Alt+O` Compact UI overlay, HOTAS/mouse/keyboard bindings, and automatic DCS conflict detection.

---

## Features

### Camera Presets & Transitions
- **Per-Aircraft Profiles** — Automatically switches to the active aircraft detected from DCS telemetry (`FA-18C_hornet`, `C-130J-30`, `F-16C_50`, etc.).
- **Internal Cockpit Views (`F1`)** — Full 6DOF movement (`X`, `Y`, `Z`, `Yaw`, `Pitch`, `Roll`, `FOV`) with smooth easing (`Linear`, `Ease In/Out`, `Smooth Damp`) and customizable transition durations.
- **Internal View Types (`Pilot` vs. `Hard Mounted`)** — Choose per preset:
  - **Pilot (Effects):** Receives dynamic look-ahead, G-inertia, touchdown thump, ground roll, and buffet effects.
  - **Hard Mounted:** Locks completely steady with zero shake or drift for clicking cockpit switches, MCDUs, overheads, and panels.
- **External Views (`F11` Free Engine)** — Four attachment modes:
  - **Rigid:** Locked to airframe pitch, bank, and heading (wing mounts, tail/belly cams).
  - **Horizon:** Follows aircraft heading while staying level with the horizon.
  - **Orbit:** Circles and auto-tracks the aircraft.
  - **Free:** Independent world-space drone camera.
  - Includes smooth optical-curve wheel zoom, saved external FOV restoration, and optional auto-hide for the DCS external info bar.
- **Native DCS Views (`Fly-By`, `Nearest AC`, `Weapon`, `Ground`, `Ship`, `Theater Map`)** — Switch directly to native `F3` / `F5–F10` DCS views from the UI or keyboard, automatically pausing Better Camera override until you reactivate a preset.
- **Live Drag-and-Drop Reordering & Inline Rename** — Drag cards to reorder cycle order live; double-click any preset name to rename.

### Realistic Cockpit Camera Effects *(Pilot Views)*
All effects are subtle by default, tunable from **0% to 200%** in **Settings → Pilot Camera Effects**, and never alter your saved base preset coordinates:
- **Turn Look-Ahead** — Anticipates bank angle, yaw rate, and pitch rate with a gentle horizon lean.
- **G-Force Head Inertia** — Seat compression/float and thrust/lateral head lag.
- **Touchdown Shake** — Damped gear-impact impulse scaled by sink rate and landing G-spike.
- **Ground Roll & Taxi Rumble** — Speed-scaled runway vibration that fades out at liftoff.
- **Stall, High-G & Transonic Buffet** — Triggered by high AoA, high G-load, Mach `~0.99` shockwave band, and DCS shake amplitude.
- **Engine & Afterburner Hum** — Subtle RPM and afterburner mechanical resonance.
- **Speedbrake, Flaps & Gear Rumble** — Airflow buffet when drag devices extend at speed.
- **Catapult & Arresting Wire Snap** — Headrest and harness impulse on carrier launches and recoveries.
- **Gun Recoil & Ordnance Release** — Brief cannon firing rattle and damped store-drop thump.

### Controls, In-Sim Overlay & Sharing
- **In-Sim Fade Overlay (`Alt+O`)** — Smoothly fades the **Compact UI** in and out over DCS World (in Borderless/Windowed mode) without stealing focus, and auto-drops/hides when you switch to non-DCS apps unless manually pinned.
- **Compact & Full UI + System Tray** — Starts in the Windows system tray after first-time setup (configurable to launch Full or Compact UI in the taskbar instead).
- **Keyboard, Mouse & HOTAS Support** — Bind keyboard combos, mouse buttons (`Right Mouse` look-hold, wheel zoom), and DirectInput/WinMM joystick buttons & POV hats; optionally suppress bound keys from reaching DCS.
- **DCS Clash Detection & Key Unbinder** — Parses DCS bindings and flags any keybind clashes for the current aircraft, with 1-click camera key unbinding (with full backup & restore).
- **Snap Views Importer** — Imports existing `SnapViews.lua` presets (offset accurately relative to slot `[13]` Default View) and auto-tags console/panel views as **Hard Mounted**.
- **Expand Cockpit 6DOF Range (`View.lua`)** — Optional 1-click patch expanding `TrackIR_gain_*` limits for walking around multi-crew cockpits (backed up for clean uninstall/restore).
- **Share & Import Profiles** — Export/import compact **`DCSBC1:...`** clipboard share codes or **`.dcs-cam.json`** files with live previews, author/note tags, binding stripping by default, and **Merge** or **Replace** modes.

---

## How It Works

```
┌────────────────────────────────────────────────────────────────────┐
│  Rust + Tauri v2 Desktop App (Windows / WebView2)                  │
│                                                                    │
│  • Native Win32 Input Thread (dcs-cam-win32 / windows-sys)         │
│    WH_KEYBOARD_LL / WH_MOUSE_LL hooks + winmm joystick polling     │
│    SmartMouse switch/drag gate & suppressed DCS keybinds           │
│                                                                    │
│  • Core Engine & Stores (dcs-cam-core)                             │
│    Profiles/keybinds/settings in %APPDATA%\dcs-better-camera\      │
│    DCS discovery, Lua installer, key unbinder, clash & View limits │
│    UDP bridge on 127.0.0.1 (TX: 16901 -> DCS, RX: 16902 <- DCS)    │
│    Built-in `--watcher` idle mode (no PowerShell/VBS overhead)     │
│                                                                    │
│  • React + Tailwind + Zustand UI (src/renderer/ via WebView2)      │
│    First-Time Setup, Compact UI, Full Manager, Keybinds, Settings  │
└───────────────────────────────▲────────────────────────────────────┘
                                │ UDP JSON (localhost 16901 / 16902)
┌───────────────────────────────▼────────────────────────────────────┐
│  DCS World Lua Integration                                         │
│                                                                    │
│  1. Scripts/Hooks/DCSBetterCameraHook.lua                          │
│     Resolves runtime iCommandView* IDs & default DCS bindings ->   │
│     Scripts/DCSBetterCamera/commands.lua + camera_*_keys.json      │
│                                                                    │
│  2. Scripts/Export.lua -> Scripts/DCSBetterCamera/DCSBetterCamera  │
│     • Streams 20 Hz telemetry (aircraft, mode, pose, pause state)  │
│     • Steps 6DOF transitions, inertia, & cockpit effects per frame │
│     • Sends internal commands (2010–2053) or external Free Cam     │
│       world-space matrices (LoSetCameraPosition + external zoom)   │
└────────────────────────────────────────────────────────────────────┘
```

### Multi-PC Auto-Discovery
`dcs_discovery` ([src-tauri/crates/dcs-cam-core/src/dcs_discovery.rs](src-tauri/crates/dcs-cam-core/src/dcs_discovery.rs)) locates DCS automatically across different Windows setups using:
- Windows Registry Known Folder `{4C5C32FF-BB9D-43B0-B5B4-2D72E54EAAA4}` (supports relocated `Saved Games` folders) and all `Saved Games\DCS*` profiles.
- Eagle Dynamics Registry keys (`HKCU`/`HKLM`), Steam (`Steam App 223750` + `libraryfolders.vdf`), `Logs\dcs.log` launch paths, and common drives (`C:`–`H:`), plus manual **Browse...** fallback.

---

## Installation & Getting Started

### Requirements
- **Windows 10 / 11 (x64)** *(uses Win32 low-level hooks, `winmm` joystick polling, and Microsoft Edge WebView2 Runtime — preinstalled on Windows 11 and modern Windows 10)*
- **DCS World** — Set **Full Screen** to **unchecked** (Borderless / Windowed) in DCS Display Settings (`options.lua`: `["fullScreen"] = false`) so the `Alt+O` overlay can render on top of DCS.

### 1. Download & Install
1. Go to the **Releases** page and download the NSIS installer (**~1.7 MB**) or standalone `.exe` (**~4.7 MB**).
2. Run the installer and follow the prompts.
   *(Because the release is unsigned, Windows SmartScreen may show a prompt — click **More info → Run anyway**.)*
3. Launch **DCS Better Camera**.

### 2. Complete the First-Time Setup Wizard
On first launch, the **First-Time Setup** window opens automatically in the taskbar:
1. **DCS Folder:** Confirm your auto-detected `Saved Games\DCS` (or `.openbeta` / custom variant) folder, or click **Browse...**.
2. **Scripts & Range:**
   - Click **Install** to copy `DCSBetterCamera.lua` and `DCSBetterCameraHook.lua` and safely chain into `Scripts/Export.lua`.
   - *(Recommended)* Click **Expand** to widen `Config/View/View.lua` 6DOF limits for multi-crew cockpits.
   - *(Optional)* Click **Unbind Keys** to back up and clear conflicting default DCS camera binds.
3. **Camera Views:** Optionally import existing `SnapViews.lua` presets or paste a shared `DCSBC1:` code / `.dcs-cam.json` profile.
4. **Controls & Startup:** Review default shortcuts and choose **Start in System Tray (Default)** or **Open Full UI in Taskbar**.

> If DCS World was already open when installing scripts, expanding `View.lua`, or unbinding keys, restart DCS World once so DCS loads the updated hooks and input config.

---

## Default Controls

All bindings can be customized under **Keybinds** (keyboard, mouse buttons, or HOTAS controls):

| Action | Default Binding | Notes |
| --- | --- | --- |
| **Show / Hide In-Sim UI** | `Alt+O` | Smoothly fades Compact UI over DCS |
| **Mouse-Look Hold** | `Right Mouse` | Hold to rotate camera with mouse |
| **Wheel Zoom** | `Scroll Wheel` | Adjusts FOV (toggled in Settings) |
| **Move Forward / Back** | `Alt+W` / `Alt+S` | Translate along view forward axis |
| **Strafe Left / Right** | `Alt+A` / `Alt+D` | Translate laterally |
| **Move Up / Down** | `Alt+E` / `Alt+Q` | Translate vertically |
| **Pan / Tilt** | `Alt+Arrows` | Rotate yaw and pitch |
| **Roll Left / Right** | `Alt+Z` / `Alt+X` | Bank camera roll |
| **Zoom In / Out** | `Alt+=` / `Alt+-` | Step FOV in/out |
| **Fast / Precision Modifiers** | `Shift` / `Ctrl` | Hold to boost (`3.5x`) or slow (`0.25x`) speed |
| **Capture Current View** | `Alt+K` | Saves current DCS pose as a new preset |
| **Reset Camera** | `Alt+R` | Smoothly returns to active preset pose |
| **Toggle TrackIR Hand-off** | `Alt+T` | Pauses/resumes Better Camera override |
| **Next / Prev Internal View** | `Alt+]` / `Alt+[` | Cycles included internal presets in order |
| **Next / Prev External View** | `Alt+Shift+]` / `Alt+Shift+[` | Cycles included external presets in order |

---

## Sharing & Importing Camera Profiles

Click **Share / Import** on the **Cameras** page:
- **Share / Export:**
  - Copy a compact **`DCSBC1:...`** share code to your clipboard (ideal for Discord/forums) or save a **`.dcs-cam.json`** file.
  - Personal keybinds and HOTAS device bindings are **stripped by default** so recipients keep their own controls.
  - Optionally include your callsign (**Author**) and a **Note**.
- **Import Views:**
  - Open a `.dcs-cam.json` file or paste a `DCSBC1:...` code / JSON from your clipboard.
  - Preview all included views before applying, choose the target aircraft (matched aircraft or current aircraft), and pick **Merge views** (keeps your existing views & bindings, updates matching names, adds new ones) or **Replace profile**.

---

## Building from Source (Developers)

Requires **Node.js 18+** and the **Rust MSVC toolchain** (`rustup` + Visual Studio C++ Build Tools):

```bash
git clone <your-repo-url>
cd "DCS Better Camera"
npm install
npm run tauri:dev
```

| Command | Purpose |
| --- | --- |
| `npm run tauri:dev` | Start Vite renderer and Rust/Tauri v2 desktop app |
| `npm run tauri:build` | Build optimized Rust release `.exe` and NSIS installer (`src-tauri/target/release/`) |
| `cargo test --manifest-path src-tauri/Cargo.toml --workspace` | Run Rust core and Win32 unit tests |
| `npm test` | Run Vitest unit test suite |
| `npx tsc --noEmit` | Run strict TypeScript typechecking |
| `npm run dev` | *(Legacy Electron)* Start Vite renderer, `tsc -w`, and Electron (`backup/electron-v1.1.0`) |

---

## Backups, Data Storage & Uninstall

- **App Data (Profiles, Keybinds, Settings):** `%APPDATA%\dcs-better-camera\` (`profiles.json`, `keybinds.json`, `settings.json`)
- **DCS Backups Created Automatically:**
  - `Saved Games\<DCS>\Scripts\Export.lua.bak.<timestamp>`
  - `Saved Games\<DCS>\Scripts\DCSBetterCamera\input_backup\` (original DCS `Keyboard.diff.lua` / `Mouse.diff.lua` files + `manifest.json`)
  - `Saved Games\<DCS>\Config\View\View.lua.dcs-better-camera.bak`
- **Clean Uninstall:** Clicking the **Uninstall** (trash) button on the **Setup** page automatically restores backed-up DCS camera keybinds and `View.lua`, removes only the `-- BEGIN DCS BETTER CAMERA` block from `Export.lua` (preserving Tacview, SRS, Volanta, etc.), and deletes `Scripts/DCSBetterCamera/` and `Scripts/Hooks/DCSBetterCameraHook.lua`.

---

## Troubleshooting

- **`Alt+O` doesn't show over DCS:** Verify DCS **Full Screen** is unchecked (Borderless / Windowed).
- **Camera doesn't move or status stays `Sim Open` / `Offline`:** Ensure scripts are installed on the **Setup** page, restart DCS after initial install, and verify nothing else is blocking localhost UDP ports `16901` / `16902` (editable under **Setup → Advanced & Diagnostics**).
- **Double movement or fighting DCS keys:** Run **Unbind Keys** on the **Setup** page (or enable **Suppress bound keys from reaching DCS** in **Settings**) and check the DCS clash banner on **Cameras** / **Keybinds**.
- **Cockpit camera hits invisible walls:** Click **Expand** under **Setup → Cockpit 6DOF Movement Range (`View.lua`)** and restart DCS World.

---

## Project Structure

```text
├── assets/                       # App icons (.ico, .png, .svg, tray-icon.png)
├── lua/
│   ├── DCSBetterCamera.lua       # Export.lua camera math, UDP bridge & effects engine
│   └── DCSBetterCameraHook.lua   # Hooks helper exporting iCommandView IDs & default binds
├── src-tauri/
│   ├── crates/
│   │   ├── dcs-cam-core/         # Rust domain types, camera math, profile codec/store & DCS services
│   │   └── dcs-cam-win32/        # Native Win32 hooks, joystick polling, UDP, overlay, watcher & updater
│   ├── src/                      # Tauri v2 host, IPC commands, system tray & lifecycle
│   ├── Cargo.toml                # Size-optimized Rust workspace configuration
│   └── tauri.conf.json           # Tauri v2 app & NSIS bundle config
├── src/
│   ├── main/                     # Legacy Electron main process (kept alongside backup/electron-v1.1.0)
│   ├── renderer/                 # React UI + Tauri/Electron bridge (src/renderer/api/tauriBridge.ts)
│   └── shared/                   # Shared TS types, defaults, camera math & input matching
└── tests/                        # Vitest unit tests
```

---

## License

This project is licensed under the **Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)** license.

- **Attribution (BY):** You must give appropriate credit, provide a link to the license, and indicate if changes were made.
- **NonCommercial (NC):** You may not use this material for commercial purposes.
- **ShareAlike (SA):** If you remix, transform, or build upon the material, you must distribute your contributions under the same **CC BY-NC-SA 4.0** license.

Full license details: https://creativecommons.org/licenses/by-nc-sa/4.0/
