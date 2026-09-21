import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FlatList,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from "react-native";
import {
  useNavigation,
  type NavigationProp,
} from "@react-navigation/native";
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
  WINDOW_CAP,
  type ReportDimension,
  type ReportRow,
  buildReportQuery,
  buildWindowQuery,
  parseRow,
  rollupInvoices,
  toCsv,
} from "@/lib/reports";
import { shareInvoiceReportPdf } from "@/lib/shareReport";
import { formatINR } from "@/lib/money";
import { useSession } from "@/store/session";
import { DateRangeCard, initialDateRange, type DateRange } from "./DateRangeCard";

const ALL_STATUSES = OrderStatusSchema.options;
const ALL_PAYMENT_STATUSES = PaymentStatusSchema.options;

type DimensionKind = "none" | "status" | "paymentStatus" | "shop" | "plant" | "pickup";

interface PickupUserOption {
  uid: string;
  name: string;
}

// Both AdminStack and PlantStack register `InvoiceDetail: { invoiceId }`
// with identical params, so a loosely-typed nav is safe here — the screen
// mounts under either stack and drills into the same shared detail view.
type NavAny = NavigationProp<Record<string, object | undefined>>;

export function AdminReportsScreen() {
  const nav = useNavigation<NavAny>();
  // ---------- role-aware scope ----------
  // Screen is shared by admin (unscoped) and plant-manager (hard-scoped
  // to their own plantId). Firestore rules enforce the plant scope
  // server-side (isAssignedPlant); this constant makes it the single
  // source of truth for the client's query construction and UI gating.
  const profile = useSession((s) => s.profile);
  const isPlant = profile?.role === "plant";
  const scopePlantId = isPlant ? profile?.plantId : undefined;
  const [scopePlantName, setScopePlantName] = useState<string | null>(null);
  useEffect(() => {
    if (!scopePlantId) {
      setScopePlantName(null);
      return;
    }
    let cancelled = false;
    firestore()
      .doc(`plants/${scopePlantId}`)
      .get()
      .then((snap) => {
        if (cancelled) return;
        const p = PlantDocSchema.safeParse(snap.data());
        setScopePlantName(p.success ? p.data.name : null);
      })
      .catch(() => {
        if (!cancelled) setScopePlantName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scopePlantId]);

  // ---------- filter state ----------
  const [range, setRange] = useState<DateRange>(() => initialDateRange("last30"));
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

  // ---------- results ----------
  // Two streams intentionally:
  //   `rows`       -> paginated list (first page + Load more), just for scroll perf.
  //   `windowRows` -> whole-period fetch (up to WINDOW_CAP), drives the Totals
  //                   card and PDF/CSV so those sums are for the ENTIRE window,
  //                   not just the paginated slice on screen. Fixes the
  //                   Reports-vs-Shop-balances mismatch where Totals only
  //                   reflected the first 50 rows.
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [windowRows, setWindowRows] = useState<ReportRow[]>([]);
  const [windowTruncated, setWindowTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [windowLoading, setWindowLoading] = useState(false);
  const [loadMoreBusy, setLoadMoreBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  // Plant caller without a plantId (misconfigured account) must NEVER
  // issue an invoice list — rules would 403 and the screen would flash
  // an unhelpful error. Short-circuit fetches until the guard renders.
  const fetchDisabled = isPlant && !scopePlantId;

  const fetchFirst = useCallback(async () => {
    if (fetchDisabled) return;
    setLoading(true);
    setError(null);
    try {
      const q = buildReportQuery({
        fromMs: range.fromMs,
        toMs: range.toMs,
        dimension,
        scopePlantId,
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
  }, [dimension, range.fromMs, range.toMs, scopePlantId, fetchDisabled]);

  const fetchWindow = useCallback(async () => {
    if (fetchDisabled) return;
    setWindowLoading(true);
    try {
      const q = buildWindowQuery({
        fromMs: range.fromMs,
        toMs: range.toMs,
        dimension,
        scopePlantId,
      });
      const snap = await q.get();
      const next = snap.docs
        .map(parseRow)
        .filter((r): r is ReportRow => r != null);
      setWindowRows(next);
      setWindowTruncated(snap.size === WINDOW_CAP);
    } catch (e) {
      // Window fetch failure is non-fatal — the list still renders from
      // fetchFirst. Surface via the same error slot so admin sees it.
      setError(e instanceof Error ? e.message : String(e));
      setWindowRows([]);
      setWindowTruncated(false);
    } finally {
      setWindowLoading(false);
    }
  }, [dimension, range.fromMs, range.toMs, scopePlantId, fetchDisabled]);

  const fetchMore = useCallback(async () => {
    if (fetchDisabled) return;
    const last = rows[rows.length - 1];
    if (!last || !hasMore) return;
    setLoadMoreBusy(true);
    setError(null);
    try {
      const q = buildReportQuery(
        { fromMs: range.fromMs, toMs: range.toMs, dimension, scopePlantId },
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
    // scopePlantId + fetchDisabled must be in deps or Load-more could
    // fire with a stale plantId if the profile ever hot-swaps.
  }, [rows, hasMore, dimension, range.fromMs, range.toMs, scopePlantId, fetchDisabled]);

  useEffect(() => {
    void fetchFirst();
    void fetchWindow();
  }, [fetchFirst, fetchWindow]);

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

  // Full-window equivalent: what the Totals card + PDF/CSV run against.
  const windowEffectiveRows = useMemo(
    () =>
      includeCancelled
        ? windowRows
        : windowRows.filter((r) => r.invoice.status !== "CANCELLED"),
    [windowRows, includeCancelled]
  );

  const rollup = useMemo(
    () => rollupInvoices(windowEffectiveRows),
    [windowEffectiveRows]
  );

  const reportTitle = includeCancelled
    ? "Cancelled Invoices Report"
    : "Invoice Report";
  const rangeLabel = range.label;

  // Plant-scope suffix woven into export filename + PDF subtitle so a
  // plant manager's forwarded artifact is never mistaken for org-wide.
  const plantSuffix = scopePlantId ? ` · Plant: ${scopePlantName ?? scopePlantId}` : "";
  const plantSlugForFilename = scopePlantId
    ? `-plant-${(scopePlantName ?? scopePlantId).replace(/[^A-Za-z0-9]+/g, "_")}`
    : "";

  const onShareCsv = useCallback(async () => {
    if (windowEffectiveRows.length === 0) return;
    // For plant scope, prepend a comment line so the recipient can see
    // scope at a glance even in a spreadsheet app.
    const headerHint = scopePlantId
      ? `# Plant scope: ${scopePlantName ?? scopePlantId}\n`
      : "";
    const csv = headerHint + toCsv(windowEffectiveRows);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await Share.share({
      title: `daninath-invoices${plantSlugForFilename}-${stamp}.csv`,
      message: csv,
    });
  }, [windowEffectiveRows, scopePlantId, scopePlantName, plantSlugForFilename]);

  const onSharePdf = useCallback(async () => {
    if (windowEffectiveRows.length === 0) return;
    await shareInvoiceReportPdf({
      rows: windowEffectiveRows,
      rollup,
      title: reportTitle,
      rangeLabel: rangeLabel + plantSuffix,
    });
  }, [windowEffectiveRows, rollup, reportTitle, rangeLabel, plantSuffix]);

  // ---------- render guards ----------
  // Session may not be hydrated yet on first mount — render nothing so we
  // don't flash an "access denied" card during auth restore.
  if (!profile) return null;
  if (profile.role !== "admin" && profile.role !== "plant") {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>Yeh screen sirf admin aur plant manager ke liye hai.</Text>
          </Card.Content>
        </Card>
      </View>
    );
  }
  if (isPlant && !scopePlantId) {
    return (
      <View style={styles.center}>
        <Card>
          <Card.Content>
            <Text>
              Aapka plant assignment nahi hai. Admin se plant assign karwane ke
              liye boliye.
            </Text>
          </Card.Content>
        </Card>
      </View>
    );
  }

  // Plant-user dimension chips: hide "Plant" because scopePlantId already
  // pins it, and Firestore rejects duplicate equality on the same field.
  const DIMENSION_CHIPS = isPlant
    ? ([
        ["none", "None"],
        ["status", "Status"],
        ["paymentStatus", "Payment"],
        ["shop", "Shop"],
        ["pickup", "Pickup boy"],
      ] as const)
    : ([
        ["none", "None"],
        ["status", "Status"],
        ["paymentStatus", "Payment"],
        ["shop", "Shop"],
        ["plant", "Plant"],
        ["pickup", "Pickup boy"],
      ] as const);

  // ---------- render ----------
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <DateRangeCard onChange={setRange} initialKey="last30" />

      <Card>
        <Card.Title title="Filter by" />
        <Card.Content style={{ gap: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              {DIMENSION_CHIPS.map(([value, label]) => (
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

      {isPlant ? (
        <HelperText type="info" visible>
          Aapke plant ({scopePlantName ?? scopePlantId}) ki invoices dikh rahi
          hain. Doosre plants ki data yahan nahi aayega.
        </HelperText>
      ) : null}

      <Card>
        <Card.Title
          title="Totals"
          subtitle={
            windowLoading
              ? "Loading full window…"
              : `${rollup.count} invoices · ${rangeLabel}${plantSuffix}`
          }
        />
        <Card.Content style={{ gap: 6 }}>
          <Row label="Total billed" value={formatINR(rollup.totalAmount)} />
          <Row label="Commission" value={formatINR(rollup.commissionAmount)} />
          <Row label="Platform payable" value={formatINR(rollup.netPayable)} bold />
          <Row label="Amount paid" value={formatINR(rollup.amountPaid)} />
          <Row label="Outstanding" value={formatINR(rollup.outstanding)} bold />
          {windowTruncated ? (
            <HelperText type="info" visible>
              Showing the most recent {WINDOW_CAP} invoices — the period holds
              more. Narrow the date range for exact totals.
            </HelperText>
          ) : null}
        </Card.Content>
      </Card>

      <View style={styles.shareRow}>
        <Button
          mode="contained"
          icon="file-pdf-box"
          onPress={onSharePdf}
          disabled={windowEffectiveRows.length === 0 || windowLoading}
          style={{ flex: 1 }}
        >
          Share PDF
        </Button>
        <Button
          mode="contained-tonal"
          icon="file-delimited"
          onPress={onShareCsv}
          disabled={windowEffectiveRows.length === 0 || windowLoading}
          style={{ flex: 1 }}
        >
          CSV ({windowEffectiveRows.length})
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
            <Card
              onPress={() =>
                nav.navigate("InvoiceDetail", { invoiceId: item.invoice.invoiceId })
              }
            >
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
