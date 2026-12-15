# Mihomo MultiPanel

Android client for managing multiple Mihomo controllers and dashboard connections.

- Manage multiple Mihomo controllers and their dashboard profiles.
- MetaCubeXD, Zashboard, YACD are included; other dashboards can be added by URL.
- Create custom dashboard templates with configurable variables.

## Requirements

- Android 7.0 (API 24) or later.

## Build

Requires Node.js, Rust, Java, and the Android SDK.

```sh
npm ci
npm test
npm run build
npx tauri android build --apk --split-per-abi
```

See [Android build instructions](docs/ANDROID_BUILD.md).

## Security

Controller credentials and dashboard URLs are stored in WebView local storage. Connect only to trusted controllers and dashboards.
