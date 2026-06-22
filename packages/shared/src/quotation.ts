import { z } from "zod";
import { MoneySchema } from "./money";
import { ServiceCategorySchema } from "./serviceCatalog";
import { GstinSchema, StateCodeSchema } from "./customer";
import { GstRateSchema, HsnSchema, type GstRate } from "./tax";

/**
 * Corporate Quotation & Invoice doc — Nyara Solutions umbrella.
 *
 *   /quotations/{quotationId}                    one doc per quote/invoice
 *   /counters/quotation_{category}               per-service sequence number
 *
 * One doc covers both phases of the lifecycle:
 *   - docType="quotation": admin-issued quote, no tax doc yet
 *   - docType="invoice"  : converted from a quotation OR direct invoice
 *
 * Phase 1 supports both as a single mutable doc (docType is updated when
 * a quotation is "accepted"). Phase 2 will add a signature/seal block +
 * payment history subcollection.
 *
 * `category` (laundry / pest-control / housekeeping / gardening / manpower
 * / miscellaneous) controls:
 *   - which preset terms + items pre-fill the form
 *   - the invoice-number prefix and per-category counter
 *   - the PDF header colour + brand block
 *
 * `gst.enabled = true` switches the totals to a GST-inclusive invoice:
 *   intra-state → CGST + SGST split, inter-state → IGST.
 */

export const QuoteDocTypeSchema = z.enum(["quotation", "invoice"]);
export type QuoteDocType = z.infer<typeof QuoteDocTypeSchema>;

export const QuotePaymentStatusSchema = z.enum([
  "unpaid",
  "partial",
  "paid",
]);
export type QuotePaymentStatus = z.infer<typeof QuotePaymentStatusSchema>;

/**
 * Unit of measure for a line item. Bulk laundry can be in kg, manpower
 * in hours / months, gardening in months / visits, pest control in
 * visits / years, etc. Defaults to "pcs" when omitted so old docs read
 * back correctly.
 */
export const QuoteUnitSchema = z.enum([
  "pcs",
  "kg",
  "hours",
  "days",
  "months",
  "years",
  "visits",
  "sqft",
  "set",
]);
export type QuoteUnit = z.infer<typeof QuoteUnitSchema>;

/** Human-readable singular/plural labels, shared by UI + PDF. */
export const QUOTE_UNIT_LABELS: Record<QuoteUnit, string> = {
  pcs: "pcs",
  kg: "kg",
  hours: "hrs",
  days: "days",
  months: "months",
  years: "yrs",
  visits: "visits",
  sqft: "sq.ft.",
  set: "set",
};

/** One line item on a quotation/invoice. `discount` is rupees, NOT %. */
export const QuoteLineSchema = z.object({
  description: z.string().trim().min(1).max(240),
  /** HSN/SAC code printed for GST invoices. Optional for quotations. */
  hsn: HsnSchema.optional(),
  rate: MoneySchema,
  qty: z.number().positive().max(10_000),
  /** kg / pcs / hours / etc. Defaults to "pcs" if missing on old docs. */
  unit: QuoteUnitSchema.optional(),
  /** Per-line rupee discount (already subtracted from `amount`). */
  discount: MoneySchema.optional(),
  /** Taxable value after discount = qty * rate - discount. */
  amount: MoneySchema,
});
export type QuoteLine = z.infer<typeof QuoteLineSchema>;

/** Customer block embedded on the doc — denormalized from /clients. */
export const QuoteCustomerSchema = z.object({
  /** Linked /clients/{id} when picked from the directory; absent for ad-hoc. */
  clientId: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(120),
  companyName: z.string().trim().max(160).optional(),
  gstin: GstinSchema.optional(),
  stateCode: StateCodeSchema.optional(),
  address: z.string().trim().max(400).optional(),
  mobile: z.string().trim().max(15).optional(),
  email: z.string().trim().email().optional(),
});
export type QuoteCustomer = z.infer<typeof QuoteCustomerSchema>;

/** Optional GST block — present when admin toggles "GST invoice" on. */
export const QuoteGstBlockSchema = z
  .object({
    enabled: z.literal(true),
    rate: GstRateSchema,
    intraState: z.boolean(),
    /** Taxable value across all lines. */
    taxableValue: MoneySchema,
    cgst: MoneySchema,
    sgst: MoneySchema,
    igst: MoneySchema,
    /** Pre-tax total - discount + tax. */
    grandTotal: MoneySchema,
  })
  .superRefine((data, ctx) => {
    if (data.intraState) {
      if (data.igst !== 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["igst"],
          message: "Intra-state: igst must be 0",
        });
      }
    } else if (data.cgst !== 0 || data.sgst !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cgst"],
        message: "Inter-state: cgst & sgst must be 0",
      });
    }
  });
export type QuoteGstBlock = z.infer<typeof QuoteGstBlockSchema>;

/** Input from the create-quotation form. */
export const CreateQuotationInputSchema = z.object({
  category: ServiceCategorySchema,
  docType: QuoteDocTypeSchema.default("quotation"),
  customer: QuoteCustomerSchema,
  items: z.array(QuoteLineSchema).min(1).max(50),
  /** GST input (optional) — turns the bill into a tax invoice. */
  gst: z
    .object({
      rate: GstRateSchema,
    })
    .optional(),
  terms: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(500).optional(),
  /** ISO YYYY-MM-DD; required when docType=invoice, optional otherwise. */
  dueDate: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u)
    .optional(),
  /** Advance / received amount on issue. */
  receivedAmount: MoneySchema.optional(),
});
export type CreateQuotationInput = z.infer<typeof CreateQuotationInputSchema>;

/** Persisted doc at /quotations/{id}. */
export const QuotationDocSchema = z.object({
  quotationId: z.string().min(1),
  /** Human-readable: e.g. NC-2026-000001 or PC-2026-000007. */
  quotationNumber: z.string().min(1),
  category: ServiceCategorySchema,
  docType: QuoteDocTypeSchema,
  customer: QuoteCustomerSchema,
  items: z.array(QuoteLineSchema).min(1).max(50),
  /** Sum of qty*rate before discount. */
  subTotal: MoneySchema,
  /** Sum of per-line discounts. */
  totalDiscount: MoneySchema,
  /** subTotal - totalDiscount = taxable value (when GST enabled). */
  total: MoneySchema,
  /** Optional GST block; if absent, total = grand total (bill of supply). */
  gst: QuoteGstBlockSchema.optional(),
  /** Grand total payable by customer (with GST if applicable). */
  grandTotal: MoneySchema,
  receivedAmount: MoneySchema,
  balance: MoneySchema,
  paymentStatus: QuotePaymentStatusSchema,
  /** YYYY-MM-DD; required for invoices, optional for quotations. */
  dueDate: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u)
    .optional(),
  terms: z.string().optional(),
  notes: z.string().optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});
export type QuotationDoc = z.infer<typeof QuotationDocSchema>;

/* -------- Pure compute helpers -------- */

export interface QuoteTotals {
  subTotal: number;
  totalDiscount: number;
  /** Pre-tax (subTotal - totalDiscount). */
  total: number;
  gst?: QuoteGstBlock;
  grandTotal: number;
  receivedAmount: number;
  balance: number;
  paymentStatus: QuotePaymentStatus;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface ComputeQuoteTotalsArgs {
  items: ReadonlyArray<QuoteLine>;
  /** When set, GST is applied as tax-extra on the pre-tax total. */
  gstRate?: GstRate;
  /** True if customer's stateCode === platform's stateCode. */
  intraState?: boolean;
  receivedAmount?: number;
}

export function computeQuoteTotals(args: ComputeQuoteTotalsArgs): QuoteTotals {
  let subTotal = 0;
  let totalDiscount = 0;
  for (const it of args.items) {
    subTotal += round2(it.qty * it.rate);
    totalDiscount += it.discount ?? 0;
  }
  subTotal = round2(subTotal);
  totalDiscount = round2(totalDiscount);
  const total = round2(subTotal - totalDiscount);

  let gst: QuoteGstBlock | undefined;
  let grandTotal = total;
  if (args.gstRate !== undefined && args.gstRate > 0) {
    const intraState = args.intraState ?? false;
    if (intraState) {
      const half = round2((total * args.gstRate) / 200);
      gst = {
        enabled: true,
        rate: args.gstRate,
        intraState: true,
        taxableValue: total,
        cgst: half,
        sgst: half,
        igst: 0,
        grandTotal: round2(total + half * 2),
      };
    } else {
      const igst = round2((total * args.gstRate) / 100);
      gst = {
        enabled: true,
        rate: args.gstRate,
        intraState: false,
        taxableValue: total,
        cgst: 0,
        sgst: 0,
        igst,
        grandTotal: round2(total + igst),
      };
    }
    grandTotal = gst.grandTotal;
  } else if (args.gstRate === 0) {
    // 0% explicitly chosen — still mark as a tax invoice with zero tax.
    gst = {
      enabled: true,
      rate: 0,
      intraState: args.intraState ?? false,
      taxableValue: total,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: total,
    };
  }

  const received = round2(args.receivedAmount ?? 0);
  const balance = round2(Math.max(0, grandTotal - received));
  let paymentStatus: QuotePaymentStatus;
  if (received <= 0) paymentStatus = "unpaid";
  else if (received >= grandTotal) paymentStatus = "paid";
  else paymentStatus = "partial";

  return {
    subTotal,
    totalDiscount,
    total,
    ...(gst ? { gst } : {}),
    grandTotal,
    receivedAmount: received,
    balance,
    paymentStatus,
  };
}
