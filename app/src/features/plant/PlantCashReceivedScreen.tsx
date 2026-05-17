import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Card,
  Chip,
  Divider,
  HelperText,
  Text,
} from "react-native-paper";
import firestore from "@react-native-firebase/firestore";
import { useSession } from "@/store/session";
import { RANGE_PRESETS, type RangePresetKey } from "@/lib/reports";
import { formatINR, round2 } from "@/lib/money";

/**
 * Plant manager / supervisor's "Cash received" view (Module 7).
 *
 * Mirrors the pickup boy's ledger but from the plant POV:
 *   - Today's / period's deposits from pickup boys (pickup → platform)
 *   - Grouped by pickup boy with totals
 *   - Hero: total cash that landed at this plant in the window
 *
 * Read access broadened in firestore.rules — plant role can read
 * remittances where `plantId == caller().plantId`.
 */

interface DepositRow {
  remittanceId: string;
  fromUid: string;
  fromName?: string;
  amount: number;
  shortfall?: number;
  at: number;
  invoiceCount: number;
}

interface PickupGroup {
  fromUid: string;
  label: string;
  amount: number;
  count: number;
  shortfall: number;
}

export function PlantCashReceivedScreen() {
  const profile = useSession((s) => s.profile);
  const plantId = profile?.plantId;

  const [rangeKey, setRangeKey] = useState<RangePresetKey>("today");
  const [rows, setRows] = useState<DepositRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const range = useMemo(() => {
    const preset = RANGE_PRESETS.find((p) => p.key === rangeKey);
    return preset ? preset.resolve() : {};
  }, [rangeKey]);

  useEffect(() => {
    if (!plantId) return;
    setLoading(true);
    const unsub = firestore()
      .collection("remittances")
      .where("plantId", "==", plantId)
      .orderBy("at", "desc")
      .limit(500)
      .onSnapshot(
        (snap) => {
          const next: DepositRow[] = [];
          for (const d of snap.docs) {
            const v = d.data();
            // Only pickup → platform counts as "cash received at plant"
            if (v.fromRole !== "pickup" || v.toRole !== "platform") continue;
            if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
            // In-window filter (client side keeps the index simple — single
            // composite index on plantId + at).
            if (range.fromMs !== undefined && v.at < range.fromMs) continue;
            if (range.toMs !== undefined && v.at > range.toMs) continue;
            const ids = Array.isArray(v.appliesTo?.invoiceIds)
              ? v.appliesTo.invoiceIds.filter(
                  (x: unknown): x is string => typeof x === "string",
                )
              : [];
            next.push({
              remittanceId: d.id,
              fromUid: typeof v.fromUid === "string" ? v.fromUid : "",
              fromName: typeof v.fromName === "string" ? v.fromName : undefined,
              amount: v.amount,
              shortfall: typeof v.shortfall === "number" ? v.shortfall : undefined,
              at: v.at,
              invoiceCount: ids.length,
            });
          }
          setRows(next);
          setLoading(false);
        },
        (e) => {
          setErr(e.message);
          setLoading(false);
        },
      );
    return unsub;
  }, [plantId, range.fromMs, range.toMs]);

  const totals = useMemo(() => {
    const totalAmount = round2(rows.reduce((s, r) => s + r.amount, 0));
    const totalShortfall = round2(
      rows.reduce((s, r) => s + (r.shortfall ?? 0), 0),
    );
    return { totalAmount, totalShortfall, count: rows.length };
  }, [rows]);

  const grouped = useMemo<PickupGroup[]>(() => {
    const m = new Map<string, PickupGroup>();
    for (const r of rows) {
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
      // Prefer a known name once we see one
      if (!cur.label.startsWith(key.slice(0, 4)) && r.fromName) cur.label = r.fromName;
      m.set(key, cur);
    }
    return Array.from(m.values()).sort((a, b) => b.amount - a.amount);
  }, [rows]);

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
            Plant ko mila
          </Text>
          <Text variant="displaySmall" style={styles.heroAmount}>
            {formatINR(totals.totalAmount)}
          </Text>
          <Text variant="bodySmall" style={styles.heroSub}>
            {totals.count} deposit{totals.count === 1 ? "" : "s"}
            {totals.totalShortfall > 0
              ? ` · ${formatINR(totals.totalShortfall)} shortfall declared`
              : ""}
          </Text>
        </Card.Content>
      </Card>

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
        <Card>
          <Card.Title
            title="Pickup boy wise"
            subtitle={
              grouped.length === 0
                ? "Is range mein koi deposit nahi"
                : `${grouped.length} pickup boy(s)`
            }
          />
          <Card.Content style={{ gap: 4 }}>
            {grouped.length === 0 ? (
              <Text variant="bodySmall" style={styles.muted}>
                Jab pickup boy plant pe cash deposit karenge, yahan dikhega.
              </Text>
            ) : (
              grouped.map((g, idx) => (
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
      )}

      {rows.length > 0 ? (
        <Card>
          <Card.Title
            title="Recent deposits"
            subtitle={`${rows.length} most-recent`}
          />
          <Card.Content style={{ gap: 4 }}>
            {rows.slice(0, 50).map((r, idx) => (
              <View key={r.remittanceId}>
                {idx > 0 ? <Divider /> : null}
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleSmall">
                      {r.fromName ?? r.fromUid.slice(0, 6)}
                    </Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {new Date(r.at).toLocaleString()} · {r.invoiceCount}{" "}
                      invoice{r.invoiceCount === 1 ? "" : "s"}
                      {r.shortfall ? ` · short ${formatINR(r.shortfall)}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.amountCol}>{formatINR(r.amount)}</Text>
                </View>
              </View>
            ))}
          </Card.Content>
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16 },
  row: { flexDirection: "row", alignItems: "center", paddingVertical: 8, gap: 8 },
  amountCol: { fontWeight: "700", minWidth: 100, textAlign: "right" },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  heroCard: { backgroundColor: "#0d7d4e" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  heroSub: { color: "#E3F2FD", opacity: 0.85 },
  muted: { opacity: 0.65 },
});
