# Android demo

The Android package runs React Native views and an embedded Hermes bundle. It starts without Metro, Expo Go or a network connection. The default APK uses the local sample academy. Online meetings, external links, streamed recitation and connected accounts need network access.

## Prerequisites

The tested setup uses Windows, Node 26 with npm, Python 3.13 and JDK 21. Python 3.11 or later is required. The locked project uses Expo 54, React Native 0.81 and Gradle 8.14.3.

The Android SDK needs the following installed components.

* Android 36 platform, platform tools and build tools 36.0.0 and 35.0.0
* Android NDK 27.1.12297006 (r27b)
* CMake 3.22.1

The script looks first in `.work/android-build/sdk` for the prepared local toolchain. A conventional SDK can be specified with `--sdk`, `ANDROID_HOME` or `ANDROID_SDK_ROOT`. Build logs are under `.work/android-build/logs`. The script changes environment variables only for its child processes. The first build uses npm and Gradle downloads and may take several minutes. Cached builds support `--offline`. Use `--workers 2` to reduce CPU and memory use.

## Build and verify

Examples use this checkout's absolute path in Windows Command Prompt. Adjust that first line on a different machine.

```bat
cd /d "C:\path\to\awtad-academy"
python tools\android\build.py --check
```

```bat
cd /d "C:\path\to\awtad-academy"
python tools\android\build.py
```

The output is `artifacts/Awtad-demo.apk` with `.apk.sha256` and `.apk.provenance.json` sidecars. The script stages an isolated copy of the app, restores the locked dependencies, runs Expo prebuild and assembles an Android release variant with a local demo certificate. It never edits the project's package manifest or the root Android directory. An Expo bundle export alone does not produce an installable APK.

By default the APK includes ARM64, ARMv7 and x86_64. Android 7.0 (API 24) is the minimum. The target is Android 16 (API 36). To build a smaller package for recent ARM64 phones only, use a separate filename.

```bat
cd /d "C:\path\to\awtad-academy"
python tools\android\build.py --abis arm64-v8a --output artifacts\Awtad-arm64.apk
```

The release is checked before copying it into the artifacts folder. To recheck an existing APK, use the following command.

```bat
cd /d "C:\path\to\awtad-academy"
python tools\android\build.py --verify artifacts\Awtad-demo.apk
```

Checks cover Android signing, ZIP alignment, 16 KB load alignment of 64-bit native libraries, app ID, version, launch activity, backup policy, explicit layout direction, Hermes bytecode and the native libraries for each architecture. The command prints the file hash and signing certificate fingerprint. Compare the certificate fingerprint with a trusted prior build to confirm the signer.

The builder adds `assets/awtad-build.json` to the APK before signing. It records the demo or connected mode and a SHA-256 fingerprint of the Android app inputs, including source files, assets, configuration, lockfile, Android plugin, Kotlin bridge and builder. Documentation, tests and guide changes do not affect it. The adjacent provenance file also binds the APK's exact bytes. Keep this file on the build machine alongside the original APK for verification and handover packaging. The public guide only needs the APK and checksum.

For `Awtad-demo.apk`, `--verify` also checks that both records match the disconnected mode and the current checkout. Use the same checkout with unchanged file bytes, including line endings. If a record is missing or stale, rebuild the APK and regenerate the desktop guide before packaging. Verification never regenerates records. These checks identify build inputs. Confirm offline behavior separately with the smoke test.

To test the build records with synthetic files only, run the following unit tests.

```bat
cd /d "C:\path\to\awtad-academy"
python -B -m unittest -v tools.android.test_provenance
```

The verifier requires internet access and the microphone declaration for voice messages. Microphone hardware is optional, so reading and lessons remain available on devices without it. The verifier checks the final manifest against a limited set of approved permissions, including media playback. Unexpected access to the camera, storage, biometrics, location or background microphone fails the build. When adding a native feature, review any new permission before updating the set in the build script.

Opt-in reminders run locally on the device. The app declares notification permission and boot completion so Android can restore scheduled reminders after a restart. The verifier checks the local receiver and tap activity and rejects Firebase messaging components, vendor badge permissions and exact alarm access. Android may delay delivery to conserve battery.

The Expo plugin also registers an Android view that keeps fast handwriting strokes inside the whiteboard while allowing normal page scrolling elsewhere. The verifier checks both native code and the embedded app for that view. Expo Go uses the standard React Native fallback. Test handwriting in the standalone APK to exercise native touch handling.

## Test offline on Android

The smoke test uses a project-private emulator and ADB port. It does not use the owner's virtual devices, a USB phone or the desktop. The test starts an Android 16 x86_64 image without a visible window, disables Wi-Fi, checks airplane mode, installs the package and cold-launches the main activity. It waits for accessible app content and checks that microphone access and, on Android 13 or newer, notification access remain ungranted at startup. The test never schedules a reminder. Audio input and cameras are disabled on the emulator. Screenshots, UI hierarchies and Android logs are saved under `.work/android-build/smoke`. The script stops its emulator and ADB server when finished.

Use an SDK with the Android Emulator and the `system-images/android-36.1/google_apis_playstore/x86_64` image installed. The test accepts `--sdk` and `--image` for another SDK and its compatible image. The APK must include x86_64. Use `--expect` for a required startup label and repeated `--visit` flags for visible actions by their exact accessibility labels.

```bat
cd /d "C:\path\to\awtad-academy"
python tools\android\smoke.py --locale ar-EG --tablet
```

```bat
cd /d "C:\path\to\awtad-academy"
python tools\android\smoke.py --locale en-US
```

## Environment and distribution

The demo build ignores local dotenv files and an inherited `EXPO_PUBLIC_AWTAD_API`. An explicit `--api-origin` with a public HTTPS origin produces `artifacts/Awtad-connected-test.apk`. The filename `Awtad-demo.apk` is reserved for the disconnected build, including when using `--output`. Use a separately configured Awtad service under your control. The origin is public in the APK. Never include a token, password or student data in it. Both modes use the same Android package name. Both require manual installation for updates. Neither receives EAS updates.

The local certificate and password are generated in the ignored `.work/android-build/signing` directory. Preserve them privately to install compatible demo updates. Keep the entire `.work` directory out of web deployments, source archives and shared downloads. This test certificate is for local installation. A production Play Store release requires a separately managed production key, an Android App Bundle, updated version codes and the academy's release configuration.
