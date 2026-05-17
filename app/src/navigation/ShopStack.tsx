import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { ShopHomeScreen } from "@/features/shop/ShopHomeScreen";
import { ShopInvoicesScreen } from "@/features/shop/ShopInvoicesScreen";
import { CreateInvoiceScreen } from "@/features/shop/CreateInvoiceScreen";
import { RateCardScreen } from "@/features/shop/RateCardScreen";
import { SubmitForPickupScreen } from "@/features/shop/SubmitForPickupScreen";
import { VerifyPickupToShopScreen } from "@/features/shop/VerifyPickupToShopScreen";
import { RecordPaymentScreen } from "@/features/shop/RecordPaymentScreen";
import { HandoverToPickupScreen } from "@/features/shop/HandoverToPickupScreen";
import { ShopDashboardScreen } from "@/features/shop/ShopDashboardScreen";
import { InvoiceDetailScreen } from "@/features/invoices/InvoiceDetailScreen";
import { NotificationsListScreen } from "@/features/notifications/NotificationsListScreen";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { BrandHeader } from "@/ui/BrandHeader";

export type ShopStackParamList = {
  Home: undefined;
  Invoices: undefined;
  CreateInvoice: undefined;
  RateCard: undefined;
  SubmitForPickup: { invoiceId: string };
  VerifyPickupToShop: { invoiceId: string };
  RecordPayment: { invoiceId: string };
  HandoverToPickup: undefined;
  Dashboard: undefined;
  InvoiceDetail: { invoiceId: string };
  Notifications: undefined;
};

const Stack = createNativeStackNavigator<ShopStackParamList>();

export function ShopStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="Home"
        component={ShopHomeScreen}
        options={({ navigation }) => ({
          headerTitle: () => <BrandHeader subtitle="Shop" />,
          headerRight: () => (
            <NotificationBell
              onPress={() => navigation.navigate("Notifications")}
            />
          ),
        })}
      />
      <Stack.Screen
        name="Invoices"
        component={ShopInvoicesScreen}
        options={{ title: "Invoices" }}
      />
      <Stack.Screen
        name="CreateInvoice"
        component={CreateInvoiceScreen}
        options={{ title: "New invoice" }}
      />
      <Stack.Screen
        name="RateCard"
        component={RateCardScreen}
        options={{ title: "Rate card" }}
      />
      <Stack.Screen
        name="SubmitForPickup"
        component={SubmitForPickupScreen}
        options={{ title: "Submit for pickup" }}
      />
      <Stack.Screen
        name="VerifyPickupToShop"
        component={VerifyPickupToShopScreen}
        options={{ title: "Verify pickup return" }}
      />
      <Stack.Screen
        name="RecordPayment"
        component={RecordPaymentScreen}
        options={{ title: "Record payment" }}
      />
      <Stack.Screen
        name="HandoverToPickup"
        component={HandoverToPickupScreen}
        options={{ title: "Hand cash to pickup" }}
      />
      <Stack.Screen
        name="Dashboard"
        component={ShopDashboardScreen}
        options={{ title: "Mera business" }}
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
  route: { params: ShopStackParamList["InvoiceDetail"] };
}) {
  const nav = useNavigation<NavigationProp<ShopStackParamList>>();
  return (
    <InvoiceDetailScreen
      invoiceId={route.params.invoiceId}
      onSubmitForPickup={(invoiceId) =>
        nav.navigate("SubmitForPickup", { invoiceId })
      }
      onVerifyPickupToShop={(invoiceId) =>
        nav.navigate("VerifyPickupToShop", { invoiceId })
      }
      onRecordPayment={(invoiceId) =>
        nav.navigate("RecordPayment", { invoiceId })
      }
    />
  );
}

function NotificationsWrapper() {
  const nav = useNavigation<NavigationProp<ShopStackParamList>>();
  return (
    <NotificationsListScreen
      onOpenInvoice={(invoiceId) =>
        nav.navigate("InvoiceDetail", { invoiceId })
      }
    />
  );
}
