import { z } from "zod";
import { GstinSchema, StateCodeSchema } from "./customer";

/**
 * Corporate client directory — admin-managed.
 *
 *   /clients/{clientId}                          one doc per client
 *
 * A "client" is a billing party (corporate or individual) that receives
 * quotations and invoices across one or more Nyara Solutions services.
 * Distinct from the per-invoice retail customer baked into the laundry
 * workflow (`invoices.customerName`); corporate clients are kept here so
 * admin can browse a list, edit details, and reuse on future quotations.
 *
 * GstinSchema / StateCodeSchema are re-used from ./customer to keep one
 * source of truth for tax-id validation across both the retail and
 * corporate flows.
 */

export const ClientPhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{7,15}$/u, "Phone must be 7-15 digits, optional leading +");

export const ClientDocSchema = z.object({
  clientId: z.string().min(1),
  /** Contact person name. */
  name: z.string().trim().min(1).max(120),
  /** Optional corporate name when billing to a company. */
  companyName: z.string().trim().max(160).optional(),
  /** GSTIN if registered; required for tax invoices to corporate clients. */
  gstin: GstinSchema.optional(),
  /** Two-digit state code — drives intra- vs inter-state GST on invoices. */
  stateCode: StateCodeSchema.optional(),
  address: z.string().trim().max(400).optional(),
  mobile: ClientPhoneSchema,
  email: z.string().trim().email().optional(),
  notes: z.string().trim().max(500).optional(),
  isActive: z.boolean().default(true),
  createdBy: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});
export type ClientDoc = z.infer<typeof ClientDocSchema>;

/** Form input — id + createdBy + timestamps are filled by the writer. */
export const CreateClientInputSchema = ClientDocSchema.omit({
  clientId: true,
  createdBy: true,
  createdAt: true,
  updatedAt: true,
  isActive: true,
}).extend({
  isActive: z.boolean().optional(),
});
export type CreateClientInput = z.infer<typeof CreateClientInputSchema>;
