import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Card, Text } from "react-native-paper";
import { RoleHome } from "@/ui/RoleHome";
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
      ]}
      body={
        <Card>
          <Card.Title title="How it works" />
          <Card.Content>
            <Text variant="bodySmall">
              Open an invoice from "My invoices" to verify a shop handover,
              dispatch to a plant, or confirm the return trip.
            </Text>
          </Card.Content>
        </Card>
      }
    />
  );
}
