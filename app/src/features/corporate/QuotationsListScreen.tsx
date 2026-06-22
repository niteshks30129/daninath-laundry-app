import React, { useEffect, useMemo, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  FAB,
  Searchbar,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  ALL_SERVICE_CATEGORIES,
  QuotationDocSchema,
  SERVICE_PRESETS,
  SERVICE_SHORT_LABEL,
  type QuotationDoc,
  type ServiceCategory,
} from "@laundry/shared";
import type { AdminStackParamList } from "@/navigation/AdminStack";
import { formatINR } from "@/lib/money";

type Nav = NativeStackNavigationProp<AdminStackParamList, "QuotationsList">;

type CategoryFilter = ServiceCategory | "all";

const PAYMENT_COLOR: Record<string, string> = {
  unpaid: "#92400e",
  partial: "#1e40af",
  paid: "#065f46",
};
const PAYMENT_BG: Record<string, string> = {
  unpaid: "#fef3c7",
  partial: "#dbeafe",
  paid: "#d1fae5",
};

/** Admin list of all quotations & invoices across the 6 service categories. */
export function QuotationsListScreen() {
  const nav = useNavigation<Nav>();

  const [rows, setRows] = useState<QuotationDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const unsub = firestore()
      .collection("quotations")
      .orderBy("createdAt", "desc")
      .limit(500)
      .onSnapshot(
        (snap) => {
          const out: QuotationDoc[] = [];
          for (const d of snap.docs) {
            const parsed = QuotationDocSchema.safeParse(d.data());
            if (parsed.success) out.push(parsed.data);
          }
          setRows(out);
          setLoading(false);
        },
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((q) => {
      if (filter !== "all" && q.category !== filter) return false;
      if (!needle) return true;
      return (
        q.quotationNumber.toLowerCase().includes(needle) ||
        q.customer.name.toLowerCase().includes(needle) ||
        q.customer.companyName?.toLowerCase().includes(needle) ||
        false
      );
    });
  }, [rows, filter, query]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.headerWrap}>
        <Searchbar
          placeholder="Search number / customer"
          value={query}
          onChangeText={setQuery}
        />
        <View style={styles.chips}>
          <Chip
            compact
            selected={filter === "all"}
            onPress={() => setFilter("all")}
          >
            All
          </Chip>
          {ALL_SERVICE_CATEGORIES.map((c) => (
            <Chip
              key={c}
              compact
              selected={filter === c}
              onPress={() => setFilter(c)}
            >
              {SERVICE_SHORT_LABEL[c]}
            </Chip>
          ))}
        </View>
      </View>
      <FlatList
        data={filtered}
        keyExtractor={(q) => q.quotationId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>
                {error ??
                  (rows.length === 0
                    ? "Abhi koi quotation nahi hai. + tap karke pehla bana lo."
                    : "Filter / search se koi quotation match nahi hua.")}
              </Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => {
          const preset = SERVICE_PRESETS[item.category];
          return (
            <Card
              style={styles.row}
              onPress={() =>
                nav.navigate("QuotationDetail", {
                  quotationId: item.quotationId,
                })
              }
            >
              <Card.Content>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleMedium">{item.quotationNumber}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {item.customer.name}
                      {item.customer.companyName
                        ? ` · ${item.customer.companyName}`
                        : ""}
                    </Text>
                  </View>
                  <Text style={styles.amount}>
                    {formatINR(item.grandTotal)}
                  </Text>
                </View>
                <View style={styles.chips}>
                  <Chip
                    compact
                    style={{ backgroundColor: preset.color + "22" }}
                    textStyle={{ color: preset.color, fontWeight: "700" }}
                  >
                    {SERVICE_SHORT_LABEL[item.category]}
                  </Chip>
                  <Chip
                    compact
                    style={{
                      backgroundColor:
                        item.docType === "invoice" ? "#dcfce7" : "#e5e7eb",
                    }}
                    textStyle={{
                      color: item.docType === "invoice" ? "#15803d" : "#374151",
                      fontWeight: "700",
                    }}
                  >
                    {item.docType}
                  </Chip>
                  <Chip
                    compact
                    style={{
                      backgroundColor: PAYMENT_BG[item.paymentStatus],
                    }}
                    textStyle={{
                      color: PAYMENT_COLOR[item.paymentStatus],
                      fontWeight: "700",
                    }}
                  >
                    {item.paymentStatus}
                  </Chip>
                  {item.gst?.enabled ? (
                    <Chip compact icon="receipt-text">GST</Chip>
                  ) : null}
                </View>
              </Card.Content>
            </Card>
          );
        }}
      />
      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => nav.navigate("CreateQuotation", {})}
        label="New quotation"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  headerWrap: { padding: 12, gap: 10, paddingBottom: 4 },
  list: { padding: 12, gap: 10, paddingBottom: 96 },
  row: {},
  rowTop: { flexDirection: "row", alignItems: "center" },
  amount: { fontWeight: "700", fontSize: 15 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  muted: { opacity: 0.65 },
  fab: { position: "absolute", right: 16, bottom: 24 },
});
