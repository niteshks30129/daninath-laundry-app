import { z } from "zod";

export const HandoverStage = {
  ShopToPickup: "shop_to_pickup",
  PickupToPlant: "pickup_to_plant",
  PlantToPickup: "plant_to_pickup",
  PickupToShop: "pickup_to_shop",
} as const;

export type HandoverStage = (typeof HandoverStage)[keyof typeof HandoverStage];

export const HandoverStageSchema = z.enum([
  "shop_to_pickup",
  "pickup_to_plant",
  "plant_to_pickup",
  "pickup_to_shop",
]);

export const VerifyHandoverInputSchema = z.object({
  invoiceId: z.string().min(1),
  stage: HandoverStageSchema,
  expectedQty: z.number().int().nonnegative().max(100_000),
  receivedQty: z.number().int().nonnegative().max(100_000),
  remarks: z.string().trim().max(500).optional(),
});

export type VerifyHandoverInput = z.infer<typeof VerifyHandoverInputSchema>;

export const HandoverDocSchema = VerifyHandoverInputSchema.extend({
  handoverId: z.string().min(1),
  mismatch: z.boolean(),
  byUid: z.string().min(1),
  byRole: z.enum(["admin", "shop", "pickup", "plant"]),
  at: z.number().int().nonnegative(),
});

export type HandoverDoc = z.infer<typeof HandoverDocSchema>;
