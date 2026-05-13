import { z } from "zod";
import { OrderStatusSchema } from "./status";

/**
 * In-app notifications, stored at /notifications/{recipientUid}/items/{auto}.
 * Created by whichever client fires the triggering transition (writer-on-
 * transition pattern). The Spark plan has no Cloud Functions so there is
 * no server fan-out: the client is the source of truth for these writes.
 *
 * The rules require `at: number` on create and an allowlist of
 * {readAt, isRead} on update; everything else is convention enforced by
 * this schema.
 */

export const NotificationKind = {
  InvoiceTransition: "invoice_transition",
  PaymentRecorded: "payment_recorded",
} as const;

export type NotificationKind =
  (typeof NotificationKind)[keyof typeof NotificationKind];

export const NotificationKindSchema = z.enum([
  "invoice_transition",
  "payment_recorded",
]);

export const NotificationDocSchema = z.object({
  notificationId: z.string().min(1),
  kind: NotificationKindSchema,
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(280),

  // Optional invoice context — every v1 notification is invoice-scoped,
  // but we keep these optional so a future "system" kind can omit them.
  invoiceId: z.string().min(1).optional(),
  invoiceNumber: z.string().min(1).optional(),
  fromStatus: OrderStatusSchema.optional(),
  toStatus: OrderStatusSchema.optional(),
  action: z.string().min(1).optional(),

  isRead: z.boolean(),
  at: z.number().int().nonnegative(),
  readAt: z.number().int().nonnegative().optional(),
});

export type NotificationDoc = z.infer<typeof NotificationDocSchema>;
