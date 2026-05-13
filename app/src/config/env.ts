/**
 * Public env. All values are read at build time via EXPO_PUBLIC_* vars.
 * Never put secrets here; these end up in the JS bundle.
 */

// Expo injects EXPO_PUBLIC_* values into process.env at bundle time.
// Declare the minimal shape we read so we don't pull in @types/node.
declare const process: { env: Record<string, string | undefined> };

const bool = (v: string | undefined, fallback: boolean) =>
  v === undefined ? fallback : v.toLowerCase() === "true";

// __DEV__ is a React Native global (true in dev bundles, false in release).
declare const __DEV__: boolean;

export const env = {
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? "daninath-laundary-app",
  useEmulator: bool(process.env.EXPO_PUBLIC_USE_EMULATOR, __DEV__),
  emulatorHost: process.env.EXPO_PUBLIC_EMULATOR_HOST ?? "127.0.0.1",
  functionsRegion: "asia-south1",
};
