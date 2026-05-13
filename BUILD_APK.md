# Building a shareable .apk for Daninath Laundry

This file explains how to produce an installable Android `.apk` that you can
send to testers via WhatsApp / Drive / email. The app is already configured
for APK output, so you don't need to edit any JSON — you just need to run the
build on a machine that has the Android toolchain (your laptop or Expo's cloud).

There are two supported paths. **Path A (EAS Build) is recommended** — it runs
on Expo's servers, no Android Studio needed locally, and the free tier is
enough for a handful of builds per month.

---

## Path A — EAS Build (cloud, recommended)

### One-time setup

1. Create a free Expo account at https://expo.dev/signup (if you don't have one).
2. Install the EAS CLI on your machine:

   ```bash
   npm install -g eas-cli
   ```

3. From inside `laundry-app/app/`, log in and link the project:

   ```bash
   cd laundry-app/app
   eas login
   eas init
   ```

   `eas init` will ask for a slug — accept the default `daninath-laundary-app`.
   It will then write a real value into `app.json` at
   `expo.extra.eas.projectId` (replacing the `REPLACE_WITH_EAS_PROJECT_ID`
   placeholder). Commit that change.

4. Upload `google-services.json` as an EAS secret *or* leave it in the repo.
   Since this file contains only a public client config (not an admin key)
   it's safe to commit. The current repo already has it in
   `laundry-app/app/google-services.json`, so no extra step is needed.

### Build the APK

From `laundry-app/app/`:

```bash
eas build --platform android --profile preview
```

What this does:

- Uses the `preview` profile from `eas.json`, which is already set to
  `"buildType": "apk"` and `"distribution": "internal"`.
- Bundles the current JS + native code, compiles against Android SDK 34,
  and signs with an EAS-managed keystore (or your own if you've uploaded one).
- Streams logs to your terminal. Takes ~10–20 minutes on the free queue.
- At the end prints a URL that looks like
  `https://expo.dev/artifacts/eas/<hash>.apk`.

### Install / share

- Open the URL on an Android phone, tap the APK to install (you'll need to
  allow "Install from unknown sources" once).
- Or `adb install <file>.apk` if you've downloaded it to a computer.
- Share the URL (it stays live for 30 days on the free tier) or download
  the file and upload it to Drive / WhatsApp / email.

---

## Path B — Local build (no cloud account needed)

Use this only if you already have Android Studio set up. Fresh installs take
5–10 GB of disk and network.

### One-time setup

1. Install **Android Studio** from https://developer.android.com/studio
2. Install **JDK 17** (e.g. Temurin 17).
3. Install the **Android SDK** via Android Studio's SDK Manager:
   - Android 14 (API 34) platform
   - Android SDK Build-Tools 34.0.0
   - NDK (side by side) — latest
4. Set the environment variables in your shell profile:

   ```bash
   export ANDROID_HOME="$HOME/Library/Android/sdk"     # macOS
   # or  export ANDROID_HOME="$HOME/Android/Sdk"       # Linux
   # or  set ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk   # Windows
   export PATH="$PATH:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools"
   ```

5. From the monorepo root, install deps and generate the Android project:

   ```bash
   pnpm install
   pnpm --filter @laundry/shared build
   cd app
   npx expo prebuild --platform android --clean
   ```

   `prebuild` creates an `android/` folder with a native Gradle project that
   matches `app.json` (package `com.daninath.laundry`, minSdk 24, etc.).

### Build the APK

From `laundry-app/app/android/`:

```bash
./gradlew assembleRelease          # macOS / Linux
# or
gradlew.bat assembleRelease        # Windows
```

The output lands at:

```
laundry-app/app/android/app/build/outputs/apk/release/app-release.apk
```

This is signed with the **debug keystore** by default, so it's fine for
internal testing but **not** for the Play Store. For a Play Store release
follow Expo's guide at
https://docs.expo.dev/guides/local-app-production/ to wire a real keystore.

### Install

```bash
adb install android/app/build/outputs/apk/release/app-release.apk
```

Or copy the `app-release.apk` file anywhere and share it.

---

## Things worth knowing before you ship

- **App version.** Bump `expo.version` (user-visible, e.g. `0.1.1`) and
  `expo.android.versionCode` (integer, must increase every upload) in
  `app.json` before each new build.
- **Firebase project.** The APK reads `google-services.json` at build time;
  if you swap the Firebase project, replace that file and rebuild.
- **Emulator flag.** Make sure `EXPO_PUBLIC_USE_EMULATOR` is **not** set
  (or set to `false`) for a shareable build — otherwise the app will try to
  connect to `127.0.0.1:8080` on the user's phone and hang.
- **Permissions prompt.** On first launch the app will ask for the
  `POST_NOTIFICATIONS` permission (Android 13+). That's normal.
- **Size.** Expect ~45–60 MB. A Play-Store-bound `.aab` would be smaller,
  but `.apk` is what you want for sideloading.

---

## Quick reference

| Goal | Command |
| ---- | ------- |
| Cloud APK (recommended) | `eas build -p android --profile preview` |
| Local APK (release, debug-signed) | `cd android && ./gradlew assembleRelease` |
| Local APK (debug-signed, dev) | `cd android && ./gradlew assembleDebug` |
| Install over USB | `adb install path/to/app.apk` |
| Version bump | edit `app.json` → `expo.version` + `expo.android.versionCode` |

---

## Phase 9 — Production hardening checklist

Phase 9 lands the integration shims for Sentry + Firebase App Check in
`app/src/lib/{sentry,appCheck}.ts`. They no-op until you install the
underlying SDKs and run `prebuild` to regenerate the native project.

### 1. Sentry (crash + error reporting)

Install:

```bash
cd laundry-app/app
pnpm add @sentry/react-native
npx @sentry/wizard@latest -i reactNative -p android
```

The wizard edits `android/`, `metro.config.js`, and `app.json` for you.
After it finishes, set the DSN in `.env`:

```
EXPO_PUBLIC_SENTRY_DSN=https://<your-public-key>@<org>.ingest.sentry.io/<project-id>
```

`initSentry()` is already wired in `App.tsx`; it reads the DSN at
startup and enables itself only in release builds (controlled by
`__DEV__`). Test by tossing an unhandled error in a Phase 9 build and
watching it land in your Sentry inbox.

### 2. App Check via Play Integrity

Install the RN Firebase App Check module:

```bash
cd laundry-app/app
pnpm add @react-native-firebase/app-check
npx expo prebuild --clean --platform android
```

Then in the Firebase console:

1. **App Check → Apps → Register**, pick your Android app, choose
   **Play Integrity** as the provider, and paste the SHA-256 of the
   signing key you ship the APK with (debug key for internal testing,
   release key for Play Store builds — Android Studio shows both under
   *Gradle → :app → signingReport*).
2. **App Check → APIs** — enable enforcement for **Cloud Firestore**
   and **Authentication**. Start each in **monitor mode** for 24–48 h
   so legitimate clients can warm up, then flip to **enforce**.
3. **(Dev only)** Generate a debug token from *App Check → Apps → ⋮ →
   Manage debug tokens → Add* and set
   `EXPO_PUBLIC_APPCHECK_DEBUG_TOKEN=…` in `.env` so emulator builds
   can satisfy attestation. **Never** ship a debug token in a release.

`initAppCheck()` is already wired in `App.tsx` ahead of
`configureFirebase()` so the very first Firebase request carries an
attestation header.

### 3. Release keystore (for the Play Store)

The default `gradlew assembleRelease` output is **debug-signed** — fine
for internal sharing, rejected by Play. To produce a Play-Store-grade
APK or `.aab`:

```bash
# one-time
keytool -genkey -v \
  -keystore daninath-release.keystore \
  -alias daninath \
  -keyalg RSA -keysize 2048 -validity 10000
# keep this file out of git; back it up — losing it means losing the app identity
```

Add a `~/.gradle/gradle.properties` snippet (NOT in the repo):

```
DANINATH_UPLOAD_STORE_FILE=/abs/path/daninath-release.keystore
DANINATH_UPLOAD_KEY_ALIAS=daninath
DANINATH_UPLOAD_STORE_PASSWORD=...
DANINATH_UPLOAD_KEY_PASSWORD=...
```

Then in `app/android/app/build.gradle` (after `expo prebuild` generates
it) add a `signingConfigs { release { ... } }` block referencing those
properties and switch `buildTypes.release.signingConfig` from `debug`
to `release`. Expo's local-production guide has the canonical recipe:
<https://docs.expo.dev/guides/local-app-production/>.

For a Play Store upload artifact (smaller, per-device split):

```bash
cd app/android
./gradlew bundleRelease
# → app/build/outputs/bundle/release/app-release.aab
```

### 4. Play Store internal testing track

1. **Play Console → Create app** (one-time): "Daninath Laundry",
   country, free, app/game = App. Complete the questionnaires (privacy,
   data safety, target audience).
2. **Internal testing → Create new release** → upload your signed
   `.aab` from step 3.
3. **Testers → Create email list** — add tester Gmail accounts. They'll
   receive an opt-in URL; once they tap it, the app appears for them in
   the Play Store under the same package name.
4. Push subsequent builds by bumping `expo.android.versionCode` in
   `app.json` and uploading a new `.aab` to the internal track.

Promotion path is internal → closed → open → production, all from the
same console; nothing to change in the project.

### 5. Final pre-flight checks

- [ ] `EXPO_PUBLIC_USE_EMULATOR=false` in the release `.env`.
- [ ] `google-services.json` is the **production** one, not the dev
      project's.
- [ ] `app.json` `expo.version` + `expo.android.versionCode` bumped.
- [ ] App Check is in **enforce** mode for Firestore (rules tests do
      not catch attestation; this is the operator's responsibility).
- [ ] Sentry release token in `.env` matches a real DSN; you've
      verified events arrive by throwing a test error.
- [ ] `pnpm test:rules` passes on the rules currently deployed
      (`pnpm deploy:rules` afterwards if anything changed).
