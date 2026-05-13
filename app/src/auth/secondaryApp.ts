import firebase from "@react-native-firebase/app";
import "@react-native-firebase/auth";

const SECONDARY_NAME = "admin-creator";

/**
 * Returns a secondary Firebase app instance dedicated to creating new
 * users without disturbing the admin's primary auth session.
 *
 * Pattern documented at:
 *   https://rnfirebase.io/app/usage#secondary-apps
 *
 * Note: @react-native-firebase/app's `initializeApp` validates that
 * `databaseURL` is present in the options dict — even when we never use
 * the Realtime Database. `google-services.json` only carries that URL
 * if RTDB has been provisioned in the Firebase console, which on Spark
 * we deliberately skip (Firestore is our source of truth). To keep RTDB
 * off the dependency tree, we synthesise a placeholder databaseURL from
 * the project id. It satisfies the validator but is never connected to.
 */
export async function getSecondaryApp() {
  const existing = firebase.apps.find((a) => a && a.name === SECONDARY_NAME);
  if (existing) return existing;
  const primary = firebase.app();
  const opts = {
    ...primary.options,
    databaseURL:
      primary.options.databaseURL ||
      `https://${primary.options.projectId}.firebaseio.com`,
  };
  return await firebase.initializeApp(opts, SECONDARY_NAME);
}
