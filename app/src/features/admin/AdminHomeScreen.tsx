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
