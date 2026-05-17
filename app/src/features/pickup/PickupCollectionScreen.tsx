import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import { InvoiceDocSchema, type InvoiceDoc } from "@laundry/shared";
import { useSession } from "@/store/session";
import { formatINR, round2 } from "@/lib/money";
import type { PickupStackParamList } from "@/navigation/PickupStack";

type Nav = NativeStackNavigationProp<PickupStackParamList, "Collection">;

/**
 * Pickup-boy cash ledger — "Aaj kitna lena hai" view.
 *
 * Three sections:
 *   1. Cash on hand          — Σ received from shops − Σ deposited at plant
 *   2. Aaj kitna mila        — today's shop→pickup remittances, grouped by shop
 *   3. Pending shops se      — invoices assigned to me, eligible state, with
 *                              cash collected, NOT yet remitted to me, grouped
 *                              by shopId.
 *
 * Read-only screen. Recording deposits at the plant is Slice D.
 */

const ELIGIBLE_STATUSES = new Set<InvoiceDoc["status"]>([
  "RECEIVED_AT_SHOP",
  "PAYMENT_SETTLED",
  "DELIVERED_TO_CUSTOMER",
  "COMPLETED",
]);

interface ReceivedRow {
  remittanceId: string;
  fromUid: string;
  fromName?: string;
  shopId?: string;
  shopName?: string;
  amount: number;
  shortfall?: number;
  invoiceIds: string[];
  at: number;
}

interface DepositedRow {
  remittanceId: string;
  amount: number;
  at: number;
}

interface PendingGroup {
  shopId: string;
  shopName: string;
  count: number;
  expected: number;
}

export function PickupCollectionScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);
  const uid = profile?.uid;

  const [received, setReceived] = useState<ReceivedRow[]>([]);
  const [deposited, setDeposited] = useState<DepositedRow[]>([]);
  const [pendingInvoices, setPendingInvoices] = useState<InvoiceDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  /* -------- received (shop → pickup, toUid == me) -------- */
  useEffect(() => {
    if (!uid) return;
    const unsub = firestore()
      .collection("remittances")
      .where("toUid", "==", uid)
      .onSnapshot(
        (snap) => {
          const rows: ReceivedRow[] = [];
          for (const d of snap.docs) {
            const v = d.data();
            if (v.toRole !== "pickup") continue;
            if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
            rows.push({
              remittanceId: d.id,
              fromUid: typeof v.fromUid === "string" ? v.fromUid : "",
              fromName: typeof v.fromName === "string" ? v.fromName : undefined,
              shopId: typeof v.shopId === "string" ? v.shopId : undefined,
              shopName: typeof v.shopName === "string" ? v.shopName : undefined,
              amount: v.amount,
              shortfall: typeof v.shortfall === "number" ? v.shortfall : undefined,
              invoiceIds: Array.isArray(v.appliesTo?.invoiceIds)
                ? v.appliesTo.invoiceIds.filter((x: unknown): x is string => typeof x === "string")
                : [],
              at: v.at,
            });
          }
          rows.sort((a, b) => b.at - a.at);
          setReceived(rows);
        },
        (e) => setErr(e.message),
      );
    return unsub;
  }, [uid]);

  /* -------- deposited (pickup → platform, fromUid == me) -------- */
  useEffect(() => {
    if (!uid) return;
    const unsub = firestore()
      .collection("remittances")
      .where("fromUid", "==", uid)
      .onSnapshot(
        (snap) => {
          const rows: DepositedRow[] = [];
          for (const d of snap.docs) {
            const v = d.data();
            if (v.toRole !== "platform") continue;
            if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
            rows.push({ remittanceId: d.id, amount: v.amount, at: v.at });
          }
          setDeposited(rows);
        },
        () => setDeposited([]),
      );
    return unsub;
  }, [uid]);

  /* -------- candidate invoices (assigned to me) -------- */
  useEffect(() => {
    if (!uid) return;
    const unsub = firestore()
      .collection("invoices")
      .where("assignedPickupBoyUid", "==", uid)
      .orderBy("createdAt", "desc")
      .onSnapshot(
        (snap) => {
          setPendingInvoices(
            snap.docs
              .map((d) => InvoiceDocSchema.safeParse(d.data()))
              .filter((p): p is { success: true; data: InvoiceDoc } => p.success)
              .map((p) => p.data),
          );
          setLoading(false);
        },
        (e) => {
          setErr(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, [uid]);

  /* -------- derived: cash on hand & today's slices -------- */
  const totals = useMemo(() => {
    const todayStart = startOfToday();
    const totalReceived = round2(received.reduce((s, r) => s + r.amount, 0));
    const totalDeposited = round2(deposited.reduce((s, r) => s + r.amount, 0));
    const todayReceived = round2(
      received.filter((r) => r.at >= todayStart).reduce((s, r) => s + r.amount, 0),
    );
    const todayDeposited = round2(
      deposited.filter((r) => r.at >= todayStart).reduce((s, r) => s + r.amount, 0),
    );
    return {
      cashOnHand: round2(totalReceived - totalDeposited),
      todayReceived,
      todayDeposited,
      totalReceived,
      totalDeposited,
    };
  }, [received, deposited]);

  /* -------- derived: today's received grouped by shop -------- */
  const receivedTodayByShop = useMemo(() => {
    const todayStart = startOfToday();
    const groups = new Map<string, { label: string; amount: number; count: number; shortfall: number }>();
    for (const r of received) {
      if (r.at < todayStart) continue;
      const key = r.shopId ?? r.fromUid ?? "unknown";
      const label = r.shopName ?? r.fromName ?? key.slice(0, 6);
      const cur = groups.get(key) ?? { label, amount: 0, count: 0, shortfall: 0 };
      cur.amount = round2(cur.amount + r.amount);
      cur.count += 1;
      cur.shortfall = round2(cur.shortfall + (r.shortfall ?? 0));
      groups.set(key, cur);
    }
    return Array.from(groups.entries()).map(([key, v]) => ({ key, ...v }));
  }, [received]);

  /* -------- derived: pending shops (invoices not yet remitted to me) -------- */
  const pendingByShop = useMemo<PendingGroup[]>(() => {
    const remittedInvoiceIds = new Set<string>();
    for (const r of received) {
      for (const id of r.invoiceIds) remittedInvoiceIds.add(id);
    }
    const groups = new Map<string, { shopName: string; count: number; expected: number }>();
    for (const inv of pendingInvoices) {
      if (!ELIGIBLE_STATUSES.has(inv.status)) continue;
      if (inv.amountPaid <= 0) continue;
      if (remittedInvoiceIds.has(inv.invoiceId)) continue;
      const platformPayable = round2(inv.totalAmount - inv.commissionAmount);
      if (platformPayable <= 0) continue;
      const cur = groups.get(inv.shopId) ?? {
        shopName: inv.shopName,
        count: 0,
        expected: 0,
      };
      cur.count += 1;
      cur.expected = round2(cur.expected + platformPayable);
      groups.set(inv.shopId, cur);
    }
    return Array.from(groups.entries())
      .map(([shopId, v]) => ({ shopId, ...v }))
      .sort((a, b) => b.expected - a.expected);
  }, [pendingInvoices, received]);

  if (!uid) {
    return (
      <View style={styles.center}>
        <Text>Login required.</Text>
      </View>
    );
  }
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      {err ? (
        <Card>
          <Card.Content>
            <Text style={{ color: "#B00020" }}>{err}</Text>
          </Card.Content>
        </Card>
      ) : null}

      {/* Cash on hand hero */}
      <Card style={styles.heroCard}>
        <Card.Content style={{ gap: 6 }}>
          <Text variant="labelLarge" style={styles.heroLabel}>
            Cash on hand
          </Text>
          <Text variant="displaySmall" style={styles.heroAmount}>
            {formatINR(totals.cashOnHand)}
          </Text>
          <View style={styles.heroRow}>
            <Chip compact icon="arrow-down-bold" style={styles.chipReceived}>
              Aaj mila {formatINR(totals.todayReceived)}
            </Chip>
            <Chip compact icon="arrow-up-bold" style={styles.chipDeposited}>
              Aaj jama {formatINR(totals.todayDeposited)}
            </Chip>
          </View>
          <Text variant="bodySmall" style={styles.mutedOnHero}>
            Lifetime · received {formatINR(totals.totalReceived)} ·
            deposited {formatINR(totals.totalDeposited)}
          </Text>
          {totals.cashOnHand > 0 ? (
            <Button
              mode="contained-tonal"
              icon="bank-transfer-in"
              onPress={() => nav.navigate("DepositAtPlant")}
              style={{ marginTop: 8 }}
            >
              Plant pe jama karein
            </Button>
          ) : null}
        </Card.Content>
      </Card>

      {/* Aaj kitna mila */}
      <Card>
        <Card.Title
          title="Aaj kitna mila"
          subtitle={`${receivedTodayByShop.length} shop(s)`}
        />
        <Card.Content style={{ gap: 4 }}>
          {receivedTodayByShop.length === 0 ? (
            <Text variant="bodySmall" style={styles.muted}>
              Aaj abhi tak kisi shop se cash nahi mila.
            </Text>
          ) : (
            receivedTodayByShop.map((g, idx) => (
              <View key={g.key}>
                {idx > 0 ? <Divider /> : null}
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleSmall">{g.label}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {g.count} hand-over{g.count > 1 ? "s" : ""}
                      {g.shortfall > 0
                        ? ` · ${formatINR(g.shortfall)} shortfall declared`
                        : ""}
                    </Text>
                  </View>
                  <Text style={styles.amountCol}>{formatINR(g.amount)}</Text>
                </View>
              </View>
            ))
          )}
        </Card.Content>
      </Card>

      {/* Pending shops se */}
      <Card>
        <Card.Title
          title="Pending shops se"
          subtitle={
            pendingByShop.length === 0
              ? "Sab clear"
              : `${pendingByShop.length} shop(s) baaki`
          }
        />
        <Card.Content style={{ gap: 4 }}>
          {pendingByShop.length === 0 ? (
            <Text variant="bodySmall" style={styles.muted}>
              Aap ke assigned invoices mein abhi kuch pending nahi hai.
            </Text>
          ) : (
            pendingByShop.map((g, idx) => (
              <View key={g.shopId}>
                {idx > 0 ? <Divider /> : null}
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleSmall">{g.shopName}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {g.count} invoice{g.count > 1 ? "s" : ""} ready to collect
                    </Text>
                  </View>
                  <Text style={[styles.amountCol, styles.pending]}>
                    {formatINR(g.expected)}
                  </Text>
                </View>
              </View>
            ))
          )}
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  heroCard: { backgroundColor: "#1E88E5" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  heroRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  chipReceived: { backgroundColor: "#0d47a1" },
  chipDeposited: { backgroundColor: "#0d47a1" },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  pending: { color: "#A05A00" },
  muted: { opacity: 0.65 },
  mutedOnHero: { opacity: 0.85, color: "#E3F2FD" },
});
