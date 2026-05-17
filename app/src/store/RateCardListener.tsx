import React, { useEffect } from "react";
import firestore from "@react-native-firebase/firestore";
import { RateCardDocSchema } from "@laundry/shared";
import { useSession } from "@/store/session";
import { useRateCard } from "@/store/rateCard";

/**
 * Subscribes to /system/rateCard while the user is signed in. If the doc
 * doesn't exist or fails validation we leave the bundled defaults in
 * place. Mounted once near the app root.
 */
export function RateCardListener({ children }: { children: React.ReactNode }) {
  const status = useSession((s) => s.status);
  const setItems = useRateCard((s) => s.setItems);
  const resetToBundled = useRateCard((s) => s.resetToBundled);

  useEffect(() => {
    if (status !== "ready" && status !== "inactive") return;
    const unsub = firestore()
      .doc("system/rateCard")
      .onSnapshot(
        (snap) => {
          if (!snap.exists) {
            resetToBundled();
            return;
          }
          const parsed = RateCardDocSchema.safeParse(snap.data());
          if (parsed.success) {
            setItems(parsed.data.items as never, parsed.data.updatedAt);
          }
        },
        () => {
          resetToBundled();
        }
      );
    return unsub;
  }, [status, setItems, resetToBundled]);

  return <>{children}</>;
}
