import auth from "@react-native-firebase/auth";
import firestore from "@react-native-firebase/firestore";
import { env } from "./env";

let wired = false;

/**
 * Wire the @react-native-firebase SDK:
 *  - enable Firestore offline persistence (on by default, but explicit),
 *  - point the app at the local emulator suite when
 *    EXPO_PUBLIC_USE_EMULATOR=true.
 *
 * On the Spark plan we do NOT use Cloud Functions; all business logic
 * runs client-side and is enforced by Firestore Security Rules.
 *
 * Safe to call multiple times.
 */
export function configureFirebase(): void {
  if (wired) return;
  wired = true;

  firestore().settings({
    persistence: true,
    cacheSizeBytes: firestore.CACHE_SIZE_UNLIMITED,
  });

  if (env.useEmulator) {
    const host = env.emulatorHost;
    // NOTE: Android emulator reaches the host machine at 10.0.2.2.
    auth().useEmulator(`http://${host}:9099`);
    firestore().useEmulator(host, 8080);
    // eslint-disable-next-line no-console
    console.log(`[firebase] Using emulator suite at ${host}`);
  }
}

/**
 * Short-hand accessor for the default Firestore instance. Keeps imports
 * shallow in feature modules.
 */
export const db = () => firestore();

/**
 * Short-hand accessor for the default Auth instance.
 */
export const fbAuth = () => auth();

/**
 * Re-export the firestore module so callers can reach advanced helpers
 * like `FieldValue.serverTimestamp()` via a single import:
 *
 *   import { fsModule } from "@/config/firebase";
 *   fsModule.FieldValue.serverTimestamp();
 */
export { firestore as fsModule };
