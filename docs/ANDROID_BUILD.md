# Android CI build

The Android project is generated from the Tauri configuration during each CI run; generated Gradle files are not committed.

- **Workflow:** `.github/workflows/android-apk.yml`
- **Triggers:** pull requests targeting `main` that change app/build inputs, matching pushes to `main`, and manual workflow dispatch.
- **Minimum SDK:** 24 (Android 7.0). Do not raise this without an explicit compatibility decision.
- **Toolchain:** Node.js 22, Temurin JDK 17, stable Rust, and pinned Android SDK platform/build-tools/NDK packages.
- **Validation:** Python utility tests, Vitest regression tests, Vue/TypeScript type-check and frontend build, generated Android project checks, and native template patch assertions.
- **APK outputs:** arm64-v8a, armeabi-v7a, x86, and x86_64 split APKs. CI verifies the expected APK set and launcher icon resources before signing.
- **Artifacts:** signed APKs are uploaded to the workflow run and retained for 14 days.

The Android SDK updater checks stable SDK packages weekly; the Cargo lockfile updater refreshes compatible Rust dependencies weekly. Both dispatch the full Android CI for changed update branches and never merge dependency updates automatically. The branch cleanup workflow removes branches only after a successful Android CI run for the exact closed-PR commit; it preserves open-PR, fork, protected, and default branches. For automatic PR creation, enable **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**. If the repository setting is disabled, the workflow reports a warning and publishes a compare link in its run summary so the update can be opened manually; the CI check still runs.

## Signing

Configure these repository Actions secrets to sign builds with a persistent release key:

- `ANDROID_SIGNING_KEY_BASE64`: Base64-encoded keystore file.
- `ANDROID_SIGNING_KEY_PASSWORD`: keystore/key password.
- `ANDROID_SIGNING_KEY_ALIAS`: optional alias; CI can detect the private-key alias if omitted.

If the keystore and password are not both configured, CI creates a temporary signing key. Such APKs are suitable for build verification but are not signed with the persistent release identity and cannot be installed as an in-place update over a release signed with another key.

## Local build

Install the Node.js, Rust, Java, and Android SDK toolchains, then run:

```sh
npm ci
npm test
npm run build
npx tauri android build --apk --split-per-abi
```

Android 7 compatibility still requires testing on a physical API 24 device and its available System WebView version; successful CI compilation alone cannot verify runtime behavior on every device.
