# Architecture

## Application layers

- **Vue UI:** `src/App.vue` currently owns device/profile management, settings, backup/restore, dashboard navigation, and overlay state. Pure validation, URL rendering, backup parsing, grouping, and formatting logic live under `src/utils` and have Vitest coverage.
- **Styles:** `src/style.css` provides the responsive UI, themes, and motion styles. Animation behavior follows the Interface animations setting and the reduced-motion preference.
- **Localization:** `src/locales/en.json` and `src/locales/ru.json` are the source dictionaries. `src/i18n.test.ts` checks key parity and non-empty translations.
- **Tauri shell:** `src-tauri` hosts the frontend in Android WebView. The Android bridge applies edge-to-edge system bars, forwards theme and Monet colors, propagates display insets to CSS safe-area variables, handles Android Back, and writes backup files on a background thread.
- **Native bridge:** Android WebMessageListener is restricted to the app's local origin and main frame. Request IDs correlate native responses with frontend operations.
- **Android build:** `.github/workflows/android-apk.yml` generates the Android project, applies native compatibility patches and adaptive launcher resources, builds four ABI APKs, verifies, signs, and uploads them.
- **Launcher resources:** `android-templates/res` contains repository-maintained Android icon layers copied into the generated Android project by CI.

## Profiles and persistence

Dashboard profiles are grouped by a persistent device-group ID when available, falling back to the normalized controller URL for older entries. Each device can contain multiple dashboard profiles. Profile and settings state is persisted in WebView local storage.

Backup files contain profiles and settings. Secret fields and the backup payload are Base64-encoded for format compatibility; this is not encryption. Import validates the envelope, profile URLs, IDs, template definitions, and supported settings before replacing current data.

## Security and compatibility boundaries

- Controller secrets and custom template values are stored in WebView local storage. Native secure storage is not implemented.
- Dashboard URLs are user-configurable and loaded as remote content in an iframe. The app currently has no restrictive Content Security Policy because dashboards may load arbitrary user-selected HTTP(S) content.
- Cleartext HTTP and WebView mixed content are enabled for compatibility with local Mihomo controllers and dashboards. Prefer HTTPS where the controller and dashboard support it.
- The native message bridge accepts messages only from the main frame at the app's local origin. This protects the bridge from ordinary cross-origin dashboard frames, but it does not make untrusted dashboard content safe.
- Backups contain credentials and must be stored and shared as sensitive files.

## Android compatibility

The generated Android build still reports AGP legacy variant API calls from the Kotlin Android plugin, along with a Gradle `Configuration.setVisible()` deprecation. The current Tauri Android template relies on compatibility settings including `android.newDsl=false` and `android.builtInKotlin=false`. These settings are retained rather than removed speculatively; the warnings remain visible in CI and should be revisited when the upstream Kotlin/Tauri Android build migrates to the supported APIs.

API 24 (Android 7.0) is the configured minimum SDK. CI builds against a current Android SDK; successful compilation does not guarantee identical WebView behavior on every Android 7 device. Runtime testing on physical devices and their installed System WebView versions remains necessary.

## CI and dependency maintenance

1. Install frontend, Android, and Rust toolchains from the configured CI versions.
2. Run Python utility tests, Vitest regression tests, and the Vue/TypeScript production build.
3. Generate the Tauri Android project and apply the checked native patches.
4. Generate launcher resources, build all four ABI APKs, verify package/icon metadata, sign, and upload artifacts.
5. Dependabot manages npm, Cargo, and GitHub Actions dependencies. Renovate tracks the Node/JDK/AndroidX versions embedded in CI. Weekly SDK and Cargo lockfile workflows prepare reviewable updates; dependency updates are not merged automatically. Closed PR branches are pruned only when their exact head commit has a successful full Android CI run, and branches used by open PRs, forks, protected branches, and the default branch are preserved.
