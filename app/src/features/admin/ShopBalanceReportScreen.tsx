import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, Share, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Divider,
  HelperText,
  Text,
} from "react-native-paper";
import { RANGE_PRESETS, type RangePresetKey } from "@/lib/reports";
import {
  loadShopBalances,
  type ShopBalanceRow,
} from "@/lib/shopBalanceReport";
import { shareShopBalanceReportPdf } from "@/lib/shareReport";
import { formatINR } from "@/lib/money";

/**
 * Admin "Shop Balance Report" — BLUEPRINT_v2 §18 Module 2.
 *
 * Per-shop aggregation of the cash-trail signals:
 *
 *   | Bill   | Commission | Shop ko dena (= bill − commission) | Received | Pending |
 *
 * Rows sorted by Pending DESC (worst offenders surface first).
 */

interface CsvField {
  shopId: string;
  shopLabel: string;
  invoiceCount: number;
  totalAmount: number;
  shopCommission: number;
  platformPayable: number;
  receivedByPlatform: number;
  pendingBalance: number;
}

export function ShopBalanceReportScreen() {
  const [rangeKey, setRangeKey] = useState<RangePresetKey>("last30");

  const [rows, setRows] = useState<ShopBalanceRow[]>([]);
  const [totals, setTotals] = useState<ShopBalanceRow["balance"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [diag, setDiag] = useState<{ inv: number; rem: number }>({ inv: 0, rem: 0 });

  const range = useMemo(() => {
    const preset = RANGE_PRESETS.find((p) => p.key === rangeKey);
    return preset ? preset.resolve() : {};
  }, [rangeKey]);

  const fetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await loadShopBalances({
        fromMs: range.fromMs,
        toMs: range.toMs,
      });
      setRows(result.rows);
      setTotals(result.totals);
      setTruncated(result.truncated);
      setDiag({ inv: result.invoicesRead, rem: result.remittancesRead });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setRows([]);
      setTotals(null);
      setTruncated(false);
    } finally {
      setLoading(false);
    }
  }, [range.fromMs, range.toMs]);

  useEffect(() => {
    void fetch();
  }, [fetch]);

  const rangeLabel = useMemo(
    () => RANGE_PRESETS.find((p) => p.key === rangeKey)?.label ?? "All time",
    [rangeKey],
  );

  const onShareCsv = useCallback(async () => {
    if (rows.length === 0) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const csv = toCsv(
      rows.map(
        (r): CsvField => ({
          shopId: r.shopId,
          shopLabel: r.shopLabel,
          invoiceCount: r.invoiceCount,
          ...r.balance,
        }),
      ),
    );
    await Share.share({
      title: `shop-balances-${stamp}.csv`,
      message: csv,
    });
  }, [rows]);

  const onSharePdf = useCallback(async () => {
    if (rows.length === 0 || !totals) return;
    await shareShopBalanceReportPdf({ rows, totals, rangeLabel });
  }, [rows, totals, rangeLabel]);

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

      {/* Grand totals */}
      <Card>
        <Card.Title
          title="Grand totals"
          subtitle={`${rows.length} shop(s) · ${diag.inv} invoice(s) · ${diag.rem} remittance(s)`}
        />
        <Card.Content style={{ gap: 6 }}>
          {totals ? (
            <>
              <Row label="Total bill" value={formatINR(totals.totalAmount)} />
              <Row
                label="Shop commission"
                value={formatINR(totals.shopCommission)}
              />
              <Row
                label="Platform payable"
                value={formatINR(totals.platformPayable)}
                bold
              />
              <Row label="Received" value={formatINR(totals.receivedByPlatform)} />
              <Row
                label="Pending"
                value={formatINR(totals.pendingBalance)}
                bold
                emphasis={totals.pendingBalance > 0}
              />
            </>
          ) : (
            <Text variant="bodySmall" style={styles.muted}>
              {loading ? "Loading…" : "No data yet."}
            </Text>
          )}
        </Card.Content>
      </Card>

      {truncated ? (
        <HelperText type="info" visible>
          Result set was truncated at the cap. Numbers may be partial — narrow
          the date range for a complete view.
        </HelperText>
      ) : null}

      <View style={styles.shareRow}>
        <Button
          mode="contained"
          icon="file-pdf-box"
          onPress={onSharePdf}
          disabled={rows.length === 0}
          style={{ flex: 1 }}
        >
          Share PDF
        </Button>
        <Button
          mode="contained-tonal"
          icon="file-delimited"
          onPress={onShareCsv}
          disabled={rows.length === 0}
          style={{ flex: 1 }}
        >
          CSV ({rows.length})
        </Button>
      </View>

      {error ? (
        <HelperText type="error" visible>
          {error}
        </HelperText>
      ) : null}

      {/* Per-shop list */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : rows.length === 0 ? (
        <Card>
          <Card.Content>
            <Text>No shop activity in this range.</Text>
          </Card.Content>
        </Card>
      ) : (
        rows.map((row) => <ShopRow key={row.shopId} row={row} />)
      )}
    </ScrollView>
  );
}

function ShopRow({ row }: { row: ShopBalanceRow }) {
  const pending = row.balance.pendingBalance;
  return (
    <Card>
      <Card.Title
        title={row.shopLabel}
        subtitle={`${row.invoiceCount} invoice${row.invoiceCount === 1 ? "" : "s"} · ${row.shopId}`}
        right={() => (
          <View style={{ paddingRight: 16 }}>
            <Chip
              compact
              icon={pending > 0 ? "alert-circle" : "check-circle"}
              style={pending > 0 ? styles.chipPending : styles.chipClear}
            >
              {pending > 0 ? formatINR(pending) : "Cleared"}
            </Chip>
          </View>
        )}
      />
      <Card.Content style={{ gap: 4 }}>
        <Row label="Total bill" value={formatINR(row.balance.totalAmount)} />
        <Row
          label="Shop commission"
          value={formatINR(row.balance.shopCommission)}
        />
        <Divider style={{ marginVertical: 4 }} />
        <Row
          label="Platform payable"
          value={formatINR(row.balance.platformPayable)}
          bold
        />
        <Row
          label="Received"
          value={formatINR(row.balance.receivedByPlatform)}
        />
        <Row
          label="Pending"
          value={formatINR(pending)}
          bold
          emphasis={pending > 0}
        />
      </Card.Content>
    </Card>
  );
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

function toCsv(rows: CsvField[]): string {
  const header = [
    "Shop ID",
    "Shop",
    "Invoices",
    "Total bill",
    "Shop commission",
    "Platform payable",
    "Received",
    "Pending",
  ];
  const lines = [header.map(csvField).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.shopId,
        r.shopLabel,
        r.invoiceCount,
        r.totalAmount.toFixed(2),
        r.shopCommission.toFixed(2),
        r.platformPayable.toFixed(2),
        r.receivedByPlatform.toFixed(2),
        r.pendingBalance.toFixed(2),
      ]
        .map(csvField)
        .join(","),
    );
  }
  return lines.join("\n");
}

function csvField(v: string | number | undefined | null): string {
  if (v === undefined || v === null) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  shareRow: { flexDirection: "row", gap: 8 },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 140, opacity: 0.7 },
  chipPending: { backgroundColor: "#FFEDDA" },
  chipClear: { backgroundColor: "#E1F5E5" },
  muted: { opacity: 0.65 },
});
