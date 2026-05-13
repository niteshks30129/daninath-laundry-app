/**
 * Sentry integration (Phase 9 hardening). The SDK is loaded via a dynamic
 * require inside a try/catch so this module is safe to import even when
 * `@sentry/react-native` isn't installed yet — the call no-ops with a dev
 * warning. Production builds should install the SDK and set
 * EXPO_PUBLIC_SENTRY_DSN.
 *
 * Install in the next prebuild cycle with:
 *
 *   pnpm --filter @laundry/app add @sentry/react-native
 *   cd app && npx @sentry/wizard@latest -i reactNative -p android
 *
 * After installing, the call below picks up the SDK automatically. No
 * changes needed here.
 */

declare const __DEV__: boolean;
declare const process: { env: Record<string, string | undefined> };

let initialized = false;

interface SentryInitOpts {
  dsn: string;
  enabled?: boolean;
  tracesSampleRate?: number;
  enableAutoSessionTracking?: boolean;
  environment?: string;
}

interface SentryShape {
  init: (opts: SentryInitOpts) => void;
  captureException?: (err: unknown) => void;
}

export function initSentry(dsn: string | undefined = process.env.EXPO_PUBLIC_SENTRY_DSN): void {
  if (initialized) return;
  if (!dsn) {
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log("[sentry] no DSN configured — skipped");
    }
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sentry = require("@sentry/react-native") as SentryShape;
    Sentry.init({
      dsn,
      enabled: !__DEV__,
      tracesSampleRate: 0.1,
      enableAutoSessionTracking: true,
      environment: __DEV__ ? "development" : "production",
    });
    initialized = true;
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.log("[sentry] initialized");
    }
  } catch (e) {
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.warn("[sentry] SDK not installed — run `pnpm --filter @laundry/app add @sentry/react-native` to enable", e);
    }
  }
}

/**
 * Best-effort report. No-op until the SDK is installed and initSentry()
 * has run. Callers shouldn't gate behavior on the return — this is
 * fire-and-forget telemetry.
 */
export function reportError(err: unknown): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sentry = require("@sentry/react-native") as SentryShape;
    Sentry.captureException?.(err);
  } catch {
    // SDK missing — fall through to console in dev.
    if (__DEV__) {
      // eslint-disable-next-line no-console
      console.error("[sentry] would-report:", err);
    }
  }
}
