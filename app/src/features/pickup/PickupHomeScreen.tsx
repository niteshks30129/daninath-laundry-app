import React from "react";
import { View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Card, Text } from "react-native-paper";
import { RoleHome } from "@/ui/RoleHome";
import { SelfCheckInCard } from "@/features/employees/SelfCheckInCard";
import type { PickupStackParamList } from "@/navigation/PickupStack";

type Nav = NativeStackNavigationProp<PickupStackParamList, "Home">;

export function PickupHomeScreen() {
  const nav = useNavigation<Nav>();
  return (
    <RoleHome
      title="Pickup boy"
      actions={[
        {
          label: "My invoices",
          icon: "receipt",
          description: "Invoices assigned to you.",
          onPress: () => nav.navigate("Invoices"),
        },
        {
          label: "Cash ledger",
          icon: "cash-register",
          description: "Aaj kitna mila, kitna jama, pending shops.",
          onPress: () => nav.navigate("Collection"),
        },
        {
          label: "Deposit at plant",
          icon: "bank-transfer-in",
          description: "Shops se collect kiya cash plant pe jama karein.",
          onPress: () => nav.navigate("DepositAtPlant"),
        },
      ]}
      body={
        <View style={{ gap: 16 }}>
          <SelfCheckInCard />
          <Card>
            <Card.Title title="How it works" />
            <Card.Content>
              <Text variant="bodySmall">
                Open an invoice from "My invoices" to verify a shop handover,
                dispatch to a plant, or confirm the return trip. Use "Cash
                ledger" to track what you've collected and what's still pending
                from each shop.
              </Text>
            </Card.Content>
          </Card>
        </View>
      }
    />
  );
}
