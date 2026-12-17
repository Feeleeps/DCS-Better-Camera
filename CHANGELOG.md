# Changelog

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
