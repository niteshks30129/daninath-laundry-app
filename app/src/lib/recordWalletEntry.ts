import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  RecordWalletEntryInputSchema,
  type RecordWalletEntryInput,
} from "@laundry/shared";

/**
 * Records a wallet entry (credit / debit / refund / manual adjust) and
 * keeps the parent wallet doc's `balance` in sync — both writes inside
 * one Firestore transaction so the invariant
 *   wallet.balance(after) == wallet.balance(before) + entry.delta
 * cannot be observed mid-flight.
 *
 * Wallet doc is auto-created at balance 0 on the first entry.
 *
 * Writes:
 *   1. /wallets/{walletId}                     create-or-update
 *   2. /wallets/{walletId}/entries/{auto}      append-only entry
 *   3. /auditLogs/{auto}                       audit trail with TTL
 */

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Reduce a phone string to a stable wallet id (digits only, no leading 0s collapsed). */
export function normalisePhoneToWalletId(raw: string): string {
  return raw.replace(/\D+/g, "");
}

export interface RecordWalletEntryArgs extends RecordWalletEntryInput {
  caller: { uid: string; role: "admin"; name: string };
}

export interface RecordWalletEntryResult {
  walletId: string;
  entryId: string;
  newBalance: number;
}

export async function recordWalletEntry(
  args: RecordWalletEntryArgs,
): Promise<RecordWalletEntryResult> {
  const { caller, ...input } = args;
  const parsed = RecordWalletEntryInputSchema.parse({
    ...input,
    delta: round2(input.delta),
  });

  const walletId = parsed.customerId;
  const db = firestore();
  const walletRef = db.doc(`wallets/${walletId}`);
  const entryRef = walletRef.collection("entries").doc();
  const auditRef = db.collection("auditLogs").doc();
  const now = Date.now();

  let newBalance = 0;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(walletRef);
    const currentBalance =
      snap.exists && typeof snap.data()?.balance === "number"
        ? (snap.data()?.balance as number)
        : 0;
    newBalance = round2(currentBalance + parsed.delta);

    if (snap.exists) {
      tx.update(walletRef, { balance: newBalance, updatedAt: now });
    } else {
      tx.set(walletRef, {
        customerId: walletId,
        balance: newBalance,
        updatedAt: now,
      });
    }

    tx.set(entryRef, {
      entryId: entryRef.id,
      delta: parsed.delta,
      reason: parsed.reason,
      ...(parsed.invoiceId ? { invoiceId: parsed.invoiceId } : {}),
      ...(parsed.remarks ? { remarks: parsed.remarks } : {}),
      balanceAfter: newBalance,
      byUid: caller.uid,
      at: now,
    });

    tx.set(auditRef, {
      action: "recordWalletEntry",
      byUid: caller.uid,
      byRole: caller.role,
      walletId,
      delta: parsed.delta,
      balanceAfter: newBalance,
      reason: parsed.reason,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });
  });

  return { walletId, entryId: entryRef.id, newBalance };
}
