import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  RecordSalaryPaymentInputSchema,
  type RecordSalaryPaymentInput,
} from "@laundry/shared";
import { round2 } from "@/lib/money";

/**
 * Records a salary payment to an employee (BLUEPRINT_v2 §20 / Phase 13).
 *
 * Writes (atomic):
 *   1. /employees/{employeeId}/salaryPayments/{auto}   append-only doc
 *   2. /auditLogs/{auto}                                audit trail with TTL
 */

export interface RecordSalaryPaymentArgs extends RecordSalaryPaymentInput {
  caller: { uid: string; role: "admin" | "plant"; name: string };
}

export interface RecordSalaryPaymentResult {
  salaryPaymentId: string;
  at: number;
}

export async function recordSalaryPayment(
  args: RecordSalaryPaymentArgs,
): Promise<RecordSalaryPaymentResult> {
  const { caller, ...input } = args;
  const parsed = RecordSalaryPaymentInputSchema.parse({
    ...input,
    amount: round2(input.amount),
  });

  const db = firestore();
  const payRef = db
    .doc(`employees/${parsed.employeeId}`)
    .collection("salaryPayments")
    .doc();
  const auditRef = db.collection("auditLogs").doc();
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    tx.set(payRef, {
      salaryPaymentId: payRef.id,
      employeeId: parsed.employeeId,
      amount: parsed.amount,
      forMonth: parsed.forMonth,
      paidAt: parsed.paidAt,
      method: parsed.method,
      ...(parsed.remarks ? { remarks: parsed.remarks } : {}),
      byUid: caller.uid,
      at: now,
    });
    tx.set(auditRef, {
      action: "recordSalaryPayment",
      byUid: caller.uid,
      byRole: caller.role,
      employeeId: parsed.employeeId,
      forMonth: parsed.forMonth,
      amount: parsed.amount,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });
  });

  return { salaryPaymentId: payRef.id, at: now };
}
