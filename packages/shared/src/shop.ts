import { z } from "zod";
import { MoneySchema } from "./invoice";

/**
 * Commission model (v1):
 *   - Fixed amount per unit, varying by item type.
 *   - Each shop owns a list of rules keyed by itemType.
 *   - Invoice line-items resolve against the shop's rules at creation time;
 *     the resolved commissionPerUnit is then SNAPSHOTTED onto the invoice
 *     item so later rule edits don't retro-affect old invoices.
 */
export const ItemTypeSchema = z.string().trim().min(1).max(40);

export const CommissionRuleSchema = z.object({
  itemType: ItemTypeSchema,
  /** flat commission per unit of this item type, in rupees */
  commissionPerUnit: MoneySchema,
});

export type CommissionRule = z.infer<typeof CommissionRuleSchema>;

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
  commissionRules: z.array(CommissionRuleSchema).min(1),
  /** fallback per-unit commission for item types not in commissionRules */
  defaultCommissionPerUnit: MoneySchema,
  isActive: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type ShopDoc = z.infer<typeof ShopDocSchema>;

/**
 * Resolve the commission for a given item type against a shop's rules.
 * Unknown item types fall back to `defaultCommissionPerUnit`.
 */
export function resolveCommissionPerUnit(shop: ShopDoc, itemType: string): number {
  const hit = shop.commissionRules.find(
    (r) => r.itemType.toLowerCase() === itemType.trim().toLowerCase()
  );
  return hit ? hit.commissionPerUnit : shop.defaultCommissionPerUnit;
}
