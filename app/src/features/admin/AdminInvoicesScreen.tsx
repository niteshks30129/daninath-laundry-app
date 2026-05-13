import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { InvoiceListScreen } from "@/features/invoices/InvoiceListScreen";
import type { AdminStackParamList } from "@/navigation/AdminStack";

type Nav = NativeStackNavigationProp<AdminStackParamList, "Invoices">;

export function AdminInvoicesScreen() {
  const nav = useNavigation<Nav>();
  return (
    <InvoiceListScreen
      onOpenDetail={(invoiceId) => nav.navigate("InvoiceDetail", { invoiceId })}
      emptyHint="No invoices in the system yet."
    />
  );
}
