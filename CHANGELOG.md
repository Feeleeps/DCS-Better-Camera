# Changelog

## v1.1.0

### Highlights
- **Automatic App Updates:** Built-in GitHub Releases updater (`Check for updates` in Settings + quiet TitleBar indicator) supporting differential updates for the installer and automatic DCS Lua sync on launch.
- **Right-Click Cockpit Switches & Rotaries:** Smart mouse-look gate passes quick right-clicks and sustained switch/rotary holds straight to DCS without moving the camera, while fast drags engage smooth camera look without flipping cockpit switches.
- **Redesigned Graphite UI & Renewed Logo:** Instrument-grade Graphite palette, sentence-case typography, unified icon weights, and a clean flat-vector app icon.
- **Real HOTAS / Controller Names:** Reads actual Windows USB/DirectInput `OEMName` device names (plus controller index badges) instead of `"Microsoft PC-joystick driver"`.
- **Zero-Electron Idle Watcher & Auto-Close:** Optional lightweight Windows watcher launches Better Camera into the tray only when `DCS.exe` starts and exits 5 seconds after DCS closes.
- **Temporary Tail Static World Cam:** Drops a session-only free camera directly behind and above the aircraft tail without cluttering your saved preset list.
- **Non-Destructive Keybind Restore:** Restoring DCS input backups surgically restores camera binds while preserving any non-camera DCS keybinds added since.
- **C-130J Walkaround & External Zoom:** Added C-130J seat 3–5 walkaround auto-pause, dedicated Walkaround button, finer optical external zoom curve, and keybind active-preset UI sync.
- **~97 MB Smaller Install:** Main-process `esbuild` bundling, `en-US` locale trimming, and `win32_x64`-only native binaries cut unpacked install size from ~331 MB to ~234 MB (`~72 MiB` installer).

## v1.0.0
- Initial release of DCS Better Camera with 6DOF internal/external presets, TrackIR hand-off, SnapViews import, DCS key unbinder, cockpit effects, Compact UI (`Alt+O`), and shareable camera profiles.
