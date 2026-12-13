# Mihomo MultiPanel

Android companion app for managing multiple Mihomo controller connections and their dashboard profiles in one compact interface.

## Stack

- **Android:** Tauri 2
- **Frontend:** Vue 3, TypeScript, Vite
- **Minimum Android version:** Android 7.0 (API 24)
- **CI:** GitHub Actions builds and verifies release APKs for four Android ABIs

## Features

- Group multiple dashboard profiles under one Mihomo controller/device.
- Add, edit, rename, and remove devices and dashboard profiles.
- Built-in YACD, Zash, and MetaCubeXD presets, plus custom dashboard templates.
- Custom template variables can use their own values or map to controller host, port, or secret.
- Preview rendered dashboard URLs with sensitive values masked.
- Search devices and dashboards.
- Light, dark, and system themes; EN/RU interface; animation and toolbar settings.
- Backup and restore of profiles and app settings.
- Adaptive launcher icon resources, including monochrome layers.

## Development

Use the committed lockfiles for reproducible installs:

```sh
npm ci
npm run dev
```

Run the regression tests and frontend type-check/build:

```sh
npm test
npm run build
```

Build Android APKs locally after configuring the Android and Rust toolchains:

```sh
npx tauri android build --apk --split-per-abi
```

See [Android build documentation](docs/ANDROID_BUILD.md) and [architecture notes](docs/ARCHITECTURE.md).

## Security and backups

- Dashboard URLs and controller credentials are stored in WebView local storage. Native secure storage is not implemented yet.
- Backup secrets are Base64-encoded for format compatibility, not encrypted. Treat backup files as sensitive.
- HTTP dashboard support is intentionally enabled for local Mihomo installations. WebView mixed content is allowed for compatibility; only open dashboards and controllers you trust.
- The WebView currently has no restrictive Content Security Policy because dashboard pages are user-configurable remote content. This is a known security trade-off, not a security boundary.

## License

No license file is currently provided. Unless a license is added, the repository should be treated as having no granted open-source reuse license.
