import React, { useEffect } from "react";
import firestore from "@react-native-firebase/firestore";
import { OrgProfileSchema } from "@laundry/shared";
import { useSession } from "@/store/session";
import { useOrgProfile } from "@/store/orgProfile";

/**
 * Subscribes to /orgProfile/main while the user is signed in. If the
 * doc doesn't exist or fails validation we leave the hard-coded
 * defaults in place. Mounted once near the app root.
 */
export function OrgProfileListener({ children }: { children: React.ReactNode }) {
  const status = useSession((s) => s.status);
  const setProfile = useOrgProfile((s) => s.setProfile);
  const resetToBundled = useOrgProfile((s) => s.resetToBundled);

  useEffect(() => {
    if (status !== "ready" && status !== "inactive") return;
    const unsub = firestore()
      .doc("orgProfile/main")
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            resetToBundled();
            return;
          }
          const parsed = OrgProfileSchema.safeParse(snap.data());
          if (parsed.success) {
            setProfile(parsed.data, parsed.data.updatedAt ?? Date.now());
          }
        },
        () => {
          resetToBundled();
        },
      );
    return unsub;
  }, [status, setProfile, resetToBundled]);

  return <>{children}</>;
}
