import { z } from "zod";
import { MoneySchema } from "./invoice";
import { CollectorRoleSchema } from "./collection";

/**
 * v1 payments are cash-only. We keep this as an enum (not a literal) so
 * adding UPI/bank later is a one-line change and a schema migration, not
 * a data-model change.
 */
export const PaymentMethod = {
  Cash: "cash",
} as const;

export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export const PaymentMethodSchema = z.enum(["cash"]);

/**
 * Record a payment against an invoice. Partial payments are allowed —
 * call this multiple times until the sum of payments == invoice.netPayable.
 * The server computes the new paymentStatus and flips the order status to
 * PAYMENT_SETTLED only on the call that closes the balance.
 *
 * `collectedByRole` distinguishes shop-counter payments from pickup-boy
 * collected-at-delivery payments. The "Module 1" cash-trail reports
 * (BLUEPRINT_v2 §17) need this to compute pickup-boy holdings.
 */
export const RecordPaymentInputSchema = z.object({
  invoiceId: z.string().min(1),
  amount: MoneySchema.refine((n) => n > 0, "amount must be > 0"),
  method: PaymentMethodSchema,
  collectedByRole: CollectorRoleSchema.default("shop"),
  /** Required when collectedByRole = pickup. Links to a /collections/{} doc. */
  collectionId: z.string().min(1).optional(),
  remarks: z.string().trim().max(500).optional(),
});

export type RecordPaymentInput = z.infer<typeof RecordPaymentInputSchema>;

export const PaymentDocSchema = RecordPaymentInputSchema.extend({
  paymentId: z.string().min(1),
  /** running balance AFTER this payment was applied */
  balanceAfter: MoneySchema,
  byUid: z.string().min(1),
  at: z.number().int().nonnegative(),
});

export type PaymentDoc = z.infer<typeof PaymentDocSchema>;
