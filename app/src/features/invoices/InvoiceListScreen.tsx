import React, { useEffect, useMemo, useState } from "react";
import { FlatList, ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  FAB,
  Text,
} from "react-native-paper";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import { OrderStatusSchema, PaymentStatusSchema, type OrderStatus, type PaymentStatus } from "@laundry/shared";
import { useSession } from "@/store/session";
import { formatINR } from "@/lib/money";

interface InvoiceRow {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  totalAmount: number;
  amountPaid: number;
  createdAt: number;
  shopName: string;
}

interface Props {
  /**
   * Optional FAB action — only the shop list shows a "New invoice" button.
   * Other roles see an empty floating area.
   */
  onCreate?: () => void;
  onOpenDetail: (invoiceId: string) => void;
  /** Optional title for empty state copy. */
  emptyHint?: string;
}

const STATUS_COLOR: Record<OrderStatus, string> = {
  CREATED: "#455A64",
  AWAITING_PICKUP: "#1565C0",
  RECEIVED_FROM_SHOP: "#1976D2",
  IN_TRANSIT_TO_PLANT: "#0288D1",
  RECEIVED_AT_PLANT: "#00838F",
  PROCESSING: "#00695C",
  READY: "#2E7D32",
  DISPATCHED_FROM_PLANT: "#558B2F",
  RECEIVED_FROM_PLANT: "#827717",
  IN_TRANSIT_TO_SHOP: "#9E9D24",
  RECEIVED_AT_SHOP: "#EF6C00",
  PAYMENT_SETTLED: "#6A1B9A",
  DELIVERED_TO_CUSTOMER: "#283593",
  COMPLETED: "#1B5E20",
  CANCELLED: "#B71C1C",
};

type PayFilter = "all" | "unpaid" | "partial" | "settled";

const PAY_FILTERS: ReadonlyArray<{ key: PayFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "unpaid", label: "Unpaid" },
  { key: "partial", label: "Partial" },
  { key: "settled", label: "Paid" },
];

export function InvoiceListScreen({ onCreate, onOpenDetail, emptyHint }: Props) {
  const profile = useSession((s) => s.profile);
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payFilter, setPayFilter] = useState<PayFilter>("all");

  // Per-payment-status counts. Cancelled bills are voided, so they're
  // excluded from the unpaid/partial/paid tallies (they only appear under
  // "All", struck-through) — a cancelled bill is not money owed.
  const counts = useMemo(() => {
    const c = { all: rows.length, unpaid: 0, partial: 0, settled: 0 };
    for (const r of rows) {
      if (r.status === "CANCELLED") continue;
      if (r.paymentStatus === "unpaid") c.unpaid += 1;
      else if (r.paymentStatus === "partial") c.partial += 1;
      else if (r.paymentStatus === "settled") c.settled += 1;
    }
    return c;
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (payFilter === "all") return rows;
    return rows.filter(
      (r) => r.status !== "CANCELLED" && r.paymentStatus === payFilter
    );
  }, [rows, payFilter]);

  useEffect(() => {
    if (!profile) return;
    const q = buildQuery(profile.role, profile.shopId, profile.plantId, profile.uid);
    if (!q) {
      setError("Your account is missing the scope required to list invoices.");
      setLoading(false);
      return;
    }
    const unsub = q.onSnapshot(
      (snap) => {
        setRows(snap.docs.map(toRow).filter((r): r is InvoiceRow => r != null));
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );
    return unsub;
  }, [profile]);

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <View style={styles.filterBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.filterRow}>
            {PAY_FILTERS.map((f) => (
              <Chip
                key={f.key}
                compact
                selected={payFilter === f.key}
                showSelectedCheck={false}
                onPress={() => setPayFilter(f.key)}
                style={payFilter === f.key ? styles.chipActive : undefined}
              >
                {f.label} ({counts[f.key]})
              </Chip>
            ))}
          </View>
        </ScrollView>
      </View>
      <FlatList
        data={visibleRows}
        keyExtractor={(r) => r.invoiceId}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Card>
            <Card.Content>
              <Text>
                {error ??
                  (payFilter === "all"
                    ? emptyHint ?? "No invoices yet."
                    : `No ${payFilter === "settled" ? "paid" : payFilter} invoices.`)}
              </Text>
            </Card.Content>
          </Card>
        }
        renderItem={({ item }) => (
          <Card style={styles.row} onPress={() => onOpenDetail(item.invoiceId)}>
            <Card.Content>
              <View style={styles.rowTop}>
                <View style={{ flex: 1 }}>
                  <Text variant="titleMedium">{item.invoiceNumber}</Text>
                  <Text variant="bodySmall" style={styles.muted}>
                    {item.customerName}
                  </Text>
                </View>
                <Text
                  variant="titleSmall"
                  style={item.status === "CANCELLED" ? styles.cancelledAmount : undefined}
                >
                  {formatINR(item.totalAmount)}
                </Text>
              </View>
              <View style={styles.chips}>
                <Chip
                  compact
                  style={{ backgroundColor: STATUS_COLOR[item.status] + "22" }}
                  textStyle={{ color: STATUS_COLOR[item.status] }}
                >
                  {item.status}
                </Chip>
                <Chip compact icon={paymentIcon(item.paymentStatus)}>
                  {item.paymentStatus}
                </Chip>
              </View>
            </Card.Content>
          </Card>
        )}
      />
      {onCreate ? (
        <FAB
          icon="plus"
          style={styles.fab}
          onPress={onCreate}
          label="New invoice"
        />
      ) : null}
    </View>
  );
}

function paymentIcon(s: PaymentStatus): string {
  if (s === "settled") return "check-circle-outline";
  if (s === "partial") return "circle-half-full";
  return "alert-circle-outline";
}

function buildQuery(
  role: string,
  shopId: string | undefined,
  plantId: string | undefined,
  uid: string
): FirebaseFirestoreTypes.Query | null {
  const base = firestore().collection("invoices");
  if (role === "admin") {
    return base.orderBy("createdAt", "desc").limit(100);
  }
  if (role === "shop") {
    if (!shopId) return null;
    return base
      .where("shopId", "==", shopId)
      .orderBy("createdAt", "desc")
      .limit(100);
  }
  if (role === "pickup") {
    return base
      .where("assignedPickupBoyUid", "==", uid)
      .orderBy("createdAt", "desc")
      .limit(100);
  }
  if (role === "plant") {
    if (!plantId) return null;
    return base
      .where("assignedPlantId", "==", plantId)
      .orderBy("createdAt", "desc")
      .limit(100);
  }
  return null;
}

function toRow(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): InvoiceRow | null {
  const d = doc.data();
  const status = OrderStatusSchema.safeParse(d.status);
  const paymentStatus = PaymentStatusSchema.safeParse(d.paymentStatus);
  if (!status.success || !paymentStatus.success) return null;
  return {
    invoiceId: doc.id,
    invoiceNumber: typeof d.invoiceNumber === "string" ? d.invoiceNumber : doc.id,
    customerName: typeof d.customerName === "string" ? d.customerName : "—",
    status: status.data,
    paymentStatus: paymentStatus.data,
    totalAmount: typeof d.totalAmount === "number" ? d.totalAmount : 0,
    amountPaid: typeof d.amountPaid === "number" ? d.amountPaid : 0,
    createdAt: typeof d.createdAt === "number" ? d.createdAt : 0,
    shopName: typeof d.shopName === "string" ? d.shopName : "",
  };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  filterBar: { paddingHorizontal: 16, paddingTop: 12 },
  filterRow: { flexDirection: "row", gap: 8 },
  chipActive: { backgroundColor: "#D7E3FF" },
  list: { padding: 16, gap: 12, paddingBottom: 96 },
  row: {},
  rowTop: { flexDirection: "row", alignItems: "center" },
  muted: { opacity: 0.7 },
  cancelledAmount: {
    textDecorationLine: "line-through",
    color: "#B71C1C",
    opacity: 0.7,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  fab: { position: "absolute", right: 16, bottom: 24 },
});
