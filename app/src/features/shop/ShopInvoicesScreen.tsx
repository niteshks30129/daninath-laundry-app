import React from "react";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { InvoiceListScreen } from "@/features/invoices/InvoiceListScreen";
import type { ShopStackParamList } from "@/navigation/ShopStack";

type Nav = NativeStackNavigationProp<ShopStackParamList, "Invoices">;

export function ShopInvoicesScreen() {
  const nav = useNavigation<Nav>();
  return (
    <InvoiceListScreen
      onCreate={() => nav.navigate("CreateInvoice")}
      onOpenDetail={(invoiceId) => nav.navigate("InvoiceDetail", { invoiceId })}
      emptyHint="No invoices yet. Tap + to create one."
    />
  );
}
