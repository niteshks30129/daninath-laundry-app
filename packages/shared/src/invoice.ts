import { z } from "zod";
import { OrderStatusSchema, PaymentStatusSchema } from "./status";
import { LaundryServiceSchema } from "./rateCard";

export const MoneySchema = z
  .number()
  .finite()
  .nonnegative()
  .transform((n) => Math.round(n * 100) / 100);

/**
 * Line item on an invoice. `itemType` is the catalog key (see rateCard.ts)
 * used both to look up the price and to resolve the shop's commission
 * rule; both `rate` and `commissionPerUnit` are snapshotted at creation
 * so later edits don't retro-affect old invoices.
 *
 * `service` is optional on stored docs to keep older test invoices
 * (written before rate-locking landed) parseable — new invoices always
 * carry it.
 */
export const InvoiceItemSchema = z.object({
  itemType: z.string().trim().min(1).max(40),
  service: LaundryServiceSchema.optional(),
  name: z.string().trim().min(1).max(80),
  qty: z.number().int().positive().max(10_000),
  rate: MoneySchema,
  amount: MoneySchema,
  /** snapshot of the shop's commission for this itemType at creation */
  commissionPerUnit: MoneySchema,
  /** qty * commissionPerUnit, snapshot */
  commissionAmount: MoneySchema,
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
  commissionAmount: MoneySchema,
  netPayable: MoneySchema,
  /** running sum of applied payments; <= netPayable */
  amountPaid: MoneySchema,
  status: OrderStatusSchema,
  paymentStatus: PaymentStatusSchema,
  specialNotes: z.string().optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  closedAt: z.number().int().nonnegative().optional(),
});

export type InvoiceDoc = z.infer<typeof InvoiceDocSchema>;
