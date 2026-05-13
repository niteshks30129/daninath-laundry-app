import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Card, Text } from "react-native-paper";
import { RoleHome } from "@/ui/RoleHome";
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
      ]}
      body={
        <Card>
          <Card.Title title="How it works" />
          <Card.Content>
            <Text variant="bodySmall">
              Open an invoice from "Plant inbox" to verify the pickup
              handover, start processing, mark ready, and dispatch back.
            </Text>
          </Card.Content>
        </Card>
      }
    />
  );
}
