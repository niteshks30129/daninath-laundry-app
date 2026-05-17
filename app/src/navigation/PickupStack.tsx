import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { PickupHomeScreen } from "@/features/pickup/PickupHomeScreen";
import { PickupInvoicesScreen } from "@/features/pickup/PickupInvoicesScreen";
import { VerifyHandoverScreen } from "@/features/pickup/VerifyHandoverScreen";
import { PickPlantScreen } from "@/features/pickup/PickPlantScreen";
import { PickupCollectionScreen } from "@/features/pickup/PickupCollectionScreen";
import { DepositAtPlantScreen } from "@/features/pickup/DepositAtPlantScreen";
import { InvoiceDetailScreen } from "@/features/invoices/InvoiceDetailScreen";
import { NotificationsListScreen } from "@/features/notifications/NotificationsListScreen";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { BrandHeader } from "@/ui/BrandHeader";

export type PickupStackParamList = {
  Home: undefined;
  Invoices: undefined;
  VerifyHandover: {
    invoiceId: string;
    stage: "shop_to_pickup" | "plant_to_pickup";
  };
  PickPlant: { invoiceId: string };
  Collection: undefined;
  DepositAtPlant: undefined;
  InvoiceDetail: { invoiceId: string };
  Notifications: undefined;
};

const Stack = createNativeStackNavigator<PickupStackParamList>();

export function PickupStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="Home"
        component={PickupHomeScreen}
        options={({ navigation }) => ({
          headerTitle: () => <BrandHeader subtitle="Pickup" />,
          headerRight: () => (
            <NotificationBell
              onPress={() => navigation.navigate("Notifications")}
            />
          ),
        })}
      />
      <Stack.Screen
        name="Invoices"
        component={PickupInvoicesScreen}
        options={{ title: "Invoices" }}
      />
      <Stack.Screen
        name="VerifyHandover"
        component={VerifyHandoverScreen}
        options={{ title: "Verify handover" }}
      />
      <Stack.Screen
        name="PickPlant"
        component={PickPlantScreen}
        options={{ title: "Send to plant" }}
      />
      <Stack.Screen
        name="Collection"
        component={PickupCollectionScreen}
        options={{ title: "Cash ledger" }}
      />
      <Stack.Screen
        name="DepositAtPlant"
        component={DepositAtPlantScreen}
        options={{ title: "Deposit at plant" }}
      />
      <Stack.Screen
        name="InvoiceDetail"
        component={InvoiceDetailWrapper}
        options={{ title: "Invoice" }}
      />
      <Stack.Screen
        name="Notifications"
        component={NotificationsWrapper}
        options={{ title: "Notifications" }}
      />
    </Stack.Navigator>
  );
}

function InvoiceDetailWrapper({
  route,
}: {
  route: { params: PickupStackParamList["InvoiceDetail"] };
}) {
  const nav = useNavigation<NavigationProp<PickupStackParamList>>();
  return (
    <InvoiceDetailScreen
      invoiceId={route.params.invoiceId}
      onVerifyShopToPickup={(invoiceId) =>
        nav.navigate("VerifyHandover", { invoiceId, stage: "shop_to_pickup" })
      }
      onPickPlant={(invoiceId) => nav.navigate("PickPlant", { invoiceId })}
      onPickupReturnFromPlant={(invoiceId) =>
        nav.navigate("VerifyHandover", { invoiceId, stage: "plant_to_pickup" })
      }
    />
  );
}

function NotificationsWrapper() {
  const nav = useNavigation<NavigationProp<PickupStackParamList>>();
  return (
    <NotificationsListScreen
      onOpenInvoice={(invoiceId) =>
        nav.navigate("InvoiceDetail", { invoiceId })
      }
    />
  );
}
