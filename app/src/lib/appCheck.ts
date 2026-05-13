/**
 * Firebase App Check via the Play Integrity provider (Phase 9 hardening).
 *
 * App Check binds every Firebase request to a Play Integrity attestation,
 * which makes it dramatically harder for a malicious user with a copy of
 * the APK to call our Firestore (and bypass the Security Rules' weakest
 * link — that any signed-in user can spam writes that DO satisfy a rule).
 *
 * Spark plan note: App Check itself is free; the Play Integrity tier we
 * use here is the **standard** request quota (10k/day) which is plenty
 * for this app's traffic. The paid `enterprise` tier is not needed.
 *
 * Like sentry.ts, this module is safe to import before the SDK is
 * installed; init() no-ops with a dev warning until you run:
 *
 *   pnpm --filter @laundry/app add @react-native-firebase/app-check
 *   cd app && pnpm prebuild
 *
 * Post-install steps (manual, one-time):
 *   1. Firebase console → App Check → Apps → Add Android app → Play
 *      Integrity. Paste the SHA-256 of the signing key you ship with
 *      (debug key for internal testing, release key for Play Store).
 *   2. In the App Check console, enable enforcement for Firestore and
 *      Authentication. Start with "monitor mode" for ~24 hours to spot
 *      false negatives, then flip to "enforce".
 *   3. (Dev only) Generate a debug token from the App Check console and
 *      put it in EXPO_PUBLIC_APPCHECK_DEBUG_TOKEN so the emulator app
 *      can satisfy attestation.
 */

declare const __DEV__: boolean;
declare const process: { env: Record<string, string | undefined> };

let initialized = false;

interface AppCheckProvider {
  configure: (opts: {
    android: { provider: "playIntegrity"; debugToken?: string };
  }) => void;
}

interface AppCheckInstance {
  newReactNativeFirebaseAppCheckProvider: () => AppCheckProvider;
  initializeAppCheck: (opts: {
    provider: AppCheckProvider;
    isTokenAutoRefreshEnabled: boolean;
  }) => Promise<unknown>;
}

interface AppCheckModule {
  default?: () => AppCheckInstance;
}

/**
 * Initialize Firebase App Check. Returns a promise that resolves once
 * the initial token has been fetched (or rejects if attestation fails).
 * Callers should `void` it — the rest of the app boot doesn't depend on
 * the result.
 */
export async function initAppCheck(): Promise<void> {
  if (initialized) return;

  // Probe whether the module is even installed. When absent, we silently
  // skip — this is the expected v1 state (App Check is opt-in for the
  // Phase 9 hardening pass, not a default). When the module IS installed
  // but initialization throws, that's a real problem worth a warning.
  let mod: AppCheckModule | undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require("@react-native-firebase/app-check") as AppCheckModule;
  } catch {
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log("[appcheck] SDK not installed — skipped");
    }
    return;
  }

  try {
    const factory = mod.default;
    if (!factory) {
      throw new Error("App Check module has no default export");
    }
    const appCheck = factory();
    const provider = appCheck.newReactNativeFirebaseAppCheckProvider();
    provider.configure({
      android: {
        provider: "playIntegrity",
        debugToken: __DEV__
          ? process.env.EXPO_PUBLIC_APPCHECK_DEBUG_TOKEN
          : undefined,
      },
    });
    await appCheck.initializeAppCheck({
      provider,
      isTokenAutoRefreshEnabled: true,
    });
    initialized = true;
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log("[appcheck] initialized (Play Integrity)");
    }
  } catch (e) {
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.warn("[appcheck] init failed:", e);
    }
  }
}
