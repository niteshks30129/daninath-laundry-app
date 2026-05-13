import React from "react";
import { useSession } from "@/store/session";
import { AuthStack } from "@/navigation/AuthStack";
import { AdminStack } from "@/navigation/AdminStack";
import { ShopStack } from "@/navigation/ShopStack";
import { PickupStack } from "@/navigation/PickupStack";
import { PlantStack } from "@/navigation/PlantStack";
import { SplashScreen } from "@/ui/SplashScreen";
import { PendingScreen } from "@/features/auth/PendingScreen";
import { InactiveScreen } from "@/features/auth/InactiveScreen";

/**
 * Picks the right navigator stack based on the session status + role.
 * Driven entirely by the AuthListener that mirrors Firebase Auth and
 * the /users/{uid} doc into the session store.
 */
export function RootNavigator() {
  const status = useSession((s) => s.status);
  const profile = useSession((s) => s.profile);

  if (status === "loading") return <SplashScreen />;
  if (status === "signed_out") return <AuthStack />;
  if (status === "no_profile") return <PendingScreen />;
  if (status === "inactive") return <InactiveScreen />;

  if (!profile) return <SplashScreen />;
  switch (profile.role) {
    case "admin":
      return <AdminStack />;
    case "shop":
      return <ShopStack />;
    case "pickup":
      return <PickupStack />;
    case "plant":
      return <PlantStack />;
    default:
      return <SplashScreen />;
  }
}
