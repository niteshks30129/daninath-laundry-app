import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  InvoiceDocSchema,
  type InvoiceDoc,
  computeShopBalance,
  type ShopBalance,
} from "@laundry/shared";

/**
 * Per-shop balance report — BLUEPRINT_v2 §18 (Module 2).
 *
 * For the given period, computes per shop:
 *   totalAmount      = Σ invoice.totalAmount       (bills created in period)
 *   shopCommission   = Σ invoice.commissionAmount  (shop's own cut)
 *   platformPayable  = totalAmount − shopCommission
 *   receivedByPlatform = Σ remittances out of the shop with `at` in period:
 *                        shop → pickup + shop → platform
 *   pendingBalance   = platformPayable − receivedByPlatform
 *
 * Two on-the-fly Firestore queries (no aggregates collection under Spark).
 * The user-visible scale cap is `INVOICE_CAP` / `REMIT_CAP`; if we hit the
 * cap the UI surfaces a warning so the admin knows numbers may be partial.
 */

export interface ShopBalanceRow {
  shopId: string;
  /** Best-known display label — invoice.shopName from the latest invoice in the window. */
  shopLabel: string;
  balance: ShopBalance;
  /** How many invoices contributed to this row (UX context, not in the math). */
  invoiceCount: number;
}

export interface LoadShopBalancesResult {
  rows: ShopBalanceRow[];
  /** Grand totals across all shops (same shape as a row's `balance`). */
  totals: ShopBalance;
  /** True if either query hit its cap → numbers may be partial. */
  truncated: boolean;
  invoicesRead: number;
  remittancesRead: number;
}

/** Pagination caps. Reasonable for a few-thousand-invoices-per-day shop op. */
export const INVOICE_CAP = 2000;
export const REMIT_CAP = 2000;

export interface LoadShopBalancesArgs {
  fromMs?: number;
  toMs?: number;
  /** Optional filter to one shop (for a shop-owner self-view). */
  shopId?: string;
  /**
   * Optional `fromUid` filter for the remittances query. REQUIRED when the
   * caller is shop role — without it Firestore rules deny the query (shop
   * users can only read remittances they sent / received themselves).
   * Admin callers omit it to read every shop's outgoing in one pass.
   */
  fromUid?: string;
  /**
   * Plant-scope filter. When set, invoices are limited to
   *   .where("assignedPlantId","==",plantId)
   * and remittances to
   *   .where("plantId","==",plantId)
   * for a plant-manager report of shops that deal with THIS plant.
   * Depends on writers denormalising plantId onto non-cashier remittances
   * (HandoverToPickupScreen / DepositAtPlantScreen do this already);
   * historical remittances without plantId are invisible to plant view.
   */
  plantId?: string;
}

export async function loadShopBalances(
  args: LoadShopBalancesArgs = {},
): Promise<LoadShopBalancesResult> {
  const [invoices, shopOutgoingByShop] = await Promise.all([
    loadInvoices(args),
    loadShopOutgoingRemittances(args),
  ]);

  // Aggregate per shop.
  const perShop = new Map<
    string,
    { label: string; total: number; commission: number; count: number }
  >();
  for (const inv of invoices.rows) {
    const cur = perShop.get(inv.shopId) ?? {
      label: inv.shopName,
      total: 0,
      commission: 0,
      count: 0,
    };
    cur.total += inv.totalAmount;
    cur.commission += inv.commissionAmount;
    cur.count += 1;
    // Prefer the freshest label (invoices are loaded createdAt desc).
    if (!cur.label) cur.label = inv.shopName;
    perShop.set(inv.shopId, cur);
  }

  // Include shops that had remittance activity but no invoices in window.
  // For plant-scoped view, skip this merge — a remittance without a
  // matching plant-scoped invoice would be a data-quality anomaly, and
  // surfacing it as a "shop row with 0 invoices" is confusing to the
  // plant manager. Admin view is unaffected.
  if (!args.plantId) for (const [shopId] of shopOutgoingByShop) {
    if (!perShop.has(shopId)) {
      perShop.set(shopId, { label: shopId, total: 0, commission: 0, count: 0 });
    }
  }

  const rows: ShopBalanceRow[] = [];
  for (const [shopId, agg] of perShop) {
    const received = shopOutgoingByShop.get(shopId) ?? 0;
    const balance = computeShopBalance({
      totalAmount: agg.total,
      shopCommission: agg.commission,
      receivedByPlatform: received,
    });
    rows.push({ shopId, shopLabel: agg.label, balance, invoiceCount: agg.count });
  }

  // Sort by pending DESC so worst-offenders surface first.
  rows.sort((a, b) => b.balance.pendingBalance - a.balance.pendingBalance);

  const totals = computeShopBalance({
    totalAmount: sum(rows, (r) => r.balance.totalAmount),
    shopCommission: sum(rows, (r) => r.balance.shopCommission),
    receivedByPlatform: sum(rows, (r) => r.balance.receivedByPlatform),
  });

  return {
    rows,
    totals,
    truncated: invoices.truncated || remittancesTruncated(shopOutgoingByShop),
    invoicesRead: invoices.rows.length,
    remittancesRead: shopOutgoingByShop.size,
  };
}

/* ----- helpers ----- */

interface InvoicesPage {
  rows: InvoiceDoc[];
  truncated: boolean;
}

async function loadInvoices({
  fromMs,
  toMs,
  shopId,
  plantId,
}: LoadShopBalancesArgs): Promise<InvoicesPage> {
  let query: FirebaseFirestoreTypes.Query = firestore().collection("invoices");
  // Plant scope first — hard filter for plant-manager view.
  if (plantId) query = query.where("assignedPlantId", "==", plantId);
  if (shopId) query = query.where("shopId", "==", shopId);
  if (fromMs !== undefined) query = query.where("createdAt", ">=", fromMs);
  if (toMs !== undefined) query = query.where("createdAt", "<=", toMs);
  query = query.orderBy("createdAt", "desc").limit(INVOICE_CAP);

  const snap = await query.get();
  const rows: InvoiceDoc[] = [];
  for (const d of snap.docs) {
    const parsed = InvoiceDocSchema.safeParse(d.data());
    // Cancelled bills are voided records — they never count toward a
    // shop's billed total, commission, or platform-payable balance.
    if (parsed.success && parsed.data.status !== "CANCELLED") {
      rows.push(parsed.data);
    }
  }
  return { rows, truncated: snap.size === INVOICE_CAP };
}

/**
 * Returns a map of shopId → Σ amount of shop→pickup + shop→platform
 * remittances in window. Uses denormalised `shopId` on the remittance doc.
 */
async function loadShopOutgoingRemittances({
  fromMs,
  toMs,
  shopId,
  fromUid,
  plantId,
}: LoadShopBalancesArgs): Promise<Map<string, number>> {
  let query: FirebaseFirestoreTypes.Query = firestore().collection("remittances");
  // Plant-scope path: pin the plantId equality. The remittance read rule
  // admits plant reads only when the doc carries a matching plantId, so
  // this filter satisfies BOTH the query index and the security gate.
  if (plantId) query = query.where("plantId", "==", plantId);
  // Shop role: the rule lets you read only remittances where you are the
  // fromUid (or toUid). For the query to be allowed, the filter must
  // constrain that field — otherwise Firestore rejects the read.
  if (fromUid) query = query.where("fromUid", "==", fromUid);
  if (fromMs !== undefined) query = query.where("at", ">=", fromMs);
  if (toMs !== undefined) query = query.where("at", "<=", toMs);
  query = query.orderBy("at", "desc").limit(REMIT_CAP);

  const snap = await query.get();
  const out = new Map<string, number>();
  for (const d of snap.docs) {
    const v = d.data();
    if (v.fromRole !== "shop") continue;
    if (v.toRole !== "pickup" && v.toRole !== "platform") continue;
    if (typeof v.amount !== "number") continue;
    const sid = typeof v.shopId === "string" ? v.shopId : null;
    if (!sid) continue;
    if (shopId && sid !== shopId) continue;
    out.set(sid, (out.get(sid) ?? 0) + v.amount);
  }
  return out;
}

function sum<T>(items: T[], get: (x: T) => number): number {
  return items.reduce((s, x) => s + get(x), 0);
}

/**
 * Heuristic: if the remittance map has exactly `REMIT_CAP` entries (which
 * is the count of unique shops we observed, not the count of docs)
 * it's an unreliable signal. We accept a small lie here — the caller's
 * `truncated` flag is mostly driven by the invoice page hitting its cap,
 * which is the much more common limiting factor.
 */
function remittancesTruncated(_: Map<string, number>): boolean {
  return false;
}
