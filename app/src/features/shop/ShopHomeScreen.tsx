import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Card, Text } from "react-native-paper";
import { RoleHome } from "@/ui/RoleHome";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "Home">;

export function ShopHomeScreen() {
  const nav = useNavigation<Nav>();
  return (
    <RoleHome
      title="Shop owner"
      actions={[
        {
          label: "Mera business",
          icon: "chart-line",
          description: "Iss month kitna kaam, commission, pending — sab ek jagah.",
          onPress: () => nav.navigate("Dashboard"),
        },
        {
          label: "Invoices",
          icon: "receipt",
          description: "View all invoices for your shop.",
          onPress: () => nav.navigate("Invoices"),
        },
        {
          label: "New invoice",
          icon: "plus-circle",
          description: "Create a new pickup order.",
          onPress: () => nav.navigate("CreateInvoice"),
        },
        {
          label: "Hand cash to pickup",
          icon: "cash-fast",
          description: "Pickup boy ko platform ki share hand over karein.",
          onPress: () => nav.navigate("HandoverToPickup"),
        },
        {
          label: "Rate card",
          icon: "tag-multiple",
          description: "View prices for all laundry items.",
          onPress: () => nav.navigate("RateCard"),
        },
      ]}
      body={
        <Card>
          <Card.Title title="Coming next" />
          <Card.Content>
            <Text variant="bodySmall">
              Customer book, daily summary, and dispatch handover land in
              upcoming phases.
            </Text>
          </Card.Content>
        </Card>
      }
    />
  );
}
