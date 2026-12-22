# GamesHub

Native Windows 11 Electron gaming launcher, hardware cockpit, in-game overlay, and mobile companion app.

## Features
- **Unified Game Library**: Auto-detects installed games across Steam, Xbox, Epic, GOG, EA, Ubisoft, Battle.net, Amazon, and custom `.exe` entries, with collection tags, custom covers, local screenshots, save backups, and automatic Gamer Diary.
- **Multi-Store Hub & Wishlist**: Offers, catalog browser, price history charts (`1D / 1W / 1M / YTD / ALL`), reviews, in-app image gallery, code redemption launcher, and wishlist price drop tracking.
- **Cloud Gaming & Streaming**: One-click cards for NVIDIA GeForce NOW, Steam Link & Remote Play, Xbox Cloud Gaming, and official Sony PlayStation Remote Play.
- **Social & Music Hub**: Unified Steam + Xbox friends list, Discord/Xbox quick status, WinRT Now Playing with album art, PC audio output picker, and Spotify Connect OAuth 2.0 (PKCE) remote device/volume control.
- **Hardware Cockpit & In-Game Overlay**: Dynamic GPU/CPU telemetry (AMD ADLX v3 + optional elevated LibreHardwareMonitor bridge for CPU temp & PWM case fans), per-game auto-apply/restore profiles, DDC/CI monitor brightness, optional OpenRGB/CasaHub light sync, and click-through performance HUD (`Alt+G` / Xbox Guide button).
- **Smart Notifier**: Epic Games freebies, wishlist price drops, and AMD driver updates via native Windows notifications and optional user-configured Telegram Bot.
- **Global Search (`Ctrl+K`)**: Instant search across Library, Store, Wishlist, and Cloud services.
- **2D Spatial Controller Navigation**: Full Xbox / Steam / Keyboard & Mouse navigation across every tab and overlay.
- **First-Run Setup Wizard**: Auto-detects hardware and installed games on fresh PCs.
- **Mobile Companion (Android / iOS)**: Touch-friendly remote cockpit, library launcher, store, wishlist, social/media controls, and Capacitor native wrapper (`mobile/`).

## Installation (Windows)
1. Download `GamesHub Setup 0.5.0.exe` from the [Releases](../../releases) page.
2. Run the installer (if Windows SmartScreen shows an unsigned-app warning, click **More info → Run anyway**).
3. Complete the optional 3-step Setup Wizard on first launch.

## Development
```bash
npm install
npm run build:css
npm start
```

### Build Windows Installer
```bash
npm run build:win
```

### Mobile Companion (Capacitor)
See `mobile/` for the Android & iOS native wrapper configuration. Pushing a tag or triggering the GitHub Actions workflow builds both the Windows `.exe` installer and Android `.apk` automatically.

## Privacy & Security
- Zero hardcoded API keys, tokens, or personal credentials.
- All user data, API keys, and OAuth tokens are stored locally in `%APPDATA%\GamesHub\` (excluded from Git).
- `bridge/bin/` compiles locally via Windows built-in C# compiler (`csc.exe`) or is bundled in release installers.

## License
MIT
