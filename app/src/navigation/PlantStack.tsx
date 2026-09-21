import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { PlantHomeScreen } from "@/features/plant/PlantHomeScreen";
import { PlantInvoicesScreen } from "@/features/plant/PlantInvoicesScreen";
import { VerifyPickupToPlantScreen } from "@/features/plant/VerifyPickupToPlantScreen";
import { PlantCashReceivedScreen } from "@/features/plant/PlantCashReceivedScreen";
import { CashierSettlementScreen } from "@/features/plant/CashierSettlementScreen";
import { PlantAttendanceScreen } from "@/features/plant/PlantAttendanceScreen";
import { EmployeeAttendanceMonthScreen } from "@/features/employees/EmployeeAttendanceMonthScreen";
import { InvoiceDetailScreen } from "@/features/invoices/InvoiceDetailScreen";
import { NotificationsListScreen } from "@/features/notifications/NotificationsListScreen";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { AdminReportsScreen } from "@/features/admin/AdminReportsScreen";
import { ShopBalanceReportScreen } from "@/features/admin/ShopBalanceReportScreen";
import { BrandHeader } from "@/ui/BrandHeader";

export type PlantStackParamList = {
  Home: undefined;
  Invoices: undefined;
  VerifyPickupToPlant: { invoiceId: string };
  CashReceived: undefined;
  CashierSettlement: { cashierEmployeeId: string };
  Attendance: undefined;
  EmployeeAttendanceMonth: { employeeId: string };
  InvoiceDetail: { invoiceId: string };
  Notifications: undefined;
  // Read-only report screens — shared with admin. Plant-manager sees
  // them hard-scoped to their own plant (screens gate on profile.role
  // + profile.plantId; Firestore rules are the final guard).
  Reports: undefined;
  ShopBalances: undefined;
};

const Stack = createNativeStackNavigator<PlantStackParamList>();

export function PlantStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="Home"
        component={PlantHomeScreen}
        options={({ navigation }) => ({
          headerTitle: () => <BrandHeader subtitle="Plant" />,
          headerRight: () => (
            <NotificationBell
              onPress={() => navigation.navigate("Notifications")}
            />
          ),
        })}
      />
      <Stack.Screen
        name="Invoices"
        component={PlantInvoicesScreen}
        options={{ title: "Invoices" }}
      />
      <Stack.Screen
        name="VerifyPickupToPlant"
        component={VerifyPickupToPlantScreen}
        options={{ title: "Verify pickup handover" }}
      />
      <Stack.Screen
        name="CashReceived"
        component={PlantCashReceivedScreen}
        options={{ title: "Cash received" }}
      />
      <Stack.Screen
        name="CashierSettlement"
        component={CashierSettlementScreen}
        options={{ title: "Cashier settlement" }}
      />
      <Stack.Screen
        name="Attendance"
        component={PlantAttendanceScreen}
        options={{ title: "Attendance" }}
      />
      <Stack.Screen
        name="EmployeeAttendanceMonth"
        component={EmployeeAttendanceMonthScreen}
        options={{ title: "Monthly attendance" }}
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
      <Stack.Screen
        name="Reports"
        component={AdminReportsScreen}
        options={{ title: "Reports" }}
      />
      <Stack.Screen
        name="ShopBalances"
        component={ShopBalanceReportScreen}
        options={{ title: "Shop balances" }}
      />
    </Stack.Navigator>
  );
}

function InvoiceDetailWrapper({
  route,
}: {
  route: { params: PlantStackParamList["InvoiceDetail"] };
}) {
  const nav = useNavigation<NavigationProp<PlantStackParamList>>();
  return (
    <InvoiceDetailScreen
      invoiceId={route.params.invoiceId}
      onVerifyPickupToPlant={(invoiceId) =>
        nav.navigate("VerifyPickupToPlant", { invoiceId })
      }
    />
  );
}

function NotificationsWrapper() {
  const nav = useNavigation<NavigationProp<PlantStackParamList>>();
  return (
    <NotificationsListScreen
      onOpenInvoice={(invoiceId) =>
        nav.navigate("InvoiceDetail", { invoiceId })
      }
    />
  );
}
