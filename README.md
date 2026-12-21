# DCS Better Camera

A custom cockpit and external camera manager for **DCS World** on Windows. Save views per aircraft, glide smoothly between them, add realistic pilot head movement, and bring up a compact switcher over the sim with `Alt+O`.

- **[Overview & Downloads](https://feeleeps.github.io/DCS-Better-Camera/)**
- **[User Manual](https://feeleeps.github.io/DCS-Better-Camera/manual/)**
- **[Changelog](https://feeleeps.github.io/DCS-Better-Camera/changelog/)**
- **[GitHub Releases](https://github.com/Feeleeps/DCS-Better-Camera/releases/latest)**

---

## Requirements & Install

- **Windows 10 or 11**
- **DCS World** with **Full screen** unchecked (Borderless / Windowed) in Display Settings so the `Alt+O` overlay can appear over the sim.

Download the installer (`DCS-Better-Camera-Setup-1.0.6.exe`) or the standalone portable `.exe` from **[Releases](https://github.com/Feeleeps/DCS-Better-Camera/releases/latest)**, run it, and follow the 4-step first-time setup wizard.

> **Multiplayer note:** Step 2 of setup (and the **Setup** page) includes an optional **Hide top camera bar in F4 (single-player only)** button to suppress DCS's grey bookmarks toolbar in external views. It is **off by default** — leave it off if you fly multiplayer, as it edits DCS's core `MenuBarBookmarksDialog.lua` (may trip server Integrity Check) and resets after DCS updates (re-apply or restore anytime in **Setup**).

*(Because the app is not code-signed yet, Windows SmartScreen may prompt — click **More info → Run anyway**.)*

For setup steps, camera modes, TrackIR / OpenTrack head tracking, default keybinds, settings, pilot head effects, profile sharing, backups, and troubleshooting, see the **[User Manual](https://feeleeps.github.io/DCS-Better-Camera/manual/)**.

---

## Building from Source

Requires **Node.js 18+** and the **Rust MSVC toolchain** (`rustup` + Visual Studio C++ Build Tools):

```bash
git clone https://github.com/Feeleeps/DCS-Better-Camera.git
cd DCS-Better-Camera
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
│   ├── renderer/                 # React + Tailwind + Zustand UI
│   └── shared/                   # Shared types, defaults & input matching
└── tests/                        # Unit tests
```

</details>

---

## Disclaimer

DCS Better Camera is provided **"as is"**, without warranty of any kind. **Use of this software is strictly at your own risk.** The author is not responsible for any issues, crashes, broken DCS files, lost keybinds/settings, multiplayer Integrity Check failures, or other problems caused by using this software. Always back up important DCS configuration files before making optional patches.

---

## License

Licensed under **Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)** — https://creativecommons.org/licenses/by-nc-sa/4.0/
