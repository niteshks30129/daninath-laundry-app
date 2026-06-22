import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  InvoiceDocSchema,
  type InvoiceDoc,
  type PaymentMethod,
} from "@laundry/shared";
import { round2 } from "@/lib/money";
import type { TransitionCaller } from "@/lib/invoiceTransitions";

/**
 * Records a payment against an invoice. Partial payments are allowed:
 *   - amountPaid strictly increases
 *   - newAmountPaid must stay <= totalAmount (the customer-facing bill)
 *   - paymentStatus becomes 'partial' until the call that closes the
 *     balance, at which point paymentStatus -> 'settled' and the order
 *     status flips RECEIVED_AT_SHOP -> PAYMENT_SETTLED.
 *
 * Note: the customer always pays the gross totalAmount (rate-card price ×
 * qty). Platform commission is settled out-of-band between shop and
 * platform and never affects what the customer hands over. We deliberately
 * track payments against `totalAmount`, not `netPayable`.
 *
 * Side effects (all atomic, inside one Firestore transaction):
 *   1. invoice update (amountPaid, paymentStatus, optionally status)
 *   2. /invoices/{id}/payments/{auto} subcoll doc with balanceAfter ==
 *      the invoice's new amountPaid (rule cross-checks this with get())
 *   3. statusHistory entry only when status actually changes
 *   4. auditLog entry always
 */

export interface RecordPaymentArgs {
  caller: TransitionCaller;
  invoiceId: string;
  amount: number;
  method: PaymentMethod;
  remarks?: string;
}

export interface RecordPaymentResult {
  newAmountPaid: number;
  newPaymentStatus: "partial" | "settled";
  closed: boolean;
}

export class PaymentExceedsBalanceError extends Error {
  constructor(
    public readonly invoiceId: string,
    public readonly balance: number,
    public readonly attempted: number
  ) {
    super(
      `Payment ${attempted} exceeds remaining balance ${balance} for ${invoiceId}.`
    );
  }
}

export async function recordPayment(
  args: RecordPaymentArgs
): Promise<RecordPaymentResult> {
  if (!(args.amount > 0)) {
    throw new Error("Payment amount must be greater than 0.");
  }

  const db = firestore();
  const invoiceRef = db.doc(`invoices/${args.invoiceId}`);
  const paymentRef = invoiceRef.collection("payments").doc();
  const auditRef = db.collection("auditLogs").doc();
  const statusHistoryRef = invoiceRef.collection("statusHistory").doc();

  return (await db.runTransaction(async (tx) => {
    const snap = await tx.get(invoiceRef);
    if (!snap.exists) {
      throw new Error(`Invoice ${args.invoiceId} not found.`);
    }
    const parsed = InvoiceDocSchema.safeParse(snap.data());
    if (!parsed.success) {
      throw new Error(`Invoice ${args.invoiceId} is malformed.`);
    }
    const inv: InvoiceDoc = parsed.data;
    // v3 deliver-first: payment is collected against a DELIVERED_TO_CUSTOMER
    // invoice. Back-compat: the old pay-first flow records against
    // RECEIVED_AT_SHOP. Both are accepted.
    if (
      inv.status !== "RECEIVED_AT_SHOP" &&
      inv.status !== "DELIVERED_TO_CUSTOMER"
    ) {
      throw new Error(
        `Invoice ${args.invoiceId} must be at the shop or delivered to accept payment (got ${inv.status}).`
      );
    }
    if (inv.paymentStatus === "settled") {
      throw new Error("Invoice is already settled.");
    }

    const newAmountPaid = round2(inv.amountPaid + args.amount);
    if (newAmountPaid > inv.totalAmount) {
      throw new PaymentExceedsBalanceError(
        args.invoiceId,
        round2(inv.totalAmount - inv.amountPaid),
        args.amount
      );
    }

    const closed = newAmountPaid === inv.totalAmount;
    const newPaymentStatus: "partial" | "settled" = closed
      ? "settled"
      : "partial";
    // Pay-first (back-compat): the closing payment flips RECEIVED_AT_SHOP ->
    // PAYMENT_SETTLED. Deliver-first: the order status never changes on
    // payment — it stays DELIVERED_TO_CUSTOMER (even when fully settled).
    const statusChanges = inv.status === "RECEIVED_AT_SHOP" && closed;
    const newStatus = statusChanges ? "PAYMENT_SETTLED" : inv.status;
    const now = Date.now();

    // 1. invoice update
    tx.update(invoiceRef, {
      amountPaid: newAmountPaid,
      paymentStatus: newPaymentStatus,
      status: newStatus,
      updatedAt: now,
    });

    // 2. payment subcollection doc. paymentId mirrors the doc id so the
    //    PaymentDocSchema parses cleanly downstream.
    //    `collectedByRole` is "shop" here because the shop counter took
    //    the cash. Phase-10 secondary flow (pickup boy collects at the
    //    customer's door) will route through its own helper and set
    //    "pickup". Reports in BLUEPRINT_v2 §17 split balances by this.
    tx.set(paymentRef, {
      paymentId: paymentRef.id,
      invoiceId: args.invoiceId,
      amount: round2(args.amount),
      method: args.method,
      collectedByRole: "shop",
      balanceAfter: newAmountPaid,
      byUid: args.caller.uid,
      at: now,
      ...(args.remarks ? { remarks: args.remarks } : {}),
    });

    // 3. statusHistory entry only when the order status actually changed
    //    (pay-first closing payment). Deliver-first payments leave status
    //    untouched, so no history row is written for them.
    if (statusChanges) {
      tx.set(statusHistoryRef, {
        from: inv.status,
        to: newStatus,
        action: "recordPayment",
        byUid: args.caller.uid,
        byRole: args.caller.role,
        at: now,
      });
    }

    // 4. auditLog — always, even for partial payments, so admin can
    //    audit every money movement (not just the closing one).
    tx.set(auditRef, {
      action: "recordPayment",
      byUid: args.caller.uid,
      byRole: args.caller.role,
      invoiceId: args.invoiceId,
      from: inv.status,
      to: newStatus,
      amount: round2(args.amount),
      balanceAfter: newAmountPaid,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });

    return {
      newAmountPaid,
      newPaymentStatus,
      closed,
    };
  })) as RecordPaymentResult;
}
