import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  EmployeeDocSchema,
  type EmployeeDoc,
} from "@laundry/shared";
import { round2 } from "@/lib/money";

/**
 * Creates an employee record (BLUEPRINT_v2 §20 / Phase 13).
 *
 * Writes:
 *   1. /employees/{employeeId}   new doc
 *   2. /auditLogs/{auto}         audit trail with TTL
 *
 * `employeeId` is pre-allocated by Firestore so we can mirror it on the
 * doc body (rule requires `employeeId == doc path`).
 */

export interface CreateEmployeeArgs {
  caller: { uid: string; role: "admin" | "plant"; name: string };
  input: Omit<EmployeeDoc, "employeeId" | "createdBy" | "createdAt" | "updatedAt">;
}

export interface CreateEmployeeResult {
  employeeId: string;
  createdAt: number;
}

export async function recordEmployee(
  args: CreateEmployeeArgs,
): Promise<CreateEmployeeResult> {
  const db = firestore();
  const employeeRef = db.collection("employees").doc();
  const auditRef = db.collection("auditLogs").doc();
  const now = Date.now();

  const doc: EmployeeDoc = EmployeeDocSchema.parse({
    employeeId: employeeRef.id,
    ...args.input,
    baseSalary: round2(args.input.baseSalary),
    createdBy: args.caller.uid,
    createdAt: now,
  });

  await db.runTransaction(async (tx) => {
    tx.set(employeeRef, doc);
    tx.set(auditRef, {
      action: "createEmployee",
      byUid: args.caller.uid,
      byRole: args.caller.role,
      employeeId: employeeRef.id,
      plantId: doc.plantId ?? null,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });
  });

  return { employeeId: employeeRef.id, createdAt: now };
}
