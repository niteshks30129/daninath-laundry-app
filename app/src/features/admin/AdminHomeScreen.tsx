import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Card, Text } from "react-native-paper";
import { RoleHome } from "@/ui/RoleHome";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "Home">;

export function AdminHomeScreen() {
  const nav = useNavigation<Nav>();
  return (
    <RoleHome
      title="Admin"
      actions={[
        {
          label: "Invoices",
          icon: "receipt",
          description: "Browse every invoice across all shops.",
          onPress: () => nav.navigate("Invoices"),
        },
        {
          label: "Reports",
          icon: "chart-bar",
          description: "Filtered totals, KPIs, and CSV export.",
          onPress: () => nav.navigate("Reports"),
        },
        {
          label: "Shop balances",
          icon: "scale-balance",
          description: "Per-shop pending vs received — kis shop ka kitna pending hai.",
          onPress: () => nav.navigate("ShopBalances"),
        },
        {
          label: "Daily cash",
          icon: "cash-multiple",
          description: "Aaj ka net cash position — inflow / outflow / in transit.",
          onPress: () => nav.navigate("DailyCash"),
        },
        {
          label: "Expenses",
          icon: "wallet-outline",
          description: "Rent, utilities, fuel, salary — operating expense ledger.",
          onPress: () => nav.navigate("Expenses"),
        },
        {
          label: "Employees",
          icon: "badge-account-horizontal",
          description: "Plant staff + pickup boys; record salary payments.",
          onPress: () => nav.navigate("Employees"),
        },
        {
          label: "Attendance",
          icon: "calendar-check",
          description:
            "Daily attendance — plant manager marks, admin overrides; monthly grid per employee.",
          onPress: () => nav.navigate("Attendance"),
        },
        {
          label: "Customer wallet",
          icon: "wallet-bifold",
          description: "Customer ka store credit / dues track karein.",
          onPress: () => nav.navigate("CustomerWallet"),
        },
        {
          label: "GST identity",
          icon: "identifier",
          description: "Platform ki GSTIN / address — tax invoice header.",
          onPress: () => nav.navigate("EditOrgProfile"),
        },
        {
          label: "Promotional banner",
          icon: "tag-text",
          description:
            "Offer / advertisement jo har invoice PDF ke footer pe print hoga.",
          onPress: () => nav.navigate("EditOrgProfile"),
        },
        {
          label: "Clients",
          icon: "domain",
          description:
            "Corporate client directory — quotation / invoice ke liye reuse.",
          onPress: () => nav.navigate("ClientsList"),
        },
        {
          label: "Quotations & invoices",
          icon: "file-document-multiple",
          description:
            "Nyara umbrella: Laundry / Pest / Housekeeping / Garden / Manpower / Misc — PDF + share.",
          onPress: () => nav.navigate("QuotationsList"),
        },
        {
          label: "Manage shops",
          icon: "store",
          description: "Create shops, edit commission rules.",
          onPress: () => nav.navigate("ShopsList"),
        },
        {
          label: "Manage plants",
          icon: "factory",
          description: "Create plants and assign plant operators.",
          onPress: () => nav.navigate("PlantsList"),
        },
        {
          label: "Manage users",
          icon: "account-multiple",
          description: "Create users, change roles, activate / deactivate.",
          onPress: () => nav.navigate("UsersList"),
        },
        {
          label: "Rate card",
          icon: "tag-multiple",
          description: "View the central price list for all laundry items.",
          onPress: () => nav.navigate("RateCard"),
        },
        {
          label: "Edit rate card",
          icon: "tag-edit",
          description: "Update per-item prices. Saves to Firestore.",
          onPress: () => nav.navigate("EditRateCard"),
        },
      ]}
      body={
        <Card>
          <Card.Title title="Coming next" />
          <Card.Content>
            <Text variant="bodySmall">
              Audit log explorer and Play Store hardening land in later
              phases.
            </Text>
          </Card.Content>
        </Card>
      }
    />
  );
}
