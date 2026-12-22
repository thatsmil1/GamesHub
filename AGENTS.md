# GamesHub — Project Map & Low-Token Recipes

Native Windows 11 Electron gaming launcher, RX 9070 XT cockpit, and in-game overlay.
Rig: `RX 9070 XT` (Adrenalin/ADLX v3), `Ryzen 9800X3D`, `4K 160Hz`. Live preview: `http://127.0.0.1:8430/`.

## Directory Map
- `src/main/main.js` — Window/fullscreen/taskbar COM, tray, overlay toggle, IPC, preview server
- `src/main/preload.js` — Electron `contextBridge` API (`window.gameshub`, includes `cmd(name, ...args)`)
- `src/main/cmd-handlers.js` — **Single place for new backend commands** (auto-wired to IPC + preview RPC)
- `src/main/amd-gpu.js` — Single `AmdGpuController` instance (ADLX v3 + ADL2 telemetry, fan curves, 3D settings)
- `src/main/telemetry.js` — Merges ADLX + C# LHM bridge + disk/NVMe + RAM specs
- `src/main/driver-updater.js` / `game-profiles.js` — Adrenalin update check, per-game auto-apply/restore
- `src/main/peripherals.js` / `audio-client.js` / `social.js` — Audio, DDC/CI, RGB, mouse, Discord/Steam/Xbox
- `src/main/xinput-guide.js` — 60Hz XInput Guide & controller navigation
- `src/main/preview-server.js` — Localhost `127.0.0.1:8430` SSE/RPC mirror
- `src/renderer/index.html` / `overlay.html` — Shells (main + overlay)
- `src/renderer/shared/spatial-nav.js` — Default 2D row-by-row D-Pad navigator (`window.GH_SPATIAL_NAV`)
- `src/renderer/shared/platforms.js` — Platform SVG logos & brand colors
- `src/renderer/app.js` / `overlay.js` — Main UI (with `window.GH_TABS` hook) & Overlay UI
- `src/renderer/preview-shim.js` — Browser preview RPC shim (auto-forwards unknown methods via `Proxy`)
- `src/renderer/input.css` → `tailwind.css` — Theme & `@layer components` styles
- `bridge/` — C# 5 helpers (`GamesHubSensorBridge.cs`, `GamesHubAudioHelper.cs`)
- `scripts/check.ps1` — Fast syntax & optional CSS check

## Low-Token Recipes
1. **Add a new backend command**: add 1 entry to `commands` in `src/main/cmd-handlers.js`, then call `window.gameshub.cmd('<name>', ...args)`. No edits needed in `main.js`, `preload.js`, or `preview-shim.js`.
2. **Add a new UI tab**: create `src/renderer/tabs/<tab>.js` registering `window.GH_TABS.<tab> = { render(ctx), onAction(act, el, ctx), onEnter?(ctx) }`, add `<script src="./tabs/<tab>.js"></script>` in `index.html` before `app.js`. Automatically inherits `GH_SPATIAL_NAV` 2D D-Pad navigation.
3. **Verify**: run `.\scripts\check.ps1` (add `-Css` only if `input.css` or `*.html` changed).

## Critical Invariants
- Keep only ONE `AmdGpuController` instance (inside `telemetry.js`).
- Put custom CSS rules setting `position:` / `display:` inside `@layer components`.
- Mark mouse-only micro-buttons with `data-nav-ignore="1"`.
- Always leave GamesHub running silently in System Tray (`electron.exe . --tray`) after restarts.
- For reusable Windows 11 Electron / COM / C# 5 patterns, load global skill `windows-electron-apps`.
