import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  HelperText,
  Text,
} from "react-native-paper";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import firestore from "@react-native-firebase/firestore";
import {
  computeCashierBalance,
  EmployeeDocSchema,
  type EmployeeDoc,
} from "@laundry/shared";
import { useSession } from "@/store/session";
import { RANGE_PRESETS, type RangePresetKey } from "@/lib/reports";
import { formatINR, round2 } from "@/lib/money";
import type { PlantStackParamList } from "@/navigation/PlantStack";

type Nav = NativeStackNavigationProp<PlantStackParamList, "CashReceived">;

/**
 * Plant manager / supervisor's "Cash received" view (Module 7 + cashier
 * extension).
 *
 * Tracks every remittance whose `plantId == myPlant`:
 *   - pickup → platform      (direct deposit at plant)
 *   - pickup → cashier       (with a designated plant_cashier)
 *   - cashier → platform     (cashier hands collected cash over to plant)
 *
 * Layout:
 *   - Hero: "Cash settled at plant" = Σ pickup→platform + Σ cashier→platform
 *     (i.e. cash physically owned by the plant right now, in window).
 *   - Hero secondary: "With cashiers" = Σ pickup→cashier − Σ cashier→platform
 *     (cash still in cashiers' hands, not yet settled).
 *   - Pickup-boy breakdown (existing) — only direct pickup→platform deposits.
 *   - Cashier breakdown (new) — per-cashier received vs settled vs balance,
 *     with a "Receive settlement" button that opens CashierSettlement.
 *   - Recent deposits list (existing, now flagged by recipient).
 */

interface DepositRow {
  remittanceId: string;
  fromUid: string;
  fromName?: string;
  amount: number;
  shortfall?: number;
  at: number;
  invoiceCount: number;
  /** "platform" | "cashier" — who actually received this deposit. */
  toRole: "platform" | "cashier";
  cashierEmployeeId?: string;
  cashierName?: string;
}

interface SettlementRow {
  remittanceId: string;
  cashierEmployeeId: string;
  cashierName: string;
  amount: number;
  at: number;
}

interface PickupGroup {
  fromUid: string;
  label: string;
  amount: number;
  count: number;
  shortfall: number;
}

interface CashierGroup {
  cashierEmployeeId: string;
  cashierName: string;
  receivedFromPickups: number;
  settledToPlant: number;
  balance: number;
  receivedCount: number;
  settledCount: number;
}

export function PlantCashReceivedScreen() {
  const nav = useNavigation<Nav>();
  const profile = useSession((s) => s.profile);
  const plantId = profile?.plantId;

  const [rangeKey, setRangeKey] = useState<RangePresetKey>("today");
  const [deposits, setDeposits] = useState<DepositRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [knownCashiers, setKnownCashiers] = useState<EmployeeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const range = useMemo(() => {
    const preset = RANGE_PRESETS.find((p) => p.key === rangeKey);
    return preset ? preset.resolve() : {};
  }, [rangeKey]);

  /* All remittances for this plant — split into deposit / settlement rows
   * inside the snapshot handler so totals stay consistent even if the
   * stream re-emits mid-frame. */
  useEffect(() => {
    if (!plantId) return;
    setLoading(true);
    const unsub = firestore()
      .collection("remittances")
      .where("plantId", "==", plantId)
      .orderBy("at", "desc")
      .limit(1000)
      .onSnapshot(
        (snap) => {
          const dep: DepositRow[] = [];
          const set: SettlementRow[] = [];
          for (const d of snap.docs) {
            const v = d.data();
            if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
            if (range.fromMs !== undefined && v.at < range.fromMs) continue;
            if (range.toMs !== undefined && v.at > range.toMs) continue;
            const ids = Array.isArray(v.appliesTo?.invoiceIds)
              ? v.appliesTo.invoiceIds.filter(
                  (x: unknown): x is string => typeof x === "string",
                )
              : [];
            if (v.fromRole === "pickup" && v.toRole === "platform") {
              dep.push({
                remittanceId: d.id,
                fromUid: typeof v.fromUid === "string" ? v.fromUid : "",
                fromName: typeof v.fromName === "string" ? v.fromName : undefined,
                amount: v.amount,
                shortfall: typeof v.shortfall === "number" ? v.shortfall : undefined,
                at: v.at,
                invoiceCount: ids.length,
                toRole: "platform",
              });
            } else if (v.fromRole === "pickup" && v.toRole === "cashier") {
              dep.push({
                remittanceId: d.id,
                fromUid: typeof v.fromUid === "string" ? v.fromUid : "",
                fromName: typeof v.fromName === "string" ? v.fromName : undefined,
                amount: v.amount,
                shortfall: typeof v.shortfall === "number" ? v.shortfall : undefined,
                at: v.at,
                invoiceCount: ids.length,
                toRole: "cashier",
                cashierEmployeeId:
                  typeof v.cashierEmployeeId === "string"
                    ? v.cashierEmployeeId
                    : undefined,
                cashierName:
                  typeof v.cashierName === "string" ? v.cashierName : undefined,
              });
            } else if (v.fromRole === "cashier" && v.toRole === "platform") {
              if (
                typeof v.cashierEmployeeId === "string" &&
                typeof v.cashierName === "string"
              ) {
                set.push({
                  remittanceId: d.id,
                  cashierEmployeeId: v.cashierEmployeeId,
                  cashierName: v.cashierName,
                  amount: v.amount,
                  at: v.at,
                });
              }
            }
          }
          setDeposits(dep);
          setSettlements(set);
          setLoading(false);
        },
        (e) => {
          setErr(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, [plantId, range.fromMs, range.toMs]);

  /* All cashiers ever assigned to this plant — we display rows for every
   * known cashier (even ones with zero activity in the window) so the
   * "Receive settlement" button is reachable for cashiers who simply
   * haven't had activity yet today. */
  useEffect(() => {
    if (!plantId) return;
    const unsub = firestore()
      .collection("employees")
      .where("role", "==", "plant_cashier")
      .where("plantId", "==", plantId)
      .onSnapshot(
        (snap) =>
          setKnownCashiers(
            snap.docs
              .map((d) => EmployeeDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : [])),
          ),
        () => setKnownCashiers([]),
      );
    return unsub;
  }, [plantId]);

  const directDeposits = useMemo(
    () => deposits.filter((d) => d.toRole === "platform"),
    [deposits],
  );

  const cashierDeposits = useMemo(
    () => deposits.filter((d) => d.toRole === "cashier"),
    [deposits],
  );

  const totals = useMemo(() => {
    const directAmount = round2(directDeposits.reduce((s, r) => s + r.amount, 0));
    const settledAmount = round2(
      settlements.reduce((s, r) => s + r.amount, 0),
    );
    const platformOwned = round2(directAmount + settledAmount);

    const cashierReceived = round2(
      cashierDeposits.reduce((s, r) => s + r.amount, 0),
    );
    const withCashiers = round2(cashierReceived - settledAmount);

    const totalShortfall = round2(
      deposits.reduce((s, r) => s + (r.shortfall ?? 0), 0),
    );
    return {
      platformOwned,
      withCashiers,
      directAmount,
      settledAmount,
      cashierReceived,
      totalShortfall,
      directCount: directDeposits.length,
      cashierCount: cashierDeposits.length,
      settlementCount: settlements.length,
    };
  }, [directDeposits, cashierDeposits, settlements, deposits]);

  /* Pickup-wise: only direct deposits (matches the pre-cashier semantic of
   * this section so it doesn't double-count with the cashier breakdown). */
  const pickupGroups = useMemo<PickupGroup[]>(() => {
    const m = new Map<string, PickupGroup>();
    for (const r of directDeposits) {
      const key = r.fromUid || "unknown";
      const cur =
        m.get(key) ??
        {
          fromUid: key,
          label: r.fromName ?? key.slice(0, 6),
          amount: 0,
          count: 0,
          shortfall: 0,
        };
      cur.amount = round2(cur.amount + r.amount);
      cur.count += 1;
      cur.shortfall = round2(cur.shortfall + (r.shortfall ?? 0));
      if (!cur.label.startsWith(key.slice(0, 4)) && r.fromName) cur.label = r.fromName;
      m.set(key, cur);
    }
    return Array.from(m.values()).sort((a, b) => b.amount - a.amount);
  }, [directDeposits]);

  const cashierGroups = useMemo<CashierGroup[]>(() => {
    const m = new Map<string, CashierGroup>();
    // Seed with every known cashier so they appear with zero balances
    // even before any activity.
    for (const c of knownCashiers) {
      m.set(c.employeeId, {
        cashierEmployeeId: c.employeeId,
        cashierName: c.name,
        receivedFromPickups: 0,
        settledToPlant: 0,
        balance: 0,
        receivedCount: 0,
        settledCount: 0,
      });
    }
    for (const r of cashierDeposits) {
      if (!r.cashierEmployeeId) continue;
      const cur =
        m.get(r.cashierEmployeeId) ??
        {
          cashierEmployeeId: r.cashierEmployeeId,
          cashierName: r.cashierName ?? "Cashier",
          receivedFromPickups: 0,
          settledToPlant: 0,
          balance: 0,
          receivedCount: 0,
          settledCount: 0,
        };
      cur.receivedFromPickups = round2(cur.receivedFromPickups + r.amount);
      cur.receivedCount += 1;
      m.set(r.cashierEmployeeId, cur);
    }
    for (const s of settlements) {
      const cur =
        m.get(s.cashierEmployeeId) ??
        {
          cashierEmployeeId: s.cashierEmployeeId,
          cashierName: s.cashierName,
          receivedFromPickups: 0,
          settledToPlant: 0,
          balance: 0,
          receivedCount: 0,
          settledCount: 0,
        };
      cur.settledToPlant = round2(cur.settledToPlant + s.amount);
      cur.settledCount += 1;
      m.set(s.cashierEmployeeId, cur);
    }
    return Array.from(m.values())
      .map((g) => ({
        ...g,
        balance: computeCashierBalance({
          receivedIn: g.receivedFromPickups,
          settledOut: g.settledToPlant,
        }),
      }))
      .sort((a, b) => b.balance - a.balance);
  }, [cashierDeposits, settlements, knownCashiers]);

  if (!plantId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>
              Aapka account kisi plant se linked nahi hai. Admin se contact karein.
            </Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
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

      <Card style={styles.heroCard}>
        <Card.Content style={{ gap: 4 }}>
          <Text variant="labelLarge" style={styles.heroLabel}>
            Plant ke paas
          </Text>
          <Text variant="displaySmall" style={styles.heroAmount}>
            {formatINR(totals.platformOwned)}
          </Text>
          <Text variant="bodySmall" style={styles.heroSub}>
            {totals.directCount} direct deposit
            {totals.directCount === 1 ? "" : "s"} (
            {formatINR(totals.directAmount)})
            {" · "}
            {totals.settlementCount} cashier settlement
            {totals.settlementCount === 1 ? "" : "s"} (
            {formatINR(totals.settledAmount)})
            {totals.totalShortfall > 0
              ? ` · ${formatINR(totals.totalShortfall)} shortfall declared`
              : ""}
          </Text>
        </Card.Content>
      </Card>

      {totals.withCashiers !== 0 || cashierGroups.length > 0 ? (
        <Card style={styles.cashierHero}>
          <Card.Content style={{ gap: 4 }}>
            <Text variant="labelLarge" style={styles.cashierHeroLabel}>
              Cashiers ke paas pending
            </Text>
            <Text variant="headlineMedium" style={styles.cashierHeroAmount}>
              {formatINR(totals.withCashiers)}
            </Text>
            <Text variant="bodySmall" style={styles.cashierHeroSub}>
              Total received from pickup boys{" "}
              {formatINR(totals.cashierReceived)}, settled{" "}
              {formatINR(totals.settledAmount)}.
            </Text>
          </Card.Content>
        </Card>
      ) : null}

      {err ? (
        <HelperText type="error" visible>
          {err}
        </HelperText>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : (
        <>
          <Card>
            <Card.Title
              title="Cashier-wise"
              subtitle={
                cashierGroups.length === 0
                  ? "Is plant pe koi plant_cashier assigned nahi"
                  : `${cashierGroups.length} cashier(s)`
              }
            />
            <Card.Content style={{ gap: 4 }}>
              {cashierGroups.length === 0 ? (
                <Text variant="bodySmall" style={styles.muted}>
                  Admin se boliye ek employee ko "Plant cashier" role me add
                  karne ke liye. Tab pickup boys cashier ko bhi deposit kar
                  paayenge.
                </Text>
              ) : (
                cashierGroups.map((g, idx) => (
                  <View key={g.cashierEmployeeId}>
                    {idx > 0 ? <Divider /> : null}
                    <View style={styles.cashierRow}>
                      <View style={{ flex: 1 }}>
                        <Text variant="titleSmall">{g.cashierName}</Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          Received {formatINR(g.receivedFromPickups)} (
                          {g.receivedCount})
                          {" · "}
                          settled {formatINR(g.settledToPlant)} (
                          {g.settledCount})
                        </Text>
                      </View>
                      <View style={styles.balanceCol}>
                        <Text style={styles.amountCol}>
                          {formatINR(g.balance)}
                        </Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          balance
                        </Text>
                      </View>
                    </View>
                    <Button
                      mode="contained-tonal"
                      icon="cash-plus"
                      onPress={() =>
                        nav.navigate("CashierSettlement", {
                          cashierEmployeeId: g.cashierEmployeeId,
                        })
                      }
                      style={styles.cashierAction}
                      compact
                    >
                      Receive settlement from {g.cashierName}
                    </Button>
                  </View>
                ))
              )}
            </Card.Content>
          </Card>

          <Card>
            <Card.Title
              title="Pickup boy wise (direct)"
              subtitle={
                pickupGroups.length === 0
                  ? "Is range mein koi direct deposit nahi"
                  : `${pickupGroups.length} pickup boy(s)`
              }
            />
            <Card.Content style={{ gap: 4 }}>
              {pickupGroups.length === 0 ? (
                <Text variant="bodySmall" style={styles.muted}>
                  Direct pickup→plant deposits yahan dikhenge. Cashier ke
                  through aaye deposits upar wali list me hain.
                </Text>
              ) : (
                pickupGroups.map((g, idx) => (
                  <View key={g.fromUid}>
                    {idx > 0 ? <Divider /> : null}
                    <View style={styles.row}>
                      <View style={{ flex: 1 }}>
                        <Text variant="titleSmall">{g.label}</Text>
                        <Text variant="bodySmall" style={styles.muted}>
                          {g.count} deposit{g.count === 1 ? "" : "s"}
                          {g.shortfall > 0
                            ? ` · ${formatINR(g.shortfall)} shortfall`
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
        </>
      )}

      {deposits.length > 0 || settlements.length > 0 ? (
        <Card>
          <Card.Title
            title="Recent activity"
            subtitle={`${deposits.length + settlements.length} most-recent`}
          />
          <Card.Content style={{ gap: 4 }}>
            {mergeRecent(deposits, settlements)
              .slice(0, 50)
              .map((entry, idx) => (
                <View key={entry.key}>
                  {idx > 0 ? <Divider /> : null}
                  <View style={styles.row}>
                    <View style={{ flex: 1 }}>
                      <Text variant="titleSmall">{entry.title}</Text>
                      <Text variant="bodySmall" style={styles.muted}>
                        {new Date(entry.at).toLocaleString()} · {entry.tag}
                      </Text>
                    </View>
                    <Text style={styles.amountCol}>{formatINR(entry.amount)}</Text>
                  </View>
                </View>
              ))}
          </Card.Content>
        </Card>
      ) : null}
    </ScrollView>
  );
}

interface RecentEntry {
  key: string;
  title: string;
  amount: number;
  at: number;
  tag: string;
}

function mergeRecent(
  deposits: DepositRow[],
  settlements: SettlementRow[],
): RecentEntry[] {
  const out: RecentEntry[] = [];
  for (const d of deposits) {
    out.push({
      key: `d:${d.remittanceId}`,
      title:
        d.toRole === "cashier"
          ? `${d.fromName ?? "Pickup"} → ${d.cashierName ?? "cashier"}`
          : `${d.fromName ?? "Pickup"} → plant`,
      amount: d.amount,
      at: d.at,
      tag: d.toRole === "cashier" ? "pickup → cashier" : "pickup → plant",
    });
  }
  for (const s of settlements) {
    out.push({
      key: `s:${s.remittanceId}`,
      title: `${s.cashierName} → plant`,
      amount: s.amount,
      at: s.at,
      tag: "cashier → plant",
    });
  }
  out.sort((a, b) => b.at - a.at);
  return out;
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  cashierRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: 8,
  },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  balanceCol: { alignItems: "flex-end" },
  cashierAction: { alignSelf: "flex-start", marginTop: 4, marginBottom: 8 },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  heroCard: { backgroundColor: "#0d7d4e" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  heroSub: { color: "#E3F2FD", opacity: 0.85 },
  cashierHero: { backgroundColor: "#7c2d12" },
  cashierHeroLabel: { color: "#FFEDD5" },
  cashierHeroAmount: { color: "white", fontWeight: "700" },
  cashierHeroSub: { color: "#FFEDD5", opacity: 0.9 },
  muted: { opacity: 0.65 },
});
