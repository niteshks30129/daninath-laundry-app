import { z } from "zod";

/**
 * Daily attendance for plant / pickup / shop employees.
 *
 *   /employees/{employeeId}/attendance/{YYYY-MM-DD}
 *
 * One doc per employee per day. Doc id is the date key — guarantees one
 * record per day per employee without needing a query+merge.
 *
 * Who can mark:
 *   - admin   : any employee
 *   - plant   : employees with employeeDoc.plantId == caller's plantId
 *   - self    : the user whose uid == employeeDoc.linkedUid
 *               (only for status="present" / "half-day"; not absent / leave)
 */
export const AttendanceStatusSchema = z.enum([
  "present",
  "absent",
  "half-day",
  "leave",
  // Optional flags that drive salary calculation:
  //   weekoff = scheduled day off (e.g. Sunday). Paid only if the
  //             employee's salaryConfig.paidWeekoffs is true.
  //   holiday = company-declared holiday. Paid only if the employee's
  //             salaryConfig.paidHolidays is true.
  // Admin/plant can mark these; self-checkin cannot.
  "weekoff",
  "holiday",
]);
export type AttendanceStatus = z.infer<typeof AttendanceStatusSchema>;

export const AttendanceMarkerRoleSchema = z.enum(["admin", "plant", "self"]);
export type AttendanceMarkerRole = z.infer<typeof AttendanceMarkerRoleSchema>;

/** Date key: YYYY-MM-DD in local time. Doc id mirrors this string. */
export const AttendanceDateKeySchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/u, "Must be YYYY-MM-DD");

export const AttendanceDocSchema = z.object({
  employeeId: z.string().min(1),
  date: AttendanceDateKeySchema,
  status: AttendanceStatusSchema,
  markedBy: z.string().min(1),
  markedByRole: AttendanceMarkerRoleSchema,
  markedAt: z.number().int().nonnegative(),
  notes: z.string().trim().max(280).optional(),
});
export type AttendanceDoc = z.infer<typeof AttendanceDocSchema>;

/**
 * Format a Date (or now) as a local YYYY-MM-DD key. Local time matters —
 * attendance is "today on the ground at this plant", not UTC.
 */
export function attendanceDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** YYYY-MM month prefix used for monthly grid queries. */
export function attendanceMonthKey(d: Date = new Date()): string {
  return attendanceDateKey(d).slice(0, 7);
}

/** Short single-char label for grid cells: P / A / H / L / WO / HO. */
export function attendanceShortLabel(s: AttendanceStatus): string {
  switch (s) {
    case "present":
      return "P";
    case "absent":
      return "A";
    case "half-day":
      return "H";
    case "leave":
      return "L";
    case "weekoff":
      return "WO";
    case "holiday":
      return "HO";
  }
}

/** Brand colour per status — re-used by grid cells + chips. */
export function attendanceColor(s: AttendanceStatus): string {
  switch (s) {
    case "present":
      return "#16a34a"; // green
    case "absent":
      return "#dc2626"; // red
    case "half-day":
      return "#d97706"; // amber
    case "leave":
      return "#2563eb"; // blue
    case "weekoff":
      return "#6b7280"; // slate gray
    case "holiday":
      return "#a855f7"; // purple
  }
}
