import type { LaundryService, ShopDoc } from "@laundry/shared";
import { computeShopCommission, resolveRateCardLine } from "@laundry/shared";

/**
 * Monetary helpers. Kept in one place so we can swap to a proper money
 * library (dinero.js) later without touching call sites.
 */

export const round2 = (n: number): number => Math.round(n * 100) / 100;

export const formatINR = (n: number): string =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(n);

export interface LinePreview {
  itemType: string;
  service: LaundryService;
  name: string;
  qty: number;
  rate: number;
  amount: number;
}

/**
 * Client-side preview of invoice totals. The server does the authoritative
 * calculation again inside createInvoice; this is purely for UI feedback
 * while the shop owner fills out the form. Rates are looked up from the
 * shared rate card — the client never invents them. Commission is the
 * shop-level percent applied to the gross total, mirroring createInvoice.
 */
export function previewInvoice(
  shop: ShopDoc,
  items: ReadonlyArray<{ itemType: string; service: LaundryService; qty: number }>
): { lines: LinePreview[]; totalAmount: number; commissionAmount: number; netPayable: number } {
  const lines = items.map((i) => {
    const { rate, name } = resolveRateCardLine(i.itemType, i.service);
    const amount = round2(i.qty * rate);
    return {
      itemType: i.itemType,
      service: i.service,
      name,
      qty: i.qty,
      rate,
      amount,
    };
  });
  const totalAmount = round2(lines.reduce((s, l) => s + l.amount, 0));
  const commissionAmount = computeShopCommission(shop, totalAmount);
  const netPayable = round2(totalAmount - commissionAmount);
  return { lines, totalAmount, commissionAmount, netPayable };
}
