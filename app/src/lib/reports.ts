import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  InvoiceDocSchema,
  type InvoiceDoc,
  type OrderStatus,
  type PaymentStatus,
} from "@laundry/shared";

/**
 * Admin reports run on-the-fly against /invoices — no precomputed
 * aggregates (Spark has no Cloud Functions, so there's no writer to
 * maintain them). The blueprint targets up to a few thousand invoices
 * per day under this model.
 *
 * Two pieces live here:
 *   1. buildReportQuery — composes a Firestore query from the chosen
 *      filter dimension + date range. The UI restricts the user to a
 *      single optional dimension so we stay within the composite
 *      indexes we ship in firestore.indexes.json.
 *   2. rollupInvoices / toCsv — pure functions for the on-device totals
 *      and CSV export.
 */

// ---------------------------------------------------------------------------
// Filter dimensions
// ---------------------------------------------------------------------------

export type ReportDimension =
  | { kind: "none" }
  | { kind: "status"; status: OrderStatus }
  | { kind: "paymentStatus"; status: PaymentStatus }
  | { kind: "shop"; shopId: string }
  | { kind: "plant"; plantId: string }
  | { kind: "pickup"; uid: string };

export interface ReportFilters {
  /** inclusive lower bound on createdAt (ms). undefined = no lower bound */
  fromMs?: number;
  /** inclusive upper bound on createdAt (ms). undefined = no upper bound */
  toMs?: number;
  dimension: ReportDimension;
}

export const PAGE_SIZE = 50;

export function buildReportQuery(
  filters: ReportFilters,
  startAfter?: FirebaseFirestoreTypes.DocumentSnapshot
): FirebaseFirestoreTypes.Query {
  let q: FirebaseFirestoreTypes.Query = firestore().collection("invoices");

  switch (filters.dimension.kind) {
    case "status":
      q = q.where("status", "==", filters.dimension.status);
      break;
    case "paymentStatus":
      q = q.where("paymentStatus", "==", filters.dimension.status);
      break;
    case "shop":
      q = q.where("shopId", "==", filters.dimension.shopId);
      break;
    case "plant":
      q = q.where("assignedPlantId", "==", filters.dimension.plantId);
      break;
    case "pickup":
      q = q.where("assignedPickupBoyUid", "==", filters.dimension.uid);
      break;
    case "none":
    default:
      // no extra where clause
      break;
  }

  if (filters.fromMs !== undefined) {
    q = q.where("createdAt", ">=", filters.fromMs);
  }
  if (filters.toMs !== undefined) {
    q = q.where("createdAt", "<=", filters.toMs);
  }

  q = q.orderBy("createdAt", "desc").limit(PAGE_SIZE);
  if (startAfter) q = q.startAfter(startAfter);
  return q;
}

// ---------------------------------------------------------------------------
// Date-range presets
// ---------------------------------------------------------------------------

export type RangePresetKey =
  | "today"
  | "last7"
  | "last30"
  | "last90"
  | "thisYear"
  | "allTime";

export interface RangePreset {
  key: RangePresetKey;
  label: string;
  resolve: () => { fromMs?: number; toMs?: number };
}

const startOfDay = (d: Date): Date => {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
};
const endOfDay = (d: Date): Date => {
  const c = new Date(d);
  c.setHours(23, 59, 59, 999);
  return c;
};

export const RANGE_PRESETS: ReadonlyArray<RangePreset> = [
  {
    key: "today",
    label: "Today",
    resolve: () => {
      const now = new Date();
      return { fromMs: startOfDay(now).getTime(), toMs: endOfDay(now).getTime() };
    },
  },
  {
    key: "last7",
    label: "Last 7 days",
    resolve: () => {
      const now = new Date();
      const from = startOfDay(new Date(now.getTime() - 6 * 86_400_000));
      return { fromMs: from.getTime(), toMs: endOfDay(now).getTime() };
    },
  },
  {
    key: "last30",
    label: "Last 30 days",
    resolve: () => {
      const now = new Date();
      const from = startOfDay(new Date(now.getTime() - 29 * 86_400_000));
      return { fromMs: from.getTime(), toMs: endOfDay(now).getTime() };
    },
  },
  {
    key: "last90",
    label: "Last 90 days",
    resolve: () => {
      const now = new Date();
      const from = startOfDay(new Date(now.getTime() - 89 * 86_400_000));
      return { fromMs: from.getTime(), toMs: endOfDay(now).getTime() };
    },
  },
  {
    key: "thisYear",
    label: "This year",
    resolve: () => {
      const now = new Date();
      const from = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      return { fromMs: from.getTime(), toMs: endOfDay(now).getTime() };
    },
  },
  {
    key: "allTime",
    label: "All time",
    resolve: () => ({}),
  },
];

// ---------------------------------------------------------------------------
// On-device rollups + CSV
// ---------------------------------------------------------------------------

export interface ReportRow {
  invoice: InvoiceDoc;
  // The docSnapshot is kept around for pagination (startAfter expects a
  // QueryDocumentSnapshot, not a plain object). Not surfaced to UI.
  snapshot: FirebaseFirestoreTypes.QueryDocumentSnapshot;
}

export interface Rollup {
  count: number;
  totalAmount: number;
  commissionAmount: number;
  netPayable: number;
  amountPaid: number;
  outstanding: number;
}

export function rollupInvoices(rows: ReportRow[]): Rollup {
  const rollup: Rollup = {
    count: 0,
    totalAmount: 0,
    commissionAmount: 0,
    netPayable: 0,
    amountPaid: 0,
    outstanding: 0,
  };
  for (const r of rows) {
    const inv = r.invoice;
    rollup.count += 1;
    rollup.totalAmount += inv.totalAmount;
    rollup.commissionAmount += inv.commissionAmount;
    rollup.netPayable += inv.netPayable;
    rollup.amountPaid += inv.amountPaid;
    rollup.outstanding += inv.netPayable - inv.amountPaid;
  }
  // Round once, at the end. The per-invoice values were rounded at write
  // time so the rolled sum drifts at most by floating-point dust.
  rollup.totalAmount = round2(rollup.totalAmount);
  rollup.commissionAmount = round2(rollup.commissionAmount);
  rollup.netPayable = round2(rollup.netPayable);
  rollup.amountPaid = round2(rollup.amountPaid);
  rollup.outstanding = round2(rollup.outstanding);
  return rollup;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function parseRow(
  doc: FirebaseFirestoreTypes.QueryDocumentSnapshot
): ReportRow | null {
  const parsed = InvoiceDocSchema.safeParse(doc.data());
  if (!parsed.success) return null;
  return { invoice: parsed.data, snapshot: doc };
}

/**
 * Build a CSV string from the loaded report rows. We RFC-4180 quote any
 * field containing a comma, quote, or newline. Timestamps render in the
 * device's local timezone for human readability — admins working out of
 * different cities still want "their" local date.
 */
export function toCsv(rows: ReportRow[]): string {
  const header = [
    "Invoice #",
    "Created",
    "Shop",
    "Customer",
    "Phone",
    "Status",
    "Payment status",
    "Pickup boy",
    "Plant",
    "Total",
    "Commission",
    "Net payable",
    "Amount paid",
    "Outstanding",
  ];
  const lines: string[] = [header.map(csvField).join(",")];

  for (const r of rows) {
    const i = r.invoice;
    lines.push(
      [
        i.invoiceNumber,
        new Date(i.createdAt).toLocaleString(),
        i.shopName,
        i.customerName,
        i.customerPhone,
        i.status,
        i.paymentStatus,
        i.pickupBoyName ?? i.assignedPickupBoyUid ?? "",
        i.plantName ?? i.assignedPlantId ?? "",
        i.totalAmount.toFixed(2),
        i.commissionAmount.toFixed(2),
        i.netPayable.toFixed(2),
        i.amountPaid.toFixed(2),
        round2(i.netPayable - i.amountPaid).toFixed(2),
      ]
        .map(csvField)
        .join(",")
    );
  }

  return lines.join("\n");
}

function csvField(v: string | number | undefined | null): string {
  if (v === undefined || v === null) return "";
  const s = String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
