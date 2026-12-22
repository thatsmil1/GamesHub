# GamesHub Mobile Companion (Android / iOS)

Native Capacitor wrapper reusing the exact same GamesHub Mobile UI (`src/renderer/mobile.html` + `mobile.js`).

## Android APK (zero Android Studio required!)
Push a tag `v*` (or run **Actions → Build Mobile Companion APK → Run workflow**) on GitHub to automatically build and download **`GamesHub-Companion-Android.apk`**.

## Local Build (optional)
```bash
cd mobile
npm install
npm run sync:www
npx cap add android   # or: npx cap add ios (macOS only)
npx cap sync
npx cap open android  # opens Android Studio
```

## Connecting to your PC
On first launch, enter your GamesHub server URL:
- **Remote (Tailscale HTTPS):** `https://<your-pc-magicdns>:8443`
- **Local Wi-Fi:** `http://<pc-lan-ip>:8430`

Offline cache preserves Library, Store snapshot, and Wishlist even while the PC is in Standby S3.
