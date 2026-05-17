import { z } from "zod";

/**
 * Commission model (v2):
 *   - One percentage stored per shop at creation time (e.g. 20 for "20%").
 *   - createInvoice computes commission = round2(totalAmount × percent / 100)
 *     and snapshots that onto the invoice's top-level commissionAmount.
 *   - There are no per-item commissions any more; each line item's
 *     commissionPerUnit / commissionAmount fields are left unset on new
 *     invoices (the schema makes them optional for back-compat with old
 *     invoices that still carry them).
 */
export const ItemTypeSchema = z.string().trim().min(1).max(40);

/** 0–100 with up to 2 decimal places. Stored as a plain number, e.g. 7.5 = 7.5%. */
export const CommissionPercentSchema = z
  .number()
  .finite()
  .min(0)
  .max(100)
  .transform((n) => Math.round(n * 100) / 100);

export const ShopDocSchema = z.object({
  shopId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  /** short code used in invoice numbers, e.g. "DNL01" */
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{2,8}$/u, "Code must be 2-8 uppercase letters/digits"),
  address: z.string().trim().max(240).optional(),
  /**
   * Owner is optional at create time — a shop can be created before any
   * user with role=shop exists (chicken-and-egg breaker). Admin assigns
   * the owner later via Manage shops → Edit, or by editing the chosen
   * user's `shopId` in Manage users.
   */
  ownerUid: z.string().min(1).optional(),
  /**
   * Shop's own commission cut of the customer's gross total, in percent (0–100).
   * The platform receives the remainder (totalAmount × (1 − commissionPercent/100)).
   * See BLUEPRINT_v2 §16 for the canonical definition.
   */
  commissionPercent: CommissionPercentSchema,
  isActive: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type ShopDoc = z.infer<typeof ShopDocSchema>;

/** Compute the shop's own commission for an invoice's gross total. */
export function computeShopCommission(shop: ShopDoc, totalAmount: number): number {
  return Math.round((totalAmount * shop.commissionPercent) / 100 * 100) / 100;
}

/** What the shop owes the platform = total minus the shop's own commission. */
export function computePlatformPayable(shop: ShopDoc, totalAmount: number): number {
  return Math.round((totalAmount - computeShopCommission(shop, totalAmount)) * 100) / 100;
}
