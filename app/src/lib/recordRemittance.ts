import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  RecordRemittanceInputSchema,
  type RecordRemittanceInput,
} from "@laundry/shared";
import { round2 } from "@/lib/money";
import type { TransitionCaller } from "@/lib/invoiceTransitions";

/**
 * Records a cash handover (BLUEPRINT_v2 §17). Independent of the order
 * state machine — order status is NOT touched. Two writes in one
 * Firestore transaction:
 *   1. /remittances/{auto}   new doc (append-only)
 *   2. /auditLogs/{auto}     audit trail with TTL
 *
 * Valid `(fromRole → toRole)` pairs are enforced both by
 * `RecordRemittanceInputSchema.superRefine` (Zod, client-side) and by
 * Firestore Security Rules (server-side, authoritative).
 */

export interface RecordRemittanceArgs
  extends Omit<RecordRemittanceInput, "fromUid"> {
  caller: TransitionCaller;
}

export interface RecordRemittanceResult {
  remittanceId: string;
  at: number;
}

export async function recordRemittance(
  args: RecordRemittanceArgs,
): Promise<RecordRemittanceResult> {
  const { caller, ...rest } = args;
  const parsed = RecordRemittanceInputSchema.parse({
    ...rest,
    fromUid: caller.uid,
    amount: round2(rest.amount),
  });

  const db = firestore();
  const remittanceRef = db.collection("remittances").doc();
  const auditRef = db.collection("auditLogs").doc();
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    tx.set(remittanceRef, {
      remittanceId: remittanceRef.id,
      fromUid: parsed.fromUid,
      fromRole: parsed.fromRole,
      ...(parsed.fromName ? { fromName: parsed.fromName } : {}),
      ...(parsed.toUid ? { toUid: parsed.toUid } : {}),
      toRole: parsed.toRole,
      amount: parsed.amount,
      method: parsed.method,
      appliesTo: parsed.appliesTo,
      ...(parsed.shopId ? { shopId: parsed.shopId } : {}),
      ...(parsed.shopName ? { shopName: parsed.shopName } : {}),
      ...(parsed.plantId ? { plantId: parsed.plantId } : {}),
      ...(parsed.plantName ? { plantName: parsed.plantName } : {}),
      ...(parsed.cashierEmployeeId
        ? { cashierEmployeeId: parsed.cashierEmployeeId }
        : {}),
      ...(parsed.cashierName ? { cashierName: parsed.cashierName } : {}),
      ...(parsed.cashierUid ? { cashierUid: parsed.cashierUid } : {}),
      ...(parsed.shortfall !== undefined ? { shortfall: round2(parsed.shortfall) } : {}),
      ...(parsed.remarks ? { remarks: parsed.remarks } : {}),
      byUid: caller.uid,
      at: now,
    });

    tx.set(auditRef, {
      action: "recordRemittance",
      byUid: caller.uid,
      byRole: caller.role,
      remittanceId: remittanceRef.id,
      fromRole: parsed.fromRole,
      toRole: parsed.toRole,
      amount: parsed.amount,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });
  });

  return { remittanceId: remittanceRef.id, at: now };
}
