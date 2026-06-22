import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  Divider,
  HelperText,
  Text,
} from "react-native-paper";
import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  InvoiceDocSchema,
  type InvoiceDoc,
  type OrderStatus,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { RANGE_PRESETS, type RangePresetKey } from "@/lib/reports";
import {
  loadShopBalances,
  type ShopBalanceRow,
} from "@/lib/shopBalanceReport";
import { formatINR, round2 } from "@/lib/money";

/**
 * Shop owner "My Business" dashboard — BLUEPRINT_v2 §18 Module 5.
 *
 * Self-view of the same data the admin sees in ShopBalanceReportScreen,
 * but scoped via Firestore rules to this owner's shop. Three sections:
 *
 *   1. Hero: total business, my commission, pending to platform
 *   2. Status counts: in-transit / at-shop / delivered / paid status
 *   3. Cash trail: balance row (same shape as admin's per-shop card)
 */

const IN_TRANSIT_STATUSES = new Set<OrderStatus>([
  "CREATED",
  "AWAITING_PICKUP",
  "RECEIVED_FROM_SHOP",
  "IN_TRANSIT_TO_PLANT",
  "RECEIVED_AT_PLANT",
  "PROCESSING",
  "READY",
  "DISPATCHED_FROM_PLANT",
  "RECEIVED_FROM_PLANT",
  "IN_TRANSIT_TO_SHOP",
]);
const AT_SHOP_STATUSES = new Set<OrderStatus>([
  "RECEIVED_AT_SHOP",
  "PAYMENT_SETTLED",
]);
const DELIVERED_STATUSES = new Set<OrderStatus>([
  "DELIVERED_TO_CUSTOMER",
  "COMPLETED",
]);

interface Counts {
  inTransit: number;
  atShop: number;
  delivered: number;
  unpaid: number;
  partial: number;
  settled: number;
  outstandingFromCustomers: number;
  /** Cancelled bills in period — shown separately, never in sale/payable. */
  cancelledCount: number;
  cancelledAmount: number;
}

const INVOICE_CAP = 2000;

export function ShopDashboardScreen() {
  const profile = useSession((s) => s.profile);
  const shopId = profile?.shopId;
  const uid = profile?.uid;

  const [rangeKey, setRangeKey] = useState<RangePresetKey>("last30");
  const [balance, setBalance] = useState<ShopBalanceRow | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const range = useMemo(() => {
    const preset = RANGE_PRESETS.find((p) => p.key === rangeKey);
    return preset ? preset.resolve() : {};
  }, [rangeKey]);

  const fetch = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    setError(null);
    try {
      const [bal, invs] = await Promise.all([
        loadShopBalances({
          fromMs: range.fromMs,
          toMs: range.toMs,
          shopId,
          // Shop role MUST scope remittance reads by their own uid; rules
          // deny the bulk query otherwise. Admin call sites skip this.
          fromUid: uid,
        }),
        loadShopInvoices({
          shopId,
          fromMs: range.fromMs,
          toMs: range.toMs,
        }),
      ]);
      setBalance(bal.rows[0] ?? null);
      setCounts(countByStatus(invs.rows));
      setTruncated(bal.truncated || invs.truncated);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBalance(null);
      setCounts(null);
    } finally {
      setLoading(false);
    }
  }, [shopId, uid, range.fromMs, range.toMs]);

  useEffect(() => {
    void fetch();
  }, [fetch]);

  if (!shopId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>
              Aapka account kisi shop se linked nahi hai. Admin se contact karein.
            </Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  const totalAmount = balance?.balance.totalAmount ?? 0;
  const commission = balance?.balance.shopCommission ?? 0;
  const pending = balance?.balance.pendingBalance ?? 0;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {/* Date range */}
      <Card>
        <Card.Title title="Date range" />
        <Card.Content>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {RANGE_PRESETS.map((p) => (
                <Chip
                  key={p.key}
                  selected={rangeKey === p.key}
                  onPress={() => setRangeKey(p.key)}
                  compact
                >
                  {p.label}
                </Chip>
              ))}
            </View>
          </ScrollView>
        </Card.Content>
      </Card>

      {/* Hero */}
      <Card style={styles.heroCard}>
        <Card.Content style={{ gap: 6 }}>
          <Text variant="labelLarge" style={styles.heroLabel}>
            Iss period mein
          </Text>
          <Text variant="headlineMedium" style={styles.heroAmount}>
            {formatINR(totalAmount)}
          </Text>
          <Text variant="bodySmall" style={styles.mutedOnHero}>
            {balance?.invoiceCount ?? 0} invoice
            {(balance?.invoiceCount ?? 0) === 1 ? "" : "s"} ka business
          </Text>
          <View style={styles.heroRow}>
            <Chip compact icon="hand-coin" style={styles.chipCommission}>
              Meri commission {formatINR(commission)}
            </Chip>
            <Chip
              compact
              icon={pending > 0 ? "alert-circle" : "check-circle"}
              style={pending > 0 ? styles.chipPending : styles.chipCleared}
            >
              {pending > 0
                ? `Pending ${formatINR(pending)}`
                : "Sab clear"}
            </Chip>
          </View>
        </Card.Content>
      </Card>

      {truncated ? (
        <HelperText type="info" visible>
          Result set was truncated. Narrow the date range for a complete view.
        </HelperText>
      ) : null}

      {error ? (
        <HelperText type="error" visible>
          {error}
        </HelperText>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : (
        <>
          {/* Order activity */}
          <Card>
            <Card.Title title="Kapde / orders" />
            <Card.Content style={{ gap: 6 }}>
              <Row
                label="In transit / plant pe"
                value={String(counts?.inTransit ?? 0)}
              />
              <Row
                label="Aapke shop pe"
                value={String(counts?.atShop ?? 0)}
              />
              <Row
                label="Delivered"
                value={String(counts?.delivered ?? 0)}
              />
            </Card.Content>
          </Card>

          {/* Customer payment activity */}
          <Card>
            <Card.Title title="Customer payments" />
            <Card.Content style={{ gap: 6 }}>
              <Row label="Settled invoices" value={String(counts?.settled ?? 0)} />
              <Row label="Partial paid" value={String(counts?.partial ?? 0)} />
              <Row label="Unpaid" value={String(counts?.unpaid ?? 0)} />
              <Divider style={{ marginVertical: 4 }} />
              <Row
                label="Customer dues (in period)"
                value={formatINR(counts?.outstandingFromCustomers ?? 0)}
                bold
                emphasis={(counts?.outstandingFromCustomers ?? 0) > 0}
              />
            </Card.Content>
          </Card>

          {/* Cash trail (vs platform) */}
          <Card>
            <Card.Title title="Platform ke saath" />
            <Card.Content style={{ gap: 6 }}>
              <Row
                label="Total bill"
                value={formatINR(totalAmount)}
              />
              <Row
                label="Meri commission"
                value={formatINR(commission)}
              />
              <Divider style={{ marginVertical: 4 }} />
              <Row
                label="Platform ko dena"
                value={formatINR(balance?.balance.platformPayable ?? 0)}
                bold
              />
              <Row
                label="Diya"
                value={formatINR(balance?.balance.receivedByPlatform ?? 0)}
              />
              <Row
                label="Pending"
                value={formatINR(pending)}
                bold
                emphasis={pending > 0}
              />
            </Card.Content>
          </Card>

          {/* Cancelled bills — shown separately, NOT part of any sale or
              platform-payable figure above. */}
          {(counts?.cancelledCount ?? 0) > 0 ? (
            <Card style={styles.cancelledCard}>
              <Card.Title
                title="Cancelled bills"
                titleStyle={styles.cancelledTitle}
              />
              <Card.Content style={{ gap: 6 }}>
                <Row
                  label="Cancelled invoices"
                  value={String(counts?.cancelledCount ?? 0)}
                />
                <Row
                  label="Cancelled amount"
                  value={formatINR(counts?.cancelledAmount ?? 0)}
                />
                <HelperText type="info" visible style={{ paddingHorizontal: 0 }}>
                  Ye amount upar ke sale / total aur platform payable mein
                  shaamil nahi hai.
                </HelperText>
              </Card.Content>
            </Card>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

/* ----- data ----- */

interface ShopInvoicesPage {
  rows: InvoiceDoc[];
  truncated: boolean;
}

async function loadShopInvoices({
  shopId,
  fromMs,
  toMs,
}: {
  shopId: string;
  fromMs?: number;
  toMs?: number;
}): Promise<ShopInvoicesPage> {
  let q: FirebaseFirestoreTypes.Query = firestore()
    .collection("invoices")
    .where("shopId", "==", shopId);
  if (fromMs !== undefined) q = q.where("createdAt", ">=", fromMs);
  if (toMs !== undefined) q = q.where("createdAt", "<=", toMs);
  q = q.orderBy("createdAt", "desc").limit(INVOICE_CAP);

  const snap = await q.get();
  const rows: InvoiceDoc[] = [];
  for (const d of snap.docs) {
    const parsed = InvoiceDocSchema.safeParse(d.data());
    if (parsed.success) rows.push(parsed.data);
  }
  return { rows, truncated: snap.size === INVOICE_CAP };
}

function countByStatus(invs: InvoiceDoc[]): Counts {
  const c: Counts = {
    inTransit: 0,
    atShop: 0,
    delivered: 0,
    unpaid: 0,
    partial: 0,
    settled: 0,
    outstandingFromCustomers: 0,
    cancelledCount: 0,
    cancelledAmount: 0,
  };
  for (const inv of invs) {
    // Cancelled bills are voided — kept OUT of every sale/payable figure.
    // We tally them separately so the shop can still see what was cancelled.
    if (inv.status === "CANCELLED") {
      c.cancelledCount += 1;
      c.cancelledAmount += inv.totalAmount;
      continue;
    }
    if (IN_TRANSIT_STATUSES.has(inv.status)) c.inTransit += 1;
    else if (AT_SHOP_STATUSES.has(inv.status)) c.atShop += 1;
    else if (DELIVERED_STATUSES.has(inv.status)) c.delivered += 1;

    if (inv.paymentStatus === "unpaid") c.unpaid += 1;
    else if (inv.paymentStatus === "partial") c.partial += 1;
    else if (inv.paymentStatus === "settled") c.settled += 1;

    // Customer dues = money owed for orders the customer has ALREADY
    // received (deliver-first udhaar) or that were closed with a balance.
    // Work still in transit / at the plant / at the shop isn't a due yet —
    // under deliver-first amountPaid stays 0 until delivery, so counting
    // those would massively overstate real dues.
    if (DELIVERED_STATUSES.has(inv.status)) {
      c.outstandingFromCustomers += Math.max(0, inv.totalAmount - inv.amountPaid);
    }
  }
  c.outstandingFromCustomers = round2(c.outstandingFromCustomers);
  c.cancelledAmount = round2(c.cancelledAmount);
  return c;
}

function Row({
  label,
  value,
  bold,
  emphasis,
}: {
  label: string;
  value: string;
  bold?: boolean;
  emphasis?: boolean;
}) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text
        style={[
          { flex: 1, textAlign: "right" },
          bold ? { fontWeight: "700" } : null,
          emphasis ? { color: "#A05A00" } : null,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  heroCard: { backgroundColor: "#1E88E5" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  heroRow: { flexDirection: "row", gap: 8, marginTop: 8, flexWrap: "wrap" },
  mutedOnHero: { color: "#E3F2FD", opacity: 0.85 },
  chipCommission: { backgroundColor: "#0d47a1" },
  chipPending: { backgroundColor: "#FFEDDA" },
  chipCleared: { backgroundColor: "#E1F5E5" },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 200, opacity: 0.7 },
  cancelledCard: { backgroundColor: "#FDECEA" },
  cancelledTitle: { color: "#B71C1C" },
});
