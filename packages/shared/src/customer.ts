import { z } from "zod";
import { PhoneSchema } from "./user";

export const CustomerType = {
  Retail: "retail",
  Corporate: "corporate",
} as const;

export type CustomerType = (typeof CustomerType)[keyof typeof CustomerType];

export const CustomerTypeSchema = z.enum(["retail", "corporate"]);

/**
 * Indian GSTIN: 15 chars. 2-digit state code + 10-char PAN + entity-no +
 * 'Z' + check-digit. We validate shape, not the checksum.
 */
export const GstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/u,
    "Invalid GSTIN format (expect 15-char GSTIN)",
  );

/** 2-digit state code, used for CGST+SGST vs IGST decision. */
export const StateCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{2}$/u, "State code must be a 2-digit string");

export const CustomerDocSchema = z
  .object({
    customerId: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    phone: PhoneSchema,
    address: z.string().trim().max(240).optional(),
    type: CustomerTypeSchema,
    email: z.string().email().optional(),
    gstin: GstinSchema.optional(),
    stateCode: StateCodeSchema.optional(),
    /** denormalised — last shop that served this customer; used to scope wallet reads */
    lastShopId: z.string().min(1).optional(),
    createdAt: z.number().int().nonnegative(),
    createdBy: z.string().min(1),
    updatedAt: z.number().int().nonnegative().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "corporate") {
      if (!data.gstin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: "gstin is required for corporate customers",
        });
      }
      if (!data.stateCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["stateCode"],
          message: "stateCode is required for corporate customers",
        });
      }
    }
  });

export type CustomerDoc = z.infer<typeof CustomerDocSchema>;

export const CreateCustomerInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    phone: PhoneSchema,
    address: z.string().trim().max(240).optional(),
    type: CustomerTypeSchema.default("retail"),
    email: z.string().email().optional(),
    gstin: GstinSchema.optional(),
    stateCode: StateCodeSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.type === "corporate" && !data.gstin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["gstin"],
        message: "gstin is required for corporate customers",
      });
    }
  });

export type CreateCustomerInput = z.infer<typeof CreateCustomerInputSchema>;
