import React from "react";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation, type NavigationProp } from "@react-navigation/native";
import { AdminHomeScreen } from "@/features/admin/AdminHomeScreen";
import { UsersListScreen } from "@/features/admin/UsersListScreen";
import { CreateUserScreen } from "@/features/admin/CreateUserScreen";
import { ShopsListScreen } from "@/features/admin/ShopsListScreen";
import { CreateShopScreen } from "@/features/admin/CreateShopScreen";
import { EditShopScreen } from "@/features/admin/EditShopScreen";
import { PlantsListScreen } from "@/features/admin/PlantsListScreen";
import { CreatePlantScreen } from "@/features/admin/CreatePlantScreen";
import { EditPlantScreen } from "@/features/admin/EditPlantScreen";
import { AdminInvoicesScreen } from "@/features/admin/AdminInvoicesScreen";
import { AdminReportsScreen } from "@/features/admin/AdminReportsScreen";
import { ShopBalanceReportScreen } from "@/features/admin/ShopBalanceReportScreen";
import { ExpensesScreen } from "@/features/admin/ExpensesScreen";
import { DailyCashReportScreen } from "@/features/admin/DailyCashReportScreen";
import { EmployeesListScreen } from "@/features/admin/EmployeesListScreen";
import { EmployeeDetailScreen } from "@/features/admin/EmployeeDetailScreen";
import { EditEmployeeScreen } from "@/features/admin/EditEmployeeScreen";
import { AttendanceListScreen } from "@/features/admin/AttendanceListScreen";
import { EmployeeAttendanceMonthScreen } from "@/features/employees/EmployeeAttendanceMonthScreen";
import { ClientsListScreen } from "@/features/corporate/ClientsListScreen";
import { EditClientScreen } from "@/features/corporate/EditClientScreen";
import { QuotationsListScreen } from "@/features/corporate/QuotationsListScreen";
import { CreateQuotationScreen } from "@/features/corporate/CreateQuotationScreen";
import { QuotationDetailScreen } from "@/features/corporate/QuotationDetailScreen";
import type { ServiceCategory } from "@laundry/shared";
import { CustomerWalletScreen } from "@/features/admin/CustomerWalletScreen";
import { EditOrgProfileScreen } from "@/features/admin/EditOrgProfileScreen";
import { EditRateCardScreen } from "@/features/admin/EditRateCardScreen";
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
  EditShop: { shopId: string };
  PlantsList: undefined;
  CreatePlant: undefined;
  EditPlant: { plantId: string };
  Invoices: undefined;
  InvoiceDetail: { invoiceId: string };
  Reports: undefined;
  ShopBalances: undefined;
  Expenses: undefined;
  DailyCash: undefined;
  Employees: undefined;
  EmployeeDetail: { employeeId: string };
  EditEmployee: { employeeId: string };
  Attendance: undefined;
  EmployeeAttendanceMonth: { employeeId: string };
  ClientsList: undefined;
  EditClient: { clientId?: string };
  QuotationsList: undefined;
  CreateQuotation: { category?: ServiceCategory };
  QuotationDetail: { quotationId: string };
  CustomerWallet: undefined;
  EditOrgProfile: undefined;
  RateCard: undefined;
  EditRateCard: undefined;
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
        name="EditShop"
        component={EditShopScreen}
        options={{ title: "Edit shop" }}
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
        name="EditPlant"
        component={EditPlantScreen}
        options={{ title: "Edit plant" }}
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
        name="ShopBalances"
        component={ShopBalanceReportScreen}
        options={{ title: "Shop balances" }}
      />
      <Stack.Screen
        name="Expenses"
        component={ExpensesScreen}
        options={{ title: "Expenses" }}
      />
      <Stack.Screen
        name="DailyCash"
        component={DailyCashReportScreen}
        options={{ title: "Daily cash" }}
      />
      <Stack.Screen
        name="Employees"
        component={EmployeesListScreen}
        options={{ title: "Employees" }}
      />
      <Stack.Screen
        name="EmployeeDetail"
        component={EmployeeDetailScreen}
        options={{ title: "Employee" }}
      />
      <Stack.Screen
        name="EditEmployee"
        component={EditEmployeeScreen}
        options={{ title: "Edit employee" }}
      />
      <Stack.Screen
        name="Attendance"
        component={AttendanceListScreen}
        options={{ title: "Attendance" }}
      />
      <Stack.Screen
        name="EmployeeAttendanceMonth"
        component={EmployeeAttendanceMonthScreen}
        options={{ title: "Monthly attendance" }}
      />
      <Stack.Screen
        name="ClientsList"
        component={ClientsListScreen}
        options={{ title: "Clients" }}
      />
      <Stack.Screen
        name="EditClient"
        component={EditClientScreen}
        options={{ title: "Client" }}
      />
      <Stack.Screen
        name="QuotationsList"
        component={QuotationsListScreen}
        options={{ title: "Quotations & invoices" }}
      />
      <Stack.Screen
        name="CreateQuotation"
        component={CreateQuotationScreen}
        options={{ title: "New quotation" }}
      />
      <Stack.Screen
        name="QuotationDetail"
        component={QuotationDetailScreen}
        options={{ title: "Quotation detail" }}
      />
      <Stack.Screen
        name="CustomerWallet"
        component={CustomerWalletScreen}
        options={{ title: "Customer wallet" }}
      />
      <Stack.Screen
        name="EditOrgProfile"
        component={EditOrgProfileScreen}
        options={{ title: "GST identity" }}
      />
      <Stack.Screen
        name="RateCard"
        component={RateCardScreen}
        options={{ title: "Rate card" }}
      />
      <Stack.Screen
        name="EditRateCard"
        component={EditRateCardScreen}
        options={{ title: "Edit rate card" }}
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
