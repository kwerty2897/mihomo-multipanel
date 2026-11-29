# Mihomo MultiPanel

Android companion app for managing multiple Mihomo controller connections and their dashboard profiles in one compact interface.

## Stack
- **Android:** Tauri 2
- **Frontend:** Vue 3, TypeScript, Vite
- **Minimum Android API:** 24 (build target; device compatibility should be validated)
- **CI:** GitHub Actions release APK build

## Features
- Group dashboard profiles by controller/device.
- Add, edit, rename, and remove devices and dashboard profiles.
- Quick dashboard presets (YACD, Zash, MetaCubeXD) and custom templates.
- Template URL preview using host, port, and secret values.
- Search and reorder dashboard profiles.
- Theme selection, animation control, dashboard history, and toolbar visibility settings.
- Backup and restore of profiles and app settings (secret fields Base64-encoded, not encrypted).
- Adaptive launcher icon resources, including monochrome and Monet-oriented layers.

## Development
Install dependencies and run the web UI:
```sh
npm install
npm run dev
```
Build and type-check:
```sh
npm run build
```
Build the Android app through Tauri:
```sh
npx tauri android build --apk
```

## Notes
- Dashboard URLs and controller credentials are currently stored in browser/WebView local storage and included in backup data. Backup Base64 encoding is not encryption; treat backups as sensitive. Secure native storage is not yet implemented.
- The Android CI workflow generates and verifies the APK launcher resources and signs APK artifacts.
