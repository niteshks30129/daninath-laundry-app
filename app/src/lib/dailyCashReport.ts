import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  ExpenseDocSchema,
  type ExpenseDoc,
  type ExpenseCategory,
} from "@laundry/shared";

/**
 * Daily cash position — admin's day-end snapshot.
 *
 * "Cash" here = what the *platform* (plant treasury) actually saw today,
 * not customer-side counter payments. We arrive at this view by walking
 * the remittance + expense ledgers — both top-level collections we
 * already index — and never the payment subcollection (which would need
 * a collection-group index exemption).
 *
 *   Inflow today  = Σ remittances where toRole='platform' AND at in today
 *                   = pickup→platform deposits + shop→platform direct
 *   Outflow today = Σ expenses where method='cash' AND paidAt in today
 *   Net position  = inflow − outflow
 *
 *   Plus an info-only "in transit" line: cash shops handed pickup boys
 *   today but pickup boys haven't deposited yet
 *   = Σ(shop→pickup, today) − Σ(pickup→platform, today)
 */

export interface DailyCashReport {
  fromMs: number;
  toMs: number;

  /** pickup→platform amount today. */
  pickupDepositInflow: number;
  /** shop→platform direct amount today. */
  shopDirectInflow: number;
  totalInflow: number;

  /** Per-category cash outflow today. */
  expensesByCategory: Array<{
    category: ExpenseCategory;
    amount: number;
    count: number;
  }>;
  totalOutflow: number;

  /**
   * Σ shop→pickup today − Σ pickup→platform today. Net cash pickup boys
   * are carrying that hasn't reached the plant yet. INFO ONLY — already
   * netted into the cash flow once it lands.
   */
  pickupHoldingsToday: number;

  netCashPosition: number;

  truncated: boolean;
  remittanceDocsRead: number;
  expenseDocsRead: number;
}

const REPORT_CAP = 2000;

export interface DailyCashReportArgs {
  /** Defaults to today (local timezone). */
  dayMs?: number;
}

export async function loadDailyCashReport(
  args: DailyCashReportArgs = {},
): Promise<DailyCashReport> {
  const day = args.dayMs ?? Date.now();
  const start = startOfDay(day);
  const end = endOfDay(day);

  const [remittances, expenses] = await Promise.all([
    loadRemittances(start, end),
    loadExpenses(start, end),
  ]);

  let pickupDepositInflow = 0;
  let shopDirectInflow = 0;
  let shopToPickup = 0;
  let pickupToPlatform = 0;
  for (const r of remittances.rows) {
    if (r.fromRole === "pickup" && r.toRole === "platform") {
      pickupDepositInflow += r.amount;
      pickupToPlatform += r.amount;
    } else if (r.fromRole === "shop" && r.toRole === "platform") {
      shopDirectInflow += r.amount;
    } else if (r.fromRole === "shop" && r.toRole === "pickup") {
      shopToPickup += r.amount;
    }
  }
  const totalInflow = round2(pickupDepositInflow + shopDirectInflow);

  const byCat = new Map<ExpenseCategory, { amount: number; count: number }>();
  let totalOutflow = 0;
  for (const e of expenses.rows) {
    if (e.method !== "cash") continue;
    totalOutflow += e.amount;
    const cur = byCat.get(e.category) ?? { amount: 0, count: 0 };
    cur.amount += e.amount;
    cur.count += 1;
    byCat.set(e.category, cur);
  }
  const expensesByCategory = Array.from(byCat.entries())
    .map(([category, v]) => ({ category, amount: round2(v.amount), count: v.count }))
    .sort((a, b) => b.amount - a.amount);

  const pickupHoldingsToday = round2(shopToPickup - pickupToPlatform);
  const netCashPosition = round2(totalInflow - round2(totalOutflow));

  return {
    fromMs: start,
    toMs: end,
    pickupDepositInflow: round2(pickupDepositInflow),
    shopDirectInflow: round2(shopDirectInflow),
    totalInflow,
    expensesByCategory,
    totalOutflow: round2(totalOutflow),
    pickupHoldingsToday,
    netCashPosition,
    truncated: remittances.truncated || expenses.truncated,
    remittanceDocsRead: remittances.rows.length,
    expenseDocsRead: expenses.rows.length,
  };
}

/* ----- remittances in window ----- */

interface RemittanceLite {
  amount: number;
  at: number;
  fromRole: string;
  toRole: string;
}

async function loadRemittances(
  start: number,
  end: number,
): Promise<{ rows: RemittanceLite[]; truncated: boolean }> {
  let q: FirebaseFirestoreTypes.Query = firestore().collection("remittances");
  q = q.where("at", ">=", start).where("at", "<=", end);
  q = q.orderBy("at", "desc").limit(REPORT_CAP);
  const snap = await q.get();
  const rows: RemittanceLite[] = [];
  for (const d of snap.docs) {
    const v = d.data();
    if (typeof v.amount !== "number" || typeof v.at !== "number") continue;
    rows.push({
      amount: v.amount,
      at: v.at,
      fromRole: typeof v.fromRole === "string" ? v.fromRole : "",
      toRole: typeof v.toRole === "string" ? v.toRole : "",
    });
  }
  return { rows, truncated: snap.size === REPORT_CAP };
}

/* ----- expenses in window ----- */

async function loadExpenses(
  start: number,
  end: number,
): Promise<{ rows: ExpenseDoc[]; truncated: boolean }> {
  let q: FirebaseFirestoreTypes.Query = firestore().collection("expenses");
  q = q.where("paidAt", ">=", start).where("paidAt", "<=", end);
  q = q.orderBy("paidAt", "desc").limit(REPORT_CAP);
  const snap = await q.get();
  const rows: ExpenseDoc[] = [];
  for (const d of snap.docs) {
    const parsed = ExpenseDocSchema.safeParse(d.data());
    if (parsed.success) rows.push(parsed.data);
  }
  return { rows, truncated: snap.size === REPORT_CAP };
}

/* ----- pure helpers ----- */

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function endOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}
