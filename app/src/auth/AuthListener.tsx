import React, { useEffect } from "react";
import auth from "@react-native-firebase/auth";
import firestore from "@react-native-firebase/firestore";
import { useSession, type AuthProfile } from "@/store/session";
import { RoleSchema } from "@laundry/shared";

/**
 * Top-level listener that mirrors Firebase Auth + /users/{uid} into the
 * session store. Mounted once at the app root.
 */
export function AuthListener({ children }: { children: React.ReactNode }) {
  const setAuthUser = useSession((s) => s.setAuthUser);
  const setProfile = useSession((s) => s.setProfile);
  const setStatus = useSession((s) => s.setStatus);
  const uid = useSession((s) => s.uid);

  useEffect(() => {
    return auth().onAuthStateChanged((u) => {
      setAuthUser(u ? { uid: u.uid, email: u.email } : null);
    });
  }, [setAuthUser]);

  useEffect(() => {
    if (!uid) return;
    const ref = firestore().doc(`users/${uid}`);
    const unsub = ref.onSnapshot(
      (snap) => {
        if (!snap.exists) {
          setProfile(null);
          setStatus("no_profile");
          return;
        }
        const raw = snap.data() ?? {};
        const role = RoleSchema.safeParse(raw.role);
        if (!role.success || typeof raw.email !== "string" || typeof raw.name !== "string") {
          setProfile(null);
          setStatus("no_profile");
          return;
        }
        const profile: AuthProfile = {
          uid,
          email: raw.email,
          name: raw.name,
          phone: typeof raw.phone === "string" ? raw.phone : undefined,
          role: role.data,
          shopId: typeof raw.shopId === "string" ? raw.shopId : undefined,
          plantId: typeof raw.plantId === "string" ? raw.plantId : undefined,
          isActive: raw.isActive === true,
        };
        setProfile(profile);
        setStatus(profile.isActive ? "ready" : "inactive");
      },
      (err) => {
        console.warn("[auth] profile listen failed:", err.message);
        setProfile(null);
        setStatus("no_profile");
      }
    );
    return unsub;
  }, [uid, setProfile, setStatus]);

  return <>{children}</>;
}
