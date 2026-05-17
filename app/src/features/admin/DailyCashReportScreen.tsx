import React, { useCallback, useEffect, useState } from "react";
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
import {
  loadDailyCashReport,
  type DailyCashReport,
} from "@/lib/dailyCashReport";
import { formatINR } from "@/lib/money";

/**
 * Admin "Daily Cash Report" — BLUEPRINT_v2 §20.
 *
 * Plant-treasury view: cash that actually reached the platform today,
 * minus cash expenses today. Sourced from /remittances + /expenses
 * (no payment-side collection-group needed).
 */

export function DailyCashReportScreen() {
  const [dayMs, setDayMs] = useState<number>(Date.now());
  const [report, setReport] = useState<DailyCashReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const fetch = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const r = await loadDailyCashReport({ dayMs });
      setReport(r);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [dayMs]);

  useEffect(() => {
    void fetch();
  }, [fetch]);

  const dayLabel = new Date(dayMs).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card>
        <Card.Title title="Day" subtitle={dayLabel} />
        <Card.Content>
          <View style={styles.chipRow}>
            <Chip onPress={() => setDayMs(Date.now())} compact>
              Today
            </Chip>
            <Chip onPress={() => setDayMs(Date.now() - 86_400_000)} compact>
              Yesterday
            </Chip>
            <Chip onPress={() => setDayMs(Date.now() - 2 * 86_400_000)} compact>
              2 days ago
            </Chip>
            <Chip onPress={() => setDayMs(Date.now() - 7 * 86_400_000)} compact>
              7 days ago
            </Chip>
          </View>
        </Card.Content>
      </Card>

      {/* Hero net position */}
      {report ? (
        <Card style={[styles.heroCard, report.netCashPosition < 0 ? styles.heroNeg : null]}>
          <Card.Content style={{ gap: 6 }}>
            <Text variant="labelLarge" style={styles.heroLabel}>
              Net cash today
            </Text>
            <Text variant="displaySmall" style={styles.heroAmount}>
              {formatINR(report.netCashPosition)}
            </Text>
            <Text variant="bodySmall" style={styles.mutedOnHero}>
              Inflow {formatINR(report.totalInflow)} − Outflow{" "}
              {formatINR(report.totalOutflow)}
            </Text>
          </Card.Content>
        </Card>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" />
        </View>
      ) : null}

      {err ? (
        <HelperText type="error" visible>
          {err}
        </HelperText>
      ) : null}

      {report ? (
        <>
          {/* Inflow detail */}
          <Card>
            <Card.Title
              title="Cash inflow"
              subtitle="Platform-treasury kya mila"
            />
            <Card.Content style={{ gap: 6 }}>
              <Row
                label="Pickup boy deposits"
                value={formatINR(report.pickupDepositInflow)}
              />
              <Row
                label="Shop direct (bank/admin visit)"
                value={formatINR(report.shopDirectInflow)}
              />
              <Divider style={{ marginVertical: 4 }} />
              <Row
                label="Total inflow"
                value={formatINR(report.totalInflow)}
                bold
              />
              <Text variant="bodySmall" style={styles.muted}>
                ({report.remittanceDocsRead} remittance docs read)
              </Text>
            </Card.Content>
          </Card>

          {/* In-transit info card */}
          {report.pickupHoldingsToday !== 0 ? (
            <Card>
              <Card.Title
                title="Pickup boys still holding"
                subtitle="Aaj shops se cash mila but plant pe nahi pahuncha"
              />
              <Card.Content>
                <Row
                  label="In transit"
                  value={formatINR(report.pickupHoldingsToday)}
                  bold
                  emphasis
                />
                <Text variant="bodySmall" style={styles.muted}>
                  Calculation: shop→pickup today − pickup→platform today.
                  Already netted in net cash once it lands.
                </Text>
              </Card.Content>
            </Card>
          ) : null}

          {/* Expenses by category */}
          <Card>
            <Card.Title
              title="Cash expenses"
              subtitle={
                report.expensesByCategory.length === 0
                  ? "Koi expense nahi"
                  : `${report.expenseDocsRead} expense doc(s) (cash only)`
              }
            />
            <Card.Content style={{ gap: 6 }}>
              {report.expensesByCategory.length === 0 ? (
                <Text variant="bodySmall" style={styles.muted}>
                  No cash expenses recorded today.
                </Text>
              ) : (
                <>
                  {report.expensesByCategory.map((e) => (
                    <Row
                      key={e.category}
                      label={`${capitalize(e.category)} (×${e.count})`}
                      value={formatINR(e.amount)}
                    />
                  ))}
                  <Divider style={{ marginVertical: 4 }} />
                  <Row
                    label="Total outflow"
                    value={formatINR(report.totalOutflow)}
                    bold
                  />
                </>
              )}
            </Card.Content>
          </Card>

          {report.truncated ? (
            <HelperText type="info" visible>
              Result set was truncated. Numbers may be partial — split the
              day across smaller windows if needed.
            </HelperText>
          ) : null}

          <Button mode="outlined" icon="refresh" onPress={fetch} disabled={loading}>
            Refresh
          </Button>
        </>
      ) : null}
    </ScrollView>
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

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 200, opacity: 0.7 },
  heroCard: { backgroundColor: "#0d7d4e" },
  heroNeg: { backgroundColor: "#B23A3A" },
  heroLabel: { color: "#E3F2FD" },
  heroAmount: { color: "white", fontWeight: "700" },
  mutedOnHero: { opacity: 0.85, color: "#E3F2FD" },
  muted: { opacity: 0.65 },
});
