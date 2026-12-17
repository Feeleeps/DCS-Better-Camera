# DCS Better Camera

A **custom camera manager for DCS World** on Windows.  
Save your favourite cockpit and outside camera views for each aircraft, glide smoothly between them, add realistic pilot head movement, and bring up a quick control menu right over the sim with `Alt+O`.

---

## What It Does

### Camera Views & Smooth Transitions
- **Automatic Aircraft Detection** — Detects which aircraft you are flying in DCS and switches straight to your saved views for that plane or helicopter.
- **Cockpit Views (`F1`)** — Move freely around the cockpit, tilt, zoom, and save views for your HUD, seat, consoles, and switches, then glide smoothly between them.
- **Two Cockpit View Styles:**
  - **Pilot Views:** Include realistic head movement and aircraft shake.
  - **Mounted Views:** Stay completely still with zero shake or drift, making it easy to click cockpit switches and buttons.
- **Outside Views (`F11`)** — Four ways to place cameras outside your aircraft:
  - **Attached to Aircraft:** Stays locked to the plane's angle (great for wingtip, tail, or belly cameras).
  - **Level with Horizon:** Follows your heading while staying level.
  - **Orbit:** Circles around the aircraft while keeping it centred.
  - **Free Camera:** Flies independently anywhere in the world (also supports dropping a temporary static camera behind your plane).
- **Quick DCS Views** — Jump straight to Fly-By, Nearest Aircraft, Weapon, Ground, Ship, Theater Map, or Walkaround from the app.
- **Easy Organization** — Drag and drop views to reorder them, or double-click any view name to rename it.

### Realistic Head Movement *(Pilot Views)*
All effects are subtle by default, adjustable from **0% to 200%** in **Settings**, and never change your saved camera positions:
- **Turn Look-Ahead** — Gently leans into turns and pitches.
- **G-Force Movement** — Moves your head slightly under Gs and acceleration.
- **Landing Shake** — Feels the touchdown bump when the wheels hit the runway.
- **Runway Rumble** — Light ground vibration while taxiing and taking off.
- **High-G & Stall Buffet** — Shakes during hard turns, stalls, or high-speed flight.
- **Engine & Afterburner Hum** — Subtle vibration from engines and afterburners.
- **Airbrake, Flaps & Gear Rumble** — Vibration when extending flaps, gear, or airbrakes at speed.
- **Carrier Launch & Landing** — Extra jolt on catapult shots and arresting-wire traps.
- **Gun & Weapon Recoil** — Brief rattle when firing cannons or dropping stores.

### Controls, In-Sim Menu & Sharing
- **In-Sim Overlay (`Alt+O`)** — Smoothly fades a compact view switcher over DCS (in Borderless/Windowed mode) without taking controls away from your plane, highlights with a blue border when you click into it, and hides automatically when you switch windows.
- **Runs Quietly in the Tray** — After initial setup, starts automatically in your Windows system tray whenever DCS opens, and can also close automatically when DCS exits.
- **Keyboard, Mouse & HOTAS Support** — Bind keyboard shortcuts, mouse buttons (`Right Mouse` to look around — quick right-clicks still operate cockpit switches), scroll wheel zoom, and joystick/throttle buttons or POV hats.
- **Fixes Key Conflicts** — Highlights DCS keys that clash with your camera controls and can back up and unbind DCS's default camera keys in one click (and restore them anytime).
- **Import DCS Snap Views** — Pulls in your existing DCS Snap Views and automatically marks panel/console views as steady Mounted views.
- **Wider Cockpit Movement** — Optional one-click helper to let you move further around large cockpits (like transport aircraft and multi-crew helicopters), with automatic backup.
- **Share & Import Setups** — Copy a short `DCSBC1:...` share code or save a `.dcs-cam.json` file to share with friends, with your personal keybinds stripped out by default.

---

## Requirements & Setup

### Requirements
- **Windows 10 or 11**
- **DCS World** — Set **Full Screen** to **unchecked** (Borderless / Windowed) in DCS Display Settings so the `Alt+O` menu can appear on top of DCS.

### 1. Download & Install
1. Download **`DCS-Better-Camera-Setup-1.0.0.exe`** (or the standalone portable `.exe`) from the **Releases** page.
2. Run the installer and follow the prompts.
   *(Because the app isn't code-signed yet, Windows SmartScreen may ask — click **More info → Run anyway**.)*
3. Launch **DCS Better Camera**.

### 2. Follow the First-Time Setup Wizard
1. **DCS Folder:** Confirm your auto-detected `Saved Games\DCS` folder (or click **Browse**).
2. **Scripts & Cockpit Range:**
   - Click **Install** to add the DCS camera hook (safely preserves existing tools like Tacview or SRS).
   - *(Optional)* Click **Expand** if you want wider movement around large cockpits.
   - *(Optional)* Click **Unbind keys** to back up and clear DCS's default camera keys so they don't fight Better Camera.
3. **Starting Views:** Optionally import your existing DCS Snap Views or paste a shared camera code.
4. **Controls & Startup:** Review your shortcuts and choose whether to run in the system tray and auto-launch when DCS starts.

> If DCS World was already open when installing scripts, expanding cockpit range, or unbinding keys, restart DCS once for changes to take effect.

---

## Default Controls

All controls can be changed under **Keybinds**:

| Action | Default Binding | Notes |
| --- | --- | --- |
| **Show / Hide In-Sim Menu** | `Alt+O` | Fades the compact menu over DCS |
| **Look Around** | `Right Mouse` (hold) | Drag to look; quick clicks still flip cockpit switches |
| **Zoom** | `Scroll Wheel` | Zoom in and out |
| **Move Forward / Back** | `Alt+W` / `Alt+S` | Move forward or backward |
| **Move Left / Right** | `Alt+A` / `Alt+D` | Strafe left or right |
| **Move Up / Down** | `Alt+E` / `Alt+Q` | Move higher or lower |
| **Pan / Tilt** | `Alt+Arrows` | Look left, right, up, or down |
| **Roll Left / Right** | `Alt+Z` / `Alt+X` | Tilt the camera sideways |
| **Zoom In / Out** | `Alt+=` / `Alt+-` | Adjust zoom level |
| **Fast / Slow Modifiers** | `Shift` / `Ctrl` | Hold to move faster (`3.5x`) or slower (`0.25x`) |
| **Save Current View** | `Alt+K` | Saves your current camera view as a new preset |
| **Reset View** | `Alt+R` | Smoothly returns to the active preset |
| **Pause for TrackIR / VR** | `Alt+T` | Temporarily hands control back to TrackIR or head tracking |
| **Next / Prev Cockpit View** | `Alt+]` / `Alt+[` | Cycles through your cockpit views |
| **Next / Prev Outside View** | `Alt+Shift+]` / `Alt+Shift+[` | Cycles through your outside views |

---

## Sharing & Importing Views

Click **Share / Import** on the **Cameras** page:
- **Share:** Copy a short **`DCSBC1:...`** code to paste into Discord/forums, or export a **`.dcs-cam.json`** file. Your keybinds are removed by default so others keep their own controls.
- **Import:** Open a `.dcs-cam.json` file or paste a `DCSBC1:...` code, preview the views, and choose **Merge views** (adds new views and updates matching names) or **Replace profile**.

---

## Data, Backups & Uninstall

- **Your Saved Views & Settings:** Stored in `%APPDATA%\dcs-better-camera\` (`profiles.json`, `keybinds.json`, `settings.json`).
- **Automatic DCS Backups:** Any changes to `Export.lua`, `View.lua`, or DCS input files are backed up automatically before editing.
- **Clean Removal:** Clicking the **Uninstall** (trash) button on the **Setup** page restores your backed-up DCS keybinds and `View.lua`, cleanly removes Better Camera from `Export.lua` without touching other mods, and deletes its script files.

---

## Troubleshooting

- **`Alt+O` doesn't show over DCS:** Make sure **Full Screen** is unchecked in DCS Display Settings.
- **Camera doesn't move or status shows `Sim Open` / `Offline`:** Make sure scripts are installed on the **Setup** page, restart DCS after installing, and check that nothing is blocking local connections on ports `16901` / `16902`.
- **Camera fights with DCS keys:** Click **Unbind keys** on the **Setup** page (or enable **Suppress bound keys from reaching DCS** in **Settings**).
- **Camera stops before reaching parts of a large cockpit:** Click **Expand** on the **Setup** page and restart DCS.

---

## Building from Source (Developers)

Requires **Node.js 18+** and the **Rust MSVC toolchain** (`rustup` + Visual Studio C++ Build Tools):

```bash
git clone https://github.com/Feeleeps/DCS-Better-Camera.git
cd "DCS Better Camera"
npm install
npm run tauri:dev
```

| Command | Purpose |
| --- | --- |
| `npm run tauri:dev` | Run the React UI and Rust/Tauri desktop app in dev mode |
| `npm run tauri:build` | Build the optimized `.exe` and Windows installer (`src-tauri/target/release/`) |
| `cargo test --manifest-path src-tauri/Cargo.toml --workspace` | Run Rust unit tests |
| `npm test` | Run Vitest unit tests |
| `npx tsc --noEmit` | Run TypeScript typechecking |

<details>
<summary>Project Structure</summary>

```text
├── assets/                       # App & tray icons
├── lua/                          # DCS World Export.lua and Hooks Lua scripts
├── src-tauri/
│   ├── crates/dcs-cam-core/      # Core camera math, profiles & DCS file helpers
│   ├── crates/dcs-cam-win32/     # Windows hooks, joystick, UDP, overlay, watcher & updater
│   └── src/                      # Tauri desktop app host, commands & tray
├── src/
│   ├── main/                     # Legacy Electron backend (archived on backup/electron-v1.1.0)
│   ├── renderer/                 # React + Tailwind + Zustand UI
│   └── shared/                   # Shared types & defaults
└── tests/                        # Unit tests
```

</details>

---

## License

Licensed under **Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)** — https://creativecommons.org/licenses/by-nc-sa/4.0/
