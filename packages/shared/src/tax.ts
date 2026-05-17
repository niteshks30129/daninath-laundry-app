import { z } from "zod";
// Import from ./money (not ./invoice) — otherwise tax → invoice → tax
// becomes a cycle and Hermes evaluates MoneySchema as undefined here.
import { MoneySchema } from "./money";

/** Standard Indian GST slabs. Free-form would risk typos in rules. */
export const GstRateSchema = z
  .number()
  .int()
  .refine((n) => [0, 5, 12, 18, 28].includes(n), {
    message: "GST rate must be one of 0, 5, 12, 18, 28",
  });

export type GstRate = z.infer<typeof GstRateSchema>;

/**
 * HSN/SAC code. We don't validate the exact code list; just shape.
 * 4-8 digit numeric.
 */
export const HsnSchema = z.string().trim().regex(/^[0-9]{4,8}$/u, "HSN must be 4-8 digits");

/**
 * Tax breakup stored on a GST-enabled invoice. All values are computed
 * client-side in computeGstBreakup() and re-checked by rules.
 *
 * intraState = true  → CGST + SGST (each = rate/2 % of subTotal), IGST = 0
 * intraState = false → IGST = rate % of subTotal,                  CGST = SGST = 0
 */
export const GstBlockSchema = z
  .object({
    enabled: z.literal(true),
    customerGstin: z.string().min(15).max(15),
    hsn: HsnSchema,
    rate: GstRateSchema,
    intraState: z.boolean(),
    subTotal: MoneySchema,
    cgst: MoneySchema,
    sgst: MoneySchema,
    igst: MoneySchema,
    grandTotal: MoneySchema,
    /** Separate GST invoice series, e.g. DNL/GST/2026/000123 */
    invoiceNumberGst: z
      .string()
      .regex(/^[A-Z0-9]{2,8}\/GST\/\d{4}\/\d{1,8}$/u, "Invalid GST invoice number format"),
  })
  .superRefine((data, ctx) => {
    if (data.intraState) {
      if (data.igst !== 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["igst"], message: "Intra-state: igst must be 0" });
      }
    } else {
      if (data.cgst !== 0 || data.sgst !== 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["cgst"], message: "Inter-state: cgst & sgst must be 0" });
      }
    }
  });

export type GstBlock = z.infer<typeof GstBlockSchema>;

/** Pure function — does not allocate, no I/O. Re-used by rules tests + UI. */
export interface GstBreakupInput {
  subTotal: number;
  rate: GstRate;
  intraState: boolean;
}

export interface GstBreakup {
  subTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function computeGstBreakup({ subTotal, rate, intraState }: GstBreakupInput): GstBreakup {
  if (intraState) {
    const half = round2((subTotal * rate) / 200);
    return { subTotal, cgst: half, sgst: half, igst: 0, grandTotal: round2(subTotal + half * 2) };
  }
  const igst = round2((subTotal * rate) / 100);
  return { subTotal, cgst: 0, sgst: 0, igst, grandTotal: round2(subTotal + igst) };
}

/**
 * Platform's own GST identity, stored at /orgProfile/singleton.
 * Used as the "From" party on every GST invoice.
 */
export const OrgProfileSchema = z.object({
  legalName: z.string().trim().min(1).max(160),
  address: z.string().trim().min(1).max(240),
  gstin: z.string().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/u),
  stateCode: z.string().regex(/^[0-9]{2}$/u),
  hsnDefault: HsnSchema,
  logoUrl: z.string().url().optional(),
  signatureUrl: z.string().url().optional(),
  /**
   * Optional org-wide promotional banner — shown on every newly-generated
   * invoice PDF (retail + GST) until admin clears or rotates it. Think
   * "credit-card bill" style ads: festival offers, loyalty nudges, etc.
   * Empty / missing = no banner. Capped at 280 chars to fit one PDF row.
   */
  promoMessage: z.string().trim().max(280).optional(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type OrgProfile = z.infer<typeof OrgProfileSchema>;
