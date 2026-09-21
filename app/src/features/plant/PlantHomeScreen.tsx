import React from "react";
import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Card, Text } from "react-native-paper";
import { RoleHome } from "@/ui/RoleHome";
import { SelfCheckInCard } from "@/features/employees/SelfCheckInCard";
import type { PlantStackParamList } from "@/navigation/PlantStack";

type Nav = NativeStackNavigationProp<PlantStackParamList, "Home">;

export function PlantHomeScreen() {
  const nav = useNavigation<Nav>();
  return (
    <RoleHome
      title="Plant"
      actions={[
        {
          label: "Plant inbox",
          icon: "receipt",
          description: "Invoices assigned to your plant.",
          onPress: () => nav.navigate("Invoices"),
        },
        {
          label: "Cash received",
          icon: "cash-multiple",
          description: "Pickup boys ne aaj kitna deposit kiya — per-boy breakdown.",
          onPress: () => nav.navigate("CashReceived"),
        },
        {
          label: "Attendance",
          icon: "calendar-check",
          description: "Aaj plant employees ki attendance mark karein.",
          onPress: () => nav.navigate("Attendance"),
        },
        {
          label: "Reports",
          icon: "chart-bar",
          description: "Aapke plant ki invoices ka summary aur export.",
          onPress: () => nav.navigate("Reports"),
        },
        {
          label: "Shop balances",
          icon: "scale-balance",
          description: "Shop-wise pending aur received amounts (aapke plant ki).",
          onPress: () => nav.navigate("ShopBalances"),
        },
      ]}
      body={
        <View style={{ gap: 16 }}>
          <SelfCheckInCard />
          <Card>
            <Card.Title title="How it works" />
            <Card.Content>
              <Text variant="bodySmall">
                Open an invoice from "Plant inbox" to verify the pickup
                handover, start processing, mark ready, and dispatch back.
              </Text>
            </Card.Content>
          </Card>
        </View>
      }
    />
  );
}
