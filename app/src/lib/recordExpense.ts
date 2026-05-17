import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  RecordExpenseInputSchema,
  type RecordExpenseInput,
} from "@laundry/shared";
import { round2 } from "@/lib/money";

/**
 * Records an operating expense (BLUEPRINT_v2 §20 / Phase 13).
 *
 * Two writes in one Firestore transaction:
 *   1. /expenses/{auto}   new doc (append-only)
 *   2. /auditLogs/{auto}  audit trail with TTL
 */

export interface RecordExpenseArgs extends RecordExpenseInput {
  caller: { uid: string; role: "admin"; name: string };
}

export interface RecordExpenseResult {
  expenseId: string;
  createdAt: number;
}

export async function recordExpense(
  args: RecordExpenseArgs,
): Promise<RecordExpenseResult> {
  const { caller, ...input } = args;
  const parsed = RecordExpenseInputSchema.parse({
    ...input,
    amount: round2(input.amount),
  });

  const db = firestore();
  const expenseRef = db.collection("expenses").doc();
  const auditRef = db.collection("auditLogs").doc();
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    tx.set(expenseRef, {
      expenseId: expenseRef.id,
      scope: parsed.scope,
      ...(parsed.shopId ? { shopId: parsed.shopId } : {}),
      ...(parsed.plantId ? { plantId: parsed.plantId } : {}),
      category: parsed.category,
      amount: parsed.amount,
      paidAt: parsed.paidAt,
      method: parsed.method,
      ...(parsed.note ? { note: parsed.note } : {}),
      byUid: caller.uid,
      createdAt: now,
    });

    tx.set(auditRef, {
      action: "recordExpense",
      byUid: caller.uid,
      byRole: caller.role,
      expenseId: expenseRef.id,
      scope: parsed.scope,
      category: parsed.category,
      amount: parsed.amount,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });
  });

  return { expenseId: expenseRef.id, createdAt: now };
}
