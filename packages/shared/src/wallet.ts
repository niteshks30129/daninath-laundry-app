import { z } from "zod";

/**
 * Customer wallet. Stored at top-level `/wallets/{walletId}` where
 * `walletId` is the customer's normalised identifier (phone digits, or
 * the `cust_*` id from a prior invoice). Top-level instead of nested
 * under `/customers/{}` because the customer collection doesn't exist
 * yet — invoices inline customer fields, and the wallet only needs the
 * key, not a parent doc.
 *
 * `balance` is signed:
 *   > 0  → store credit (customer can spend it on the next invoice)
 *   < 0  → customer dues (they owe the shop)
 *
 * Every change is appended to `/wallets/{id}/entries/{auto}`; the
 * invariant is `wallet.balance(after) == wallet.balance(before) + entry.delta`,
 * enforced by the client's runTransaction wrapper (V1) and re-checked by
 * rules in a later hardening pass.
 */

const SignedMoneySchema = z
  .number()
  .finite()
  .transform((n) => Math.round(n * 100) / 100);

export const WalletEntryReasonSchema = z.enum([
  "topup",
  "invoice_payment",
  "refund",
  "manual_adjust",
  "loyalty_bonus",
]);

export type WalletEntryReason = z.infer<typeof WalletEntryReasonSchema>;

export const WalletDocSchema = z.object({
  customerId: z.string().min(1),
  balance: SignedMoneySchema,
  updatedAt: z.number().int().nonnegative(),
});

export type WalletDoc = z.infer<typeof WalletDocSchema>;

export const WalletEntryDocSchema = z.object({
  entryId: z.string().min(1),
  delta: SignedMoneySchema.refine((n) => n !== 0, "delta must be non-zero"),
  reason: WalletEntryReasonSchema,
  invoiceId: z.string().min(1).optional(),
  remarks: z.string().trim().max(500).optional(),
  /** balance AFTER applying this entry — snapshot for audit + rules check */
  balanceAfter: SignedMoneySchema,
  byUid: z.string().min(1),
  at: z.number().int().nonnegative(),
});

export type WalletEntryDoc = z.infer<typeof WalletEntryDocSchema>;

export const RecordWalletEntryInputSchema = z
  .object({
    customerId: z.string().min(1),
    delta: SignedMoneySchema.refine((n) => n !== 0, "delta must be non-zero"),
    reason: WalletEntryReasonSchema,
    invoiceId: z.string().min(1).optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.reason === "invoice_payment" && !data.invoiceId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["invoiceId"],
        message: "invoiceId required when reason = invoice_payment",
      });
    }
  });

export type RecordWalletEntryInput = z.infer<typeof RecordWalletEntryInputSchema>;
