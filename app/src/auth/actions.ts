import auth from "@react-native-firebase/auth";

export const signIn = (email: string, password: string) =>
  auth().signInWithEmailAndPassword(email.trim(), password);

export const signUp = (email: string, password: string) =>
  auth().createUserWithEmailAndPassword(email.trim(), password);

export const signOut = () => auth().signOut();

export const sendPasswordReset = (email: string) =>
  auth().sendPasswordResetEmail(email.trim());
