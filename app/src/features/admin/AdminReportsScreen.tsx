import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  HelperText,
  Text,
} from "react-native-paper";
import firestore from "@react-native-firebase/firestore";
import {
  OrderStatusSchema,
  PaymentStatusSchema,
  type OrderStatus,
  type PaymentStatus,
  type PlantDoc,
  type ShopDoc,
  PlantDocSchema,
  ShopDocSchema,
} from "@laundry/shared";
import {
  PAGE_SIZE,
  RANGE_PRESETS,
  type RangePresetKey,
  type ReportDimension,
  type ReportRow,
  buildReportQuery,
  parseRow,
  rollupInvoices,
  toCsv,
} from "@/lib/reports";
import { shareInvoiceReportPdf } from "@/lib/shareReport";
import { formatINR } from "@/lib/money";

const ALL_STATUSES = OrderStatusSchema.options;
const ALL_PAYMENT_STATUSES = PaymentStatusSchema.options;

type DimensionKind = "none" | "status" | "paymentStatus" | "shop" | "plant" | "pickup";

interface PickupUserOption {
  uid: string;
  name: string;
}

export function AdminReportsScreen() {
  // ---------- filter state ----------
  const [rangeKey, setRangeKey] = useState<RangePresetKey>("last30");
  const [dimensionKind, setDimensionKind] = useState<DimensionKind>("none");
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | null>(null);
  const [shopId, setShopId] = useState<string | null>(null);
  const [plantId, setPlantId] = useState<string | null>(null);
  const [pickupUid, setPickupUid] = useState<string | null>(null);

  // ---------- pickers data ----------
  const [shops, setShops] = useState<ShopDoc[]>([]);
  const [plants, setPlants] = useState<PlantDoc[]>([]);
  const [pickups, setPickups] = useState<PickupUserOption[]>([]);

  useEffect(() => {
    const unsubShops = firestore()
      .collection("shops")
      .onSnapshot(
        (snap) =>
          setShops(
            snap.docs
              .map((d) => ShopDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : []))
          ),
        () => setShops([])
      );
    const unsubPlants = firestore()
      .collection("plants")
      .onSnapshot(
        (snap) =>
          setPlants(
            snap.docs
              .map((d) => PlantDocSchema.safeParse(d.data()))
              .flatMap((p) => (p.success ? [p.data] : []))
          ),
        () => setPlants([])
      );
    const unsubPickups = firestore()
      .collection("users")
      .where("role", "==", "pickup")
      .onSnapshot(
        (snap) =>
          setPickups(
            snap.docs.flatMap((d) => {
              const data = d.data();
              return typeof data.name === "string"
                ? [{ uid: d.id, name: data.name }]
                : [];
            })
          ),
        () => setPickups([])
      );
    return () => {
      unsubShops();
      unsubPlants();
      unsubPickups();
    };
  }, []);

  // ---------- resolve dimension ----------
  const dimension = useMemo<ReportDimension>(() => {
    switch (dimensionKind) {
      case "status":
        return status ? { kind: "status", status } : { kind: "none" };
      case "paymentStatus":
        return paymentStatus
          ? { kind: "paymentStatus", status: paymentStatus }
          : { kind: "none" };
      case "shop":
        return shopId ? { kind: "shop", shopId } : { kind: "none" };
      case "plant":
        return plantId ? { kind: "plant", plantId } : { kind: "none" };
      case "pickup":
        return pickupUid ? { kind: "pickup", uid: pickupUid } : { kind: "none" };
      case "none":
      default:
        return { kind: "none" };
    }
  }, [dimensionKind, status, paymentStatus, shopId, plantId, pickupUid]);

  const range = useMemo(() => {
    const preset = RANGE_PRESETS.find((p) => p.key === rangeKey);
    return preset ? preset.resolve() : {};
  }, [rangeKey]);

  // ---------- results ----------
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadMoreBusy, setLoadMoreBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const fetchFirst = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const q = buildReportQuery({
        fromMs: range.fromMs,
        toMs: range.toMs,
        dimension,
      });
      const snap = await q.get();
      const next = snap.docs
        .map(parseRow)
        .filter((r): r is ReportRow => r != null);
      setRows(next);
      setHasMore(snap.size === PAGE_SIZE);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setRows([]);
      setHasMore(false);
    } finally {
      setLoading(false);
    }
  }, [dimension, range.fromMs, range.toMs]);

  const fetchMore = useCallback(async () => {
    const last = rows[rows.length - 1];
    if (!last || !hasMore) return;
    setLoadMoreBusy(true);
    setError(null);
    try {
      const q = buildReportQuery(
        { fromMs: range.fromMs, toMs: range.toMs, dimension },
        last.snapshot
      );
      const snap = await q.get();
      const more = snap.docs
        .map(parseRow)
        .filter((r): r is ReportRow => r != null);
      setRows((prev) => [...prev, ...more]);
      setHasMore(snap.size === PAGE_SIZE);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadMoreBusy(false);
    }
  }, [rows, hasMore, dimension, range.fromMs, range.toMs]);

  useEffect(() => {
    void fetchFirst();
  }, [fetchFirst]);

  // Cancelled bills are voided records — they must never inflate sales
  // totals. We keep them visible ONLY when the admin explicitly filters by
  // Status = CANCELLED (that view doubles as the "cancelled invoices"
  // report). In every other view they're dropped from totals, list & export.
  const includeCancelled =
    dimension.kind === "status" && dimension.status === "CANCELLED";
  const effectiveRows = useMemo(
    () =>
      includeCancelled
        ? rows
        : rows.filter((r) => r.invoice.status !== "CANCELLED"),
    [rows, includeCancelled]
  );

  const rollup = useMemo(() => rollupInvoices(effectiveRows), [effectiveRows]);

  const reportTitle = includeCancelled
    ? "Cancelled Invoices Report"
    : "Invoice Report";
  const rangeLabel =
    RANGE_PRESETS.find((p) => p.key === rangeKey)?.label ?? "All time";

  const onShareCsv = useCallback(async () => {
    if (effectiveRows.length === 0) return;
    const csv = toCsv(effectiveRows);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await Share.share({
      title: `daninath-invoices-${stamp}.csv`,
      message: csv,
    });
  }, [effectiveRows]);

  const onSharePdf = useCallback(async () => {
    if (effectiveRows.length === 0) return;
    await shareInvoiceReportPdf({
      rows: effectiveRows,
      rollup,
      title: reportTitle,
      rangeLabel,
    });
  }, [effectiveRows, rollup, reportTitle, rangeLabel]);

  // ---------- render ----------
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

      <Card>
        <Card.Title title="Filter by" />
        <Card.Content style={{ gap: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {([
                ["none", "None"],
                ["status", "Status"],
                ["paymentStatus", "Payment"],
                ["shop", "Shop"],
                ["plant", "Plant"],
                ["pickup", "Pickup boy"],
              ] as const).map(([value, label]) => (
                <Chip
                  key={value}
                  selected={dimensionKind === value}
                  onPress={() => setDimensionKind(value)}
                  compact
                >
                  {label}
                </Chip>
              ))}
            </View>
          </ScrollView>

          {dimensionKind === "status" ? (
            <PickerRow
              label="Status"
              options={ALL_STATUSES.map((s) => ({ value: s, label: s }))}
              selectedValue={status}
              onSelect={(v) => setStatus(v as OrderStatus)}
            />
          ) : null}
          {dimensionKind === "paymentStatus" ? (
            <PickerRow
              label="Payment status"
              options={ALL_PAYMENT_STATUSES.map((s) => ({ value: s, label: s }))}
              selectedValue={paymentStatus}
              onSelect={(v) => setPaymentStatus(v as PaymentStatus)}
            />
          ) : null}
          {dimensionKind === "shop" ? (
            <PickerRow
              label="Shop"
              options={shops.map((s) => ({ value: s.shopId, label: s.name }))}
              selectedValue={shopId}
              onSelect={setShopId}
            />
          ) : null}
          {dimensionKind === "plant" ? (
            <PickerRow
              label="Plant"
              options={plants.map((p) => ({ value: p.plantId, label: p.name }))}
              selectedValue={plantId}
              onSelect={setPlantId}
            />
          ) : null}
          {dimensionKind === "pickup" ? (
            <PickerRow
              label="Pickup boy"
              options={pickups.map((u) => ({ value: u.uid, label: u.name }))}
              selectedValue={pickupUid}
              onSelect={setPickupUid}
            />
          ) : null}
        </Card.Content>
      </Card>

      <Card>
        <Card.Title title="Totals" subtitle={`${rollup.count} invoices`} />
        <Card.Content style={{ gap: 6 }}>
          <Row label="Total billed" value={formatINR(rollup.totalAmount)} />
          <Row label="Commission" value={formatINR(rollup.commissionAmount)} />
          <Row label="Net payable" value={formatINR(rollup.netPayable)} bold />
          <Row label="Amount paid" value={formatINR(rollup.amountPaid)} />
          <Row label="Outstanding" value={formatINR(rollup.outstanding)} bold />
        </Card.Content>
      </Card>

      <View style={styles.shareRow}>
        <Button
          mode="contained"
          icon="file-pdf-box"
          onPress={onSharePdf}
          disabled={effectiveRows.length === 0}
          style={{ flex: 1 }}
        >
          Share PDF
        </Button>
        <Button
          mode="contained-tonal"
          icon="file-delimited"
          onPress={onShareCsv}
          disabled={effectiveRows.length === 0}
          style={{ flex: 1 }}
        >
          CSV ({effectiveRows.length})
        </Button>
      </View>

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
        <FlatList
          data={effectiveRows}
          keyExtractor={(r) => r.invoice.invoiceId}
          scrollEnabled={false}
          contentContainerStyle={{ gap: 8 }}
          ListEmptyComponent={
            <Card>
              <Card.Content>
                <Text>No invoices match your filters.</Text>
              </Card.Content>
            </Card>
          }
          renderItem={({ item }) => (
            <Card>
              <Card.Content>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text variant="titleSmall">{item.invoice.invoiceNumber}</Text>
                    <Text variant="bodySmall" style={styles.muted}>
                      {new Date(item.invoice.createdAt).toLocaleDateString()} ·{" "}
                      {item.invoice.shopName}
                    </Text>
                  </View>
                  <Text variant="titleSmall">
                    {formatINR(item.invoice.netPayable)}
                  </Text>
                </View>
                <View style={styles.chipRow}>
                  <Chip compact>{item.invoice.status}</Chip>
                  <Chip compact>{item.invoice.paymentStatus}</Chip>
                </View>
              </Card.Content>
            </Card>
          )}
        />
      )}

      {hasMore ? (
        <Button
          mode="outlined"
          onPress={fetchMore}
          loading={loadMoreBusy}
          disabled={loadMoreBusy}
        >
          Load more ({PAGE_SIZE})
        </Button>
      ) : null}
    </ScrollView>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={[{ flex: 1, textAlign: "right" }, bold ? { fontWeight: "700" } : null]}>
        {value}
      </Text>
    </View>
  );
}

interface PickerRowProps {
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  selectedValue: string | null;
  onSelect: (value: string) => void;
}

function PickerRow({ label, options, selectedValue, onSelect }: PickerRowProps) {
  return (
    <View style={{ gap: 6 }}>
      <Text variant="bodySmall" style={styles.muted}>
        Select {label.toLowerCase()}
      </Text>
      {options.length === 0 ? (
        <Text variant="bodySmall" style={styles.muted}>
          No options available yet.
        </Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.chipRow}>
            {options.map((o) => (
              <Chip
                key={o.value}
                selected={selectedValue === o.value}
                onPress={() => onSelect(o.value)}
                compact
              >
                {o.label}
              </Chip>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 48 },
  center: { alignItems: "center", justifyContent: "center", padding: 24 },
  chipRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  shareRow: { flexDirection: "row", gap: 8 },
  rowTop: { flexDirection: "row", alignItems: "center" },
  kvRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  kvLabel: { width: 130, opacity: 0.7 },
  muted: { opacity: 0.7 },
});
