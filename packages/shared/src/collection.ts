import { z } from "zod";
import { MoneySchema } from "./invoice";

/**
 * Pickup-boy collection & remittance ledger.
 *
 * Independent of the order state machine. The order keeps flowing
 * CREATED → … → DELIVERED_TO_CUSTOMER → COMPLETED as defined in
 * status.ts. These docs only track the *cash trail*:
 *
 *   1. /invoices/{id}/payments  (existing) — single delivery payment;
 *      we now record `collectedByRole` so reports can tell whether the
 *      pickup boy or the shop directly took the cash.
 *   2. /collections/{collectionId} (new) — one doc per pickup boy per
 *      day; rolls up everything that pickup boy collected.
 *   3. /remittances/{remittanceId} (new) — append-only handovers
 *      (pickup → shop, shop → platform).
 */

export const CollectorRole = {
  Shop: "shop",
  Pickup: "pickup",
} as const;
export type CollectorRole = (typeof CollectorRole)[keyof typeof CollectorRole];

export const CollectorRoleSchema = z.enum(["shop", "pickup"]);

/** YYYY-MM-DD; we don't accept time components so day-rollups are unambiguous. */
export const DayKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u, "Day key must be YYYY-MM-DD");

/* -------- Pickup boy daily collection ledger -------- */

export const CollectionStatusSchema = z.enum(["open", "closed"]);
export type CollectionStatus = z.infer<typeof CollectionStatusSchema>;

export const CollectionDocSchema = z.object({
  collectionId: z.string().min(1),
  pickupBoyUid: z.string().min(1),
  pickupBoyName: z.string().min(1),
  date: DayKeySchema,
  openedAt: z.number().int().nonnegative(),
  closedAt: z.number().int().nonnegative().optional(),
  totalCollected: MoneySchema,
  totalRemittedToShop: MoneySchema,
  status: CollectionStatusSchema,
});

export type CollectionDoc = z.infer<typeof CollectionDocSchema>;

export const CollectionItemDocSchema = z.object({
  itemId: z.string().min(1),
  invoiceId: z.string().min(1),
  customerName: z.string().min(1),
  amount: MoneySchema,
  at: z.number().int().nonnegative(),
});

export type CollectionItemDoc = z.infer<typeof CollectionItemDocSchema>;

/* -------- Remittance (cash handover) -------- */

/**
 * Cash trail (BLUEPRINT_v2 §17, corrected):
 *
 *   Primary flow (most common):
 *     customer ──(cash @ shop counter)──► SHOP
 *     SHOP ──(remit @ next pickup-boy visit)──► PICKUP (= shop→pickup)
 *     PICKUP ──(deposit @ plant)──► PLANT (= pickup→plant)
 *
 *   Secondary flow (home-delivery cases):
 *     customer ──(cash @ door)──► PICKUP
 *     PICKUP ──(deposit @ plant)──► PLANT
 *     PLANT ──(settle shop share later, off-app or via reverse remittance)──► SHOP
 *
 * "platform" = "plant" for cash-flow purposes; the plant is the central
 * operator that owns the platform's share. We keep the term `platform`
 * in the schema for the virtual-party meaning ("the org as a whole").
 */
export const RemittanceFromRoleSchema = z.enum(["shop", "pickup", "platform"]);
export const RemittanceToRoleSchema = z.enum(["shop", "pickup", "platform"]);

/** Pairs that are valid; everything else is rejected by superRefine. */
const VALID_REMITTANCE_PAIRS: ReadonlySet<string> = new Set([
  "shop->pickup",      // shop hands platform's share to pickup boy
  "pickup->platform",  // pickup boy deposits cash at plant
  "shop->platform",    // direct shop → platform (e.g. bank transfer / admin visit)
  "pickup->shop",      // home-delivery cash forwarded to shop (rare)
  "platform->shop",    // platform settles shop's commission share (home-delivery case)
]);

/**
 * Optional pointer back to what this handover settles. Either a list of
 * invoices (pro-rated against the platform-payable / pickup-cash balance)
 * or a whole collection roll-up (typical end-of-day pickup → plant).
 */
export const RemittanceAppliesToSchema = z
  .object({
    invoiceIds: z.array(z.string().min(1)).max(500).optional(),
    collectionId: z.string().min(1).optional(),
  })
  .refine((d) => Boolean(d.invoiceIds?.length) || Boolean(d.collectionId), {
    message: "Remittance must reference at least one invoice or a collectionId",
  });

export const RecordRemittanceInputSchema = z
  .object({
    fromUid: z.string().min(1),
    fromRole: RemittanceFromRoleSchema,
    /** Human-readable sender name. Denormalised for receiver-side display. */
    fromName: z.string().trim().min(1).max(120).optional(),
    toUid: z.string().min(1).optional(),
    toRole: RemittanceToRoleSchema,
    amount: MoneySchema.refine((n) => n > 0, "amount must be > 0"),
    method: z.enum(["cash"]),
    appliesTo: RemittanceAppliesToSchema,
    /**
     * Shop involved in this remittance. Set when `fromRole === "shop"` or
     * `toRole === "shop"`. Lets reports group by shop without per-invoice
     * lookups.
     */
    shopId: z.string().min(1).optional(),
    shopName: z.string().trim().min(1).max(120).optional(),
    /**
     * Plant involved in this remittance. Set on `pickup → platform`
     * deposits (the receiving plant) so admin / plant reports can
     * aggregate inflows per plant.
     */
    plantId: z.string().min(1).optional(),
    plantName: z.string().trim().min(1).max(120).optional(),
    /** Declared shortfall at handover time. Both parties agree the gap exists. */
    shortfall: MoneySchema.optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    const pair = `${data.fromRole}->${data.toRole}`;
    if (!VALID_REMITTANCE_PAIRS.has(pair)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["toRole"],
        message: `Invalid remittance direction: ${pair}`,
      });
    }
    // For shop→pickup, toUid (pickup boy receiving) must be present.
    if (data.fromRole === "shop" && data.toRole === "pickup" && !data.toUid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["toUid"], message: "toUid (pickup boy) required when shop → pickup" });
    }
    // For pickup→shop, same.
    if (data.fromRole === "pickup" && data.toRole === "shop" && !data.toUid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["toUid"], message: "toUid (shop owner) required when pickup → shop" });
    }
  });

export type RecordRemittanceInput = z.infer<typeof RecordRemittanceInputSchema>;

export const RemittanceDocSchema = RecordRemittanceInputSchema.and(
  z.object({
    remittanceId: z.string().min(1),
    byUid: z.string().min(1),
    at: z.number().int().nonnegative(),
  }),
);

export type RemittanceDoc = z.infer<typeof RemittanceDocSchema>;

/* -------- Derived balance helpers (pure) -------- */

export interface ShopBalanceInput {
  /** Σ invoice.totalAmount across the report window for the shop */
  totalAmount: number;
  /** Σ invoice.commissionAmount (shop's own cut) */
  shopCommission: number;
  /**
   * Σ remittances out of this shop bound for the platform, regardless of
   * whether they went via a pickup boy or direct:
   *   shop → pickup   (cash courier)
   *   shop → platform (direct/bank)
   * From the shop's accountability view, both count as "I've handed over
   * the platform's share". The platform's separate per-pickup-boy report
   * tracks any leakage between pickup→platform deposits.
   */
  receivedByPlatform: number;
}

export interface ShopBalance {
  totalAmount: number;
  shopCommission: number;
  platformPayable: number;
  receivedByPlatform: number;
  pendingBalance: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function computeShopBalance({
  totalAmount,
  shopCommission,
  receivedByPlatform,
}: ShopBalanceInput): ShopBalance {
  const platformPayable = round2(totalAmount - shopCommission);
  return {
    totalAmount: round2(totalAmount),
    shopCommission: round2(shopCommission),
    platformPayable,
    receivedByPlatform: round2(receivedByPlatform),
    pendingBalance: round2(platformPayable - receivedByPlatform),
  };
}

export interface PickupBoyBalanceInput {
  /**
   * Σ amount received by the pickup boy in window. Under the primary
   * flow this is `shop → pickup` remittances; under the secondary
   * flow (home delivery) it's customer-paid `payments` where
   * `collectedByRole = pickup`.
   */
  receivedIn: number;
  /**
   * Σ amount the pickup boy has deposited onward in window:
   *   pickup → platform   (deposit at plant — typical)
   *   pickup → shop       (forward home-delivery cash to shop — rare)
   */
  remittedOut: number;
}

export function computePickupBoyCashOnHand({
  receivedIn,
  remittedOut,
}: PickupBoyBalanceInput): number {
  return round2(receivedIn - remittedOut);
}
