import { z } from "zod";

/**
 * Plant doc — stored at /plants/{plantId}. Pickup users select from this
 * list to assign a plant on T3 (RECEIVED_FROM_SHOP -> IN_TRANSIT_TO_PLANT).
 *
 * Created and edited by admin only. All active users may read.
 */
export const PlantDocSchema = z.object({
  plantId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{2,8}$/u, "Code must be 2-8 uppercase letters/digits")
    .optional(),
  address: z.string().trim().max(240).optional(),
  isActive: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type PlantDoc = z.infer<typeof PlantDocSchema>;
