import { z } from "zod";

/**
 * The four primary roles in the system. Stored as a Firebase Auth
 * custom claim and echoed on the /users/{uid} document.
 */
export const Role = {
  Admin: "admin",
  Shop: "shop",
  Pickup: "pickup",
  Plant: "plant",
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const RoleSchema = z.enum(["admin", "shop", "pickup", "plant"]);

export const ALL_ROLES: Role[] = [Role.Admin, Role.Shop, Role.Pickup, Role.Plant];
