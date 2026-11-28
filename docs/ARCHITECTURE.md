# Architecture

## Application layers
- **Vue UI:** `src/App.vue` contains the current device/profile management, settings, backup/restore, and panel-view state and actions.
- **Styles:** `src/style.css` provides the responsive UI, themes, and motion styles. Animation behavior is governed by the Interface animations setting and reduced-motion preference.
- **Tauri shell:** `src-tauri` hosts the frontend in Android WebView and bridges Android system bars/theme and network-aware cache mode.
- **Android build:** `.github/workflows/android-apk.yml` generates the Android project, configures adaptive launcher layers, builds, verifies, signs, and uploads APKs.
- **Launcher resources:** `android-templates/res` contains repository-maintained Android icon layers copied into the generated Android project by CI.

## Profiles and persistence
Dashboard profiles are grouped by their controller URL. Profile and settings state is persisted in WebView local storage. Export/import serializes profile data and settings into a backup file.

## Security limitations
- Controller secrets are currently stored in local storage and included in backup files; backups should be treated as sensitive.
- Native secure storage and a hardened model for remote dashboard content are future work.
- Dashboard URLs may be remote content loaded by WebView; the app currently needs broad compatibility with common dashboard URLs.

## Android compatibility
API 24 is configured as the minimum SDK. Compatibility should be tested on devices and WebView versions spanning the intended support range.

## CI build outline
1. Install frontend, Android, and Rust toolchains.
2. Initialize the generated Tauri Android project and configure system UI behavior.
3. Generate density assets and overlay the repository adaptive launcher resources.
4. Build release APKs, verify launcher resource metadata, sign, and publish build artifacts.
