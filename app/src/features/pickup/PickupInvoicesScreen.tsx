import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { InvoiceListScreen } from "@/features/invoices/InvoiceListScreen";
import type { PickupStackParamList } from "@/navigation/PickupStack";

type Nav = NativeStackNavigationProp<PickupStackParamList, "Invoices">;

export function PickupInvoicesScreen() {
  const nav = useNavigation<Nav>();
  return (
    <InvoiceListScreen
      onOpenDetail={(invoiceId) => nav.navigate("InvoiceDetail", { invoiceId })}
      emptyHint="No invoices assigned to you yet."
    />
  );
}
