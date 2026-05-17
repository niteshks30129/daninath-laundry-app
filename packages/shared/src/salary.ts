import { z } from "zod";
import { MoneySchema } from "./invoice";

/**
 * An employee record. Doesn't need a Firebase Auth user — useful for
 * staff who don't have phones / app access. `linkedUid` is filled in
 * if they DO have an app login (typically pickup boys, plant managers).
 *
 * Plant staff are categorised by designation (BLUEPRINT_v2 §25). Pickup
 * boys are managed by — and salaried by — a specific plant, so they
 * carry `plantId` even though they spend most of their day off-plant.
 */
export const EmployeeRoleSchema = z.enum([
  "pickup",
  "plant_manager",
  "plant_supervisor",
  "plant_delivery",
  "plant_ironing",
  "plant_washing",
  "plant_other",
  "shop_staff",
  "admin_staff",
]);
export type EmployeeRole = z.infer<typeof EmployeeRoleSchema>;

/** Subset of EmployeeRole that lives at a plant. Useful for plant-staff queries. */
export const PLANT_EMPLOYEE_ROLES: readonly EmployeeRole[] = [
  "pickup",
  "plant_manager",
  "plant_supervisor",
  "plant_delivery",
  "plant_ironing",
  "plant_washing",
  "plant_other",
];

export function isPlantEmployeeRole(r: EmployeeRole): boolean {
  return (PLANT_EMPLOYEE_ROLES as readonly string[]).includes(r);
}

export const EmployeeDocSchema = z.object({
  employeeId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  role: EmployeeRoleSchema,
  shopId: z.string().min(1).optional(),
  plantId: z.string().min(1).optional(),
  baseSalary: MoneySchema,
  joinedAt: z.number().int().nonnegative(),
  isActive: z.boolean(),
  linkedUid: z.string().min(1).optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type EmployeeDoc = z.infer<typeof EmployeeDocSchema>;

/** YYYY-MM month key for salary period. */
export const MonthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u, "Must be YYYY-MM");

export const RecordSalaryPaymentInputSchema = z.object({
  employeeId: z.string().min(1),
  amount: MoneySchema.refine((n) => n > 0, "amount must be > 0"),
  forMonth: MonthKeySchema,
  paidAt: z.number().int().nonnegative(),
  method: z.enum(["cash", "bank"]).default("cash"),
  remarks: z.string().trim().max(500).optional(),
});

export type RecordSalaryPaymentInput = z.infer<typeof RecordSalaryPaymentInputSchema>;

export const SalaryPaymentDocSchema = RecordSalaryPaymentInputSchema.and(
  z.object({
    salaryPaymentId: z.string().min(1),
    byUid: z.string().min(1),
    at: z.number().int().nonnegative(),
  }),
);

export type SalaryPaymentDoc = z.infer<typeof SalaryPaymentDocSchema>;

/** Pure helper — admin dashboard "salary due this month" indicator. */
export function salaryDueForMonth(
  employee: Pick<EmployeeDoc, "baseSalary" | "isActive">,
  paidThisMonth: number,
): number {
  if (!employee.isActive) return 0;
  return Math.max(0, Math.round((employee.baseSalary - paidThisMonth) * 100) / 100);
}
