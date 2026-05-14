import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { AdminHomeScreen } from "@/features/admin/AdminHomeScreen";
import { UsersListScreen } from "@/features/admin/UsersListScreen";
import { CreateUserScreen } from "@/features/admin/CreateUserScreen";
import { ShopsListScreen } from "@/features/admin/ShopsListScreen";
import { CreateShopScreen } from "@/features/admin/CreateShopScreen";
import { PlantsListScreen } from "@/features/admin/PlantsListScreen";
import { CreatePlantScreen } from "@/features/admin/CreatePlantScreen";
import { AdminInvoicesScreen } from "@/features/admin/AdminInvoicesScreen";
import { AdminReportsScreen } from "@/features/admin/AdminReportsScreen";
import { RateCardScreen } from "@/features/shop/RateCardScreen";
import { InvoiceDetailScreen } from "@/features/invoices/InvoiceDetailScreen";
import { NotificationsListScreen } from "@/features/notifications/NotificationsListScreen";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { BrandHeader } from "@/ui/BrandHeader";

export type AdminStackParamList = {
  Home: undefined;
  UsersList: undefined;
  CreateUser: undefined;
  ShopsList: undefined;
  CreateShop: undefined;
  PlantsList: undefined;
  CreatePlant: undefined;
  Invoices: undefined;
  InvoiceDetail: { invoiceId: string };
  Reports: undefined;
  RateCard: undefined;
  Notifications: undefined;
};

const Stack = createNativeStackNavigator<AdminStackParamList>();

export function AdminStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="Home"
        component={AdminHomeScreen}
        options={({ navigation }) => ({
          headerTitle: () => <BrandHeader subtitle="Admin" />,
          headerRight: () => (
            <NotificationBell
              onPress={() => navigation.navigate("Notifications")}
            />
          ),
        })}
      />
      <Stack.Screen
        name="UsersList"
        component={UsersListScreen}
        options={{ title: "Users" }}
      />
      <Stack.Screen
        name="CreateUser"
        component={CreateUserScreen}
        options={{ title: "Create user" }}
      />
      <Stack.Screen
        name="ShopsList"
        component={ShopsListScreen}
        options={{ title: "Shops" }}
      />
      <Stack.Screen
        name="CreateShop"
        component={CreateShopScreen}
        options={{ title: "Create shop" }}
      />
      <Stack.Screen
        name="PlantsList"
        component={PlantsListScreen}
        options={{ title: "Plants" }}
      />
      <Stack.Screen
        name="CreatePlant"
        component={CreatePlantScreen}
        options={{ title: "Create plant" }}
      />
      <Stack.Screen
        name="Invoices"
        component={AdminInvoicesScreen}
        options={{ title: "Invoices" }}
      />
      <Stack.Screen
        name="InvoiceDetail"
        component={InvoiceDetailWrapper}
        options={{ title: "Invoice" }}
      />
      <Stack.Screen
        name="Reports"
        component={AdminReportsScreen}
        options={{ title: "Reports" }}
      />
      <Stack.Screen
        name="RateCard"
        component={RateCardScreen}
        options={{ title: "Rate card" }}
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
  route: { params: AdminStackParamList["InvoiceDetail"] };
}) {
  return <InvoiceDetailScreen invoiceId={route.params.invoiceId} />;
}

function NotificationsWrapper() {
  const nav = useNavigation<NavigationProp<AdminStackParamList>>();
  return (
    <NotificationsListScreen
      onOpenInvoice={(invoiceId) =>
        nav.navigate("InvoiceDetail", { invoiceId })
      }
    />
  );
}
