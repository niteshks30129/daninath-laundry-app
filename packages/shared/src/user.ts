import { z } from "zod";
import { RoleSchema } from "./roles";

export const PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{7,15}$/u, "Phone must be 7-15 digits, optional leading +");

export const UserProfileSchema = z.object({
  uid: z.string().min(1),
  email: z.string().email(),
  name: z.string().trim().min(1).max(80),
  phone: PhoneSchema.optional(),
  role: RoleSchema,
  shopId: z.string().min(1).optional(),
  plantId: z.string().min(1).optional(),
  isActive: z.boolean(),
  fcmTokens: z.array(z.string().min(1)).default([]),
  createdAt: z.number().int().nonnegative(),
  createdBy: z.string().min(1).optional(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

// Callable payloads

export const SetUserRoleInputSchema = z
  .object({
    email: z.string().email(),
    name: z.string().trim().min(1).max(80),
    phone: PhoneSchema.optional(),
    role: RoleSchema,
    shopId: z.string().min(1).optional(),
    plantId: z.string().min(1).optional(),
    tempPassword: z.string().min(8).max(128),
  })
  .superRefine((data, ctx) => {
    if (data.role === "shop" && !data.shopId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["shopId"], message: "shopId is required for role=shop" });
    }
    if (data.role === "plant" && !data.plantId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["plantId"], message: "plantId is required for role=plant" });
    }
  });

export type SetUserRoleInput = z.infer<typeof SetUserRoleInputSchema>;
