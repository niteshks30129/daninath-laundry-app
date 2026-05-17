import firestore from "@react-native-firebase/firestore";
import {
  AttendanceDocSchema,
  attendanceDateKey,
  type AttendanceMarkerRole,
  type AttendanceStatus,
} from "@laundry/shared";

interface MarkAttendanceArgs {
  employeeId: string;
  status: AttendanceStatus;
  /** Defaults to today's local date if omitted. */
  date?: string;
  markedBy: string;
  markedByRole: AttendanceMarkerRole;
  notes?: string;
}

/**
 * Idempotent attendance write — same (employeeId, date) just overwrites.
 * Doc id == date so a re-mark for the same day replaces (not append).
 */
export async function markAttendance(args: MarkAttendanceArgs): Promise<void> {
  const date = args.date ?? attendanceDateKey();
  const payload = AttendanceDocSchema.parse({
    employeeId: args.employeeId,
    date,
    status: args.status,
    markedBy: args.markedBy,
    markedByRole: args.markedByRole,
    markedAt: Date.now(),
    ...(args.notes ? { notes: args.notes } : {}),
  });
  await firestore()
    .doc(`employees/${args.employeeId}/attendance/${date}`)
    .set(payload);
}
