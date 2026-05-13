import type { ShopDoc } from "@laundry/shared";
import { resolveCommissionPerUnit } from "@laundry/shared";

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
  qty: number;
  rate: number;
  amount: number;
  commissionPerUnit: number;
  commissionAmount: number;
}

/**
 * Client-side preview of invoice totals. The server does the authoritative
 * calculation again inside createInvoice; this is purely for UI feedback
 * while the shop owner fills out the form.
 */
export function previewInvoice(
  shop: ShopDoc,
  items: ReadonlyArray<{ itemType: string; qty: number; rate: number }>
): { lines: LinePreview[]; totalAmount: number; commissionAmount: number; netPayable: number } {
  const lines = items.map((i) => {
    const commissionPerUnit = resolveCommissionPerUnit(shop, i.itemType);
    const amount = round2(i.qty * i.rate);
    const commissionAmount = round2(i.qty * commissionPerUnit);
    return {
      itemType: i.itemType,
      qty: i.qty,
      rate: i.rate,
      amount,
      commissionPerUnit,
      commissionAmount,
    };
  });
  const totalAmount = round2(lines.reduce((s, l) => s + l.amount, 0));
  const commissionAmount = round2(lines.reduce((s, l) => s + l.commissionAmount, 0));
  const netPayable = round2(totalAmount - commissionAmount);
  return { lines, totalAmount, commissionAmount, netPayable };
}
