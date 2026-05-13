import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { InvoiceListScreen } from "@/features/invoices/InvoiceListScreen";
import type { PlantStackParamList } from "@/navigation/PlantStack";

type Nav = NativeStackNavigationProp<PlantStackParamList, "Invoices">;

export function PlantInvoicesScreen() {
  const nav = useNavigation<Nav>();
  return (
    <InvoiceListScreen
      onOpenDetail={(invoiceId) => nav.navigate("InvoiceDetail", { invoiceId })}
      emptyHint="No invoices assigned to your plant yet."
    />
  );
}
