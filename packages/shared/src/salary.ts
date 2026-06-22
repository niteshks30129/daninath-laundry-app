import { z } from "zod";
import { MoneySchema } from "./invoice";
import {
  attendanceMonthKey,
  type AttendanceDoc,
  type AttendanceStatus,
} from "./attendance";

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
  "plant_cashier",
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
  "plant_cashier",
  "plant_delivery",
  "plant_ironing",
  "plant_washing",
  "plant_other",
];

/**
 * Subset of plant employees who can receive cash from pickup boys (the
 * dual-deposit option: pickup → plant general OR pickup → specific
 * cashier). Today only "plant_cashier"; widened later if needed.
 */
export const CASH_RECEIVER_ROLES: readonly EmployeeRole[] = ["plant_cashier"];

export function isCashReceiverRole(r: EmployeeRole): boolean {
  return (CASH_RECEIVER_ROLES as readonly string[]).includes(r);
}

export function isPlantEmployeeRole(r: EmployeeRole): boolean {
  return (PLANT_EMPLOYEE_ROLES as readonly string[]).includes(r);
}

/**
 * Per-employee salary calculation config. Drives `computeMonthlyEarnedSalary`:
 *   - `paidWeekoffs`     : a day marked as `weekoff` (or an UNMARKED day
 *                          whose weekday is in `weekoffWeekdays`) counts
 *                          as a full paid day. Default true.
 *   - `paidHolidays`     : a day marked as `holiday` counts as paid.
 *                          Default true.
 *   - `weekoffWeekdays`  : weekdays where unmarked days default to a
 *                          weekoff (0=Sun, 6=Sat). Default [0].
 *   - `paidLeaves`       : whether marked `leave` is paid. Default true.
 *
 * The shape is optional on EmployeeDoc so older employees without it
 * fall back to defaults (everything paid, Sunday is weekoff). New
 * employees created from EditEmployeeScreen always carry an explicit
 * config so admin's choice is the source of truth.
 */
export const SalaryConfigSchema = z.object({
  paidWeekoffs: z.boolean().default(true),
  paidHolidays: z.boolean().default(true),
  paidLeaves: z.boolean().default(true),
  weekoffWeekdays: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .default([0]),
});
export type SalaryConfig = z.infer<typeof SalaryConfigSchema>;

export const DEFAULT_SALARY_CONFIG: SalaryConfig = {
  paidWeekoffs: true,
  paidHolidays: true,
  paidLeaves: true,
  weekoffWeekdays: [0],
};

export const EmployeeDocSchema = z.object({
  employeeId: z.string().min(1),
  name: z.string().trim().min(1).max(120),
  role: EmployeeRoleSchema,
  shopId: z.string().min(1).optional(),
  plantId: z.string().min(1).optional(),
  baseSalary: MoneySchema,
  /** Per-employee salary policy. Absent = use DEFAULT_SALARY_CONFIG. */
  salaryConfig: SalaryConfigSchema.optional(),
  joinedAt: z.number().int().nonnegative(),
  isActive: z.boolean(),
  linkedUid: z.string().min(1).optional(),
  createdBy: z.string().min(1),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type EmployeeDoc = z.infer<typeof EmployeeDocSchema>;

export function resolveSalaryConfig(
  emp: Pick<EmployeeDoc, "salaryConfig">,
): SalaryConfig {
  return emp.salaryConfig ?? DEFAULT_SALARY_CONFIG;
}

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

/** Pure helper — admin dashboard "salary due this month" indicator.
 *
 * `earnedThisMonth` should be the output of `computeMonthlyEarnedSalary`
 * (attendance-aware). For employees without a `salaryConfig` set, callers
 * may still pass `employee.baseSalary` to preserve the v1 behaviour.
 */
export function salaryDueForMonth(
  employee: Pick<EmployeeDoc, "isActive">,
  earnedThisMonth: number,
  paidThisMonth: number,
): number {
  if (!employee.isActive) return 0;
  return Math.max(
    0,
    Math.round((earnedThisMonth - paidThisMonth) * 100) / 100,
  );
}

/* -------- Monthly earned-salary computation (attendance-aware) -------- */

/** Per-day status counts in a month. */
export interface MonthlyAttendanceBreakdown {
  present: number;
  halfDay: number;
  leave: number;
  absent: number;
  weekoff: number;
  holiday: number;
  unmarked: number;
}

export interface MonthlySalaryComputation {
  /** "YYYY-MM" the computation is for. */
  monthKey: string;
  /** Calendar days in the month (28..31). */
  daysInMonth: number;
  /**
   * Sum of paid-day weights across the month.
   * present=1, half-day=0.5, paid-leave=1, weekoff (if paidWeekoffs)=1,
   * holiday (if paidHolidays)=1, absent=0, unmarked-on-weekoff-weekday
   * (if paidWeekoffs)=1, unmarked-on-working-day=0.
   */
  paidDays: number;
  /** baseSalary × paidDays / daysInMonth, rounded to 2 decimals. */
  earnedSalary: number;
  /** Raw status counts for display + payslip table. */
  breakdown: MonthlyAttendanceBreakdown;
}

/** Per-status weight; honours per-employee config. */
function statusWeight(
  status: AttendanceStatus,
  config: SalaryConfig,
): number {
  switch (status) {
    case "present":
      return 1;
    case "half-day":
      return 0.5;
    case "leave":
      return config.paidLeaves ? 1 : 0;
    case "weekoff":
      return config.paidWeekoffs ? 1 : 0;
    case "holiday":
      return config.paidHolidays ? 1 : 0;
    case "absent":
      return 0;
  }
}

/**
 * Compute attendance-driven earned salary for `monthKey` (YYYY-MM).
 *
 *   paidDays = Σ over each day of month of:
 *     status === marked    → statusWeight(status, config)
 *     status === unmarked  → (dayOfWeek in weekoffWeekdays && paidWeekoffs) ? 1 : 0
 *
 *   earnedSalary = round2(baseSalary × paidDays / daysInMonth)
 *
 * `attendance` is the map of date → AttendanceDoc that the caller has
 * already loaded (typical: live subcollection snapshot scoped to the
 * month). Missing entries are treated as "unmarked".
 */
export function computeMonthlyEarnedSalary(
  employee: Pick<EmployeeDoc, "baseSalary" | "salaryConfig">,
  attendance: Record<string, Pick<AttendanceDoc, "status">>,
  monthKey: string = attendanceMonthKey(),
): MonthlySalaryComputation {
  const config = resolveSalaryConfig(employee);
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const monthIdx0 = Number(mStr) - 1;
  const daysInMonth = new Date(year, monthIdx0 + 1, 0).getDate();

  const breakdown: MonthlyAttendanceBreakdown = {
    present: 0,
    halfDay: 0,
    leave: 0,
    absent: 0,
    weekoff: 0,
    holiday: 0,
    unmarked: 0,
  };
  let paidDays = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, "0");
    const dateKey = `${monthKey}-${dd}`;
    const att = attendance[dateKey];
    if (att) {
      switch (att.status) {
        case "present":
          breakdown.present++;
          break;
        case "half-day":
          breakdown.halfDay++;
          break;
        case "leave":
          breakdown.leave++;
          break;
        case "absent":
          breakdown.absent++;
          break;
        case "weekoff":
          breakdown.weekoff++;
          break;
        case "holiday":
          breakdown.holiday++;
          break;
      }
      paidDays += statusWeight(att.status, config);
    } else {
      // Unmarked day. If the weekday matches the employee's configured
      // weekoff weekday(s), treat it as an implicit weekoff so admin
      // doesn't have to mark every Sunday by hand. Otherwise unmarked
      // counts as absent (0) — payroll forces admin to mark working days.
      const wday = new Date(year, monthIdx0, day).getDay();
      if (config.weekoffWeekdays.includes(wday)) {
        breakdown.weekoff++;
        if (config.paidWeekoffs) paidDays += 1;
      } else {
        breakdown.unmarked++;
      }
    }
  }

  const earnedSalary =
    Math.round(((employee.baseSalary * paidDays) / daysInMonth) * 100) / 100;

  return {
    monthKey,
    daysInMonth,
    paidDays: Math.round(paidDays * 100) / 100,
    earnedSalary,
    breakdown,
  };
}
