import { z } from "zod";
import { OrderStatusSchema, PaymentStatusSchema } from "./status";
import { LaundryServiceSchema } from "./rateCard";
import { GstBlockSchema, GstRateSchema, HsnSchema } from "./tax";
import { GstinSchema, StateCodeSchema } from "./customer";
import { MoneySchema as _MoneySchema } from "./money";

// Re-export for downstream consumers that already import MoneySchema
// from "@laundry/shared" via invoice.ts — keeps the public API stable.
export { MoneySchema } from "./money";

// MoneySchema is now defined in ./money to break the invoice ↔ tax
// circular import. Use the alias internally below.
const MoneySchema = _MoneySchema;

/**
 * Line item on an invoice. `itemType` is the catalog key (see rateCard.ts)
 * used to look up the price and the service. `rate` is snapshotted at
 * creation so later edits don't retro-affect old invoices.
 *
 * `service` is optional on stored docs to keep older test invoices
 * (written before rate-locking landed) parseable — new invoices always
 * carry it.
 *
 * `commissionPerUnit` / `commissionAmount` are LEGACY per-item snapshots
 * from the v1 commission model. The current model stores one
 * `commissionPercent` on the shop doc and the resulting `commissionAmount`
 * only at the invoice level (top-level field). Old invoices written under
 * v1 still carry these per-item fields, so the schema keeps them as
 * optional rather than removing them.
 */
export const InvoiceItemSchema = z.object({
  itemType: z.string().trim().min(1).max(40),
  service: LaundryServiceSchema.optional(),
  name: z.string().trim().min(1).max(80),
  qty: z.number().int().positive().max(10_000),
  rate: MoneySchema,
  amount: MoneySchema,
  /** legacy: per-unit commission snapshot from v1 commission model */
  commissionPerUnit: MoneySchema.optional(),
  /** legacy: qty * commissionPerUnit snapshot from v1 commission model */
  commissionAmount: MoneySchema.optional(),
});

export type InvoiceItem = z.infer<typeof InvoiceItemSchema>;

/**
 * Client payload for createInvoice. The client picks the catalog item
 * (`itemType`) and the `service`; the server is the source of truth for
 * both the display name and the price. The client MUST NOT send rate,
 * name, or commission — those are derived/snapshotted in createInvoice.
 */
export const CreateInvoiceItemSchema = z.object({
  itemType: z.string().trim().min(1).max(40),
  service: LaundryServiceSchema,
  qty: z.number().int().positive().max(10_000),
});

/**
 * Optional GST input collected on the create-invoice form. When present,
 * `createInvoice` computes the tax breakup via `computeGstBreakup` and
 * persists a `gst` block on the resulting invoice doc. The seller's
 * GSTIN / state code come from the platform's hard-coded `ORG_PROFILE`
 * (MVP) — only the *customer* identity is collected here.
 */
export const CreateInvoiceGstInputSchema = z.object({
  customerGstin: GstinSchema,
  customerStateCode: StateCodeSchema,
  hsn: HsnSchema,
  rate: GstRateSchema,
});

export type CreateInvoiceGstInput = z.infer<typeof CreateInvoiceGstInputSchema>;

export const CreateInvoiceInputSchema = z.object({
  shopId: z.string().min(1),
  customer: z.object({
    customerId: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(80),
    phone: z.string().trim().min(7).max(20),
    address: z.string().trim().max(240).optional(),
  }),
  items: z.array(CreateInvoiceItemSchema).min(1).max(100),
  specialNotes: z.string().trim().max(500).optional(),
  gst: CreateInvoiceGstInputSchema.optional(),
});

export type CreateInvoiceInput = z.infer<typeof CreateInvoiceInputSchema>;

/**
 * Per-shop sequential invoice number. Format: {shopCode}-{YYYY}-{seq}
 *   e.g. DNL01-2026-000123
 * The counter lives at /counters/invoice_{shopId} and is incremented in a
 * Firestore transaction inside createInvoice.
 */
export const InvoiceNumberSchema = z
  .string()
  .regex(/^[A-Z0-9]{2,8}-\d{4}-\d{1,8}$/u, "Invalid invoice number format");

export const InvoiceDocSchema = z.object({
  invoiceId: z.string().min(1),
  invoiceNumber: InvoiceNumberSchema,
  shopId: z.string().min(1),
  shopName: z.string().min(1),
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  customerPhone: z.string().min(1),
  customerAddress: z.string().optional(),
  assignedPickupBoyUid: z.string().min(1).optional(),
  pickupBoyName: z.string().min(1).optional(),
  assignedPlantId: z.string().min(1).optional(),
  plantName: z.string().min(1).optional(),
  items: z.array(InvoiceItemSchema).min(1),
  totalAmount: MoneySchema,
  /**
   * Shop's own commission (its earning out of `totalAmount`).
   * The platform receives `totalAmount - commissionAmount`. See
   * BLUEPRINT_v2 §16 + computePlatformPayable in shop.ts.
   */
  commissionAmount: MoneySchema,
  netPayable: MoneySchema,
  /** running sum of applied payments; <= netPayable */
  amountPaid: MoneySchema,
  status: OrderStatusSchema,
  paymentStatus: PaymentStatusSchema,
  specialNotes: z.string().optional(),
  /**
   * Optional GST block — present only for corporate / GST invoices
   * (BLUEPRINT_v2 §19). When set, `netPayable` MUST equal
   * `gst.grandTotal`; client + rules enforce this.
   */
  gst: GstBlockSchema.optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  closedAt: z.number().int().nonnegative().optional(),
});

export type InvoiceDoc = z.infer<typeof InvoiceDocSchema>;
