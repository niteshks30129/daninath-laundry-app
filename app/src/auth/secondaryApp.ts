import firebase from "@react-native-firebase/app";
import "@react-native-firebase/auth";

const SECONDARY_NAME = "admin-creator";

/**
 * Returns a secondary Firebase app instance dedicated to creating new
 * users without disturbing the admin's primary auth session.
 *
 * Pattern documented at:
 *   https://rnfirebase.io/app/usage#secondary-apps
 */
export async function getSecondaryApp() {
  const existing = firebase.apps.find((a) => a && a.name === SECONDARY_NAME);
  if (existing) return existing;
  const primary = firebase.app();
  return await firebase.initializeApp(primary.options, SECONDARY_NAME);
}
