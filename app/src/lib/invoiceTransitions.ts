import firestore from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  InvoiceDocSchema,
  type InvoiceDoc,
  type OrderStatus,
} from "@laundry/shared";
import { notifyTransition } from "@/lib/notifications";

/**
 * Atomic state-machine transitions for invoices. Each function:
 *   1. reads the invoice in a Firestore transaction,
 *   2. validates the from-status client-side (defense in depth — the rule
 *      engine is the authoritative gate),
 *   3. writes the invoice update + statusHistory + (optional) handover +
 *      auditLog atomically.
 *
 * Rule failures bubble up as Firestore errors with a "permission-denied"
 * code; callers should map them to a friendly message.
 */

export type TransitionRole = "shop" | "pickup" | "plant" | "admin";

export interface TransitionCaller {
  uid: string;
  role: TransitionRole;
  name: string;
}

interface BaseArgs {
  caller: TransitionCaller;
  invoiceId: string;
}

export class InvalidStateError extends Error {
  constructor(
    public readonly invoiceId: string,
    public readonly current: OrderStatus,
    public readonly expected: OrderStatus | OrderStatus[]
  ) {
    super(
      `Invoice ${invoiceId} is in status ${current}; expected ${
        Array.isArray(expected) ? expected.join(" or ") : expected
      }.`
    );
  }
}

/** Transition T1 — shop submits a new invoice for pickup. */
export async function submitForPickup(
  args: BaseArgs & { pickupBoy: { uid: string; name: string } }
): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "CREATED",
    nextStatus: "AWAITING_PICKUP",
    action: "submitForPickup",
    invoicePatch: {
      assignedPickupBoyUid: args.pickupBoy.uid,
      pickupBoyName: args.pickupBoy.name,
    },
  });
}

/** Transition T2 — pickup verifies the shop-to-pickup handover. */
export async function verifyHandoverShopToPickup(
  args: BaseArgs & {
    expectedQty: number;
    receivedQty: number;
    notes?: string;
  }
): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "AWAITING_PICKUP",
    nextStatus: "RECEIVED_FROM_SHOP",
    action: "verifyHandoverShopToPickup",
    handover: {
      stage: "shop_to_pickup",
      expectedQty: args.expectedQty,
      receivedQty: args.receivedQty,
      mismatch: args.expectedQty !== args.receivedQty,
      ...(args.notes ? { notes: args.notes } : {}),
    },
  });
}

/** Transition T3 — pickup assigns a plant and starts transit. */
export async function startTransitToPlant(
  args: BaseArgs & { plant: { plantId: string; name: string } }
): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "RECEIVED_FROM_SHOP",
    nextStatus: "IN_TRANSIT_TO_PLANT",
    action: "startTransitToPlant",
    invoicePatch: {
      assignedPlantId: args.plant.plantId,
      plantName: args.plant.name,
    },
  });
}

/** Transition T4 — plant verifies the pickup-to-plant handover. */
export async function verifyHandoverPickupToPlant(
  args: BaseArgs & {
    expectedQty: number;
    receivedQty: number;
    notes?: string;
  }
): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "IN_TRANSIT_TO_PLANT",
    nextStatus: "RECEIVED_AT_PLANT",
    action: "verifyHandoverPickupToPlant",
    handover: {
      stage: "pickup_to_plant",
      expectedQty: args.expectedQty,
      receivedQty: args.receivedQty,
      mismatch: args.expectedQty !== args.receivedQty,
      ...(args.notes ? { notes: args.notes } : {}),
    },
  });
}

/** Transition T5 — plant starts processing the order. */
export async function startProcessing(args: BaseArgs): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "RECEIVED_AT_PLANT",
    nextStatus: "PROCESSING",
    action: "startProcessing",
  });
}

/** Transition T6 — plant marks the order ready for dispatch. */
export async function markReady(args: BaseArgs): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "PROCESSING",
    nextStatus: "READY",
    action: "markReady",
  });
}

/** Transition T7 — plant dispatches the order back to pickup. */
export async function dispatchFromPlant(args: BaseArgs): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "READY",
    nextStatus: "DISPATCHED_FROM_PLANT",
    action: "dispatchFromPlant",
  });
}

/** Transition T8 — pickup verifies the plant-to-pickup handover. */
export async function pickupReturnFromPlant(
  args: BaseArgs & {
    expectedQty: number;
    receivedQty: number;
    notes?: string;
  }
): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "DISPATCHED_FROM_PLANT",
    nextStatus: "RECEIVED_FROM_PLANT",
    action: "pickupReturnFromPlant",
    handover: {
      stage: "plant_to_pickup",
      expectedQty: args.expectedQty,
      receivedQty: args.receivedQty,
      mismatch: args.expectedQty !== args.receivedQty,
      ...(args.notes ? { notes: args.notes } : {}),
    },
  });
}

/** Transition T9 — pickup starts transit back to the shop. */
export async function startTransitToShop(args: BaseArgs): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "RECEIVED_FROM_PLANT",
    nextStatus: "IN_TRANSIT_TO_SHOP",
    action: "startTransitToShop",
  });
}

/** Transition T10 — shop verifies the pickup-to-shop handover on return. */
export async function verifyHandoverPickupToShop(
  args: BaseArgs & {
    expectedQty: number;
    receivedQty: number;
    notes?: string;
  }
): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "IN_TRANSIT_TO_SHOP",
    nextStatus: "RECEIVED_AT_SHOP",
    action: "verifyHandoverPickupToShop",
    handover: {
      stage: "pickup_to_shop",
      expectedQty: args.expectedQty,
      receivedQty: args.receivedQty,
      mismatch: args.expectedQty !== args.receivedQty,
      ...(args.notes ? { notes: args.notes } : {}),
    },
  });
}

/**
 * Transition T12 — shop hands the order to the customer.
 *
 * v3 deliver-first: allowed straight from RECEIVED_AT_SHOP (no payment
 * required — udhaar). Also accepts PAYMENT_SETTLED for back-compat with the
 * old pay-first flow / in-flight invoices that already settled.
 */
export async function markDeliveredToCustomer(args: BaseArgs): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: ["RECEIVED_AT_SHOP", "PAYMENT_SETTLED"],
    nextStatus: "DELIVERED_TO_CUSTOMER",
    action: "markDeliveredToCustomer",
  });
}

/** Transition T13 — shop (or admin) closes the invoice. Terminal. */
export async function closeInvoice(args: BaseArgs): Promise<void> {
  await runStateChange({
    ...args,
    expectedFrom: "DELIVERED_TO_CUSTOMER",
    nextStatus: "COMPLETED",
    action: "closeInvoice",
  });
}

/**
 * Admin-only emergency cancel.
 * Allowed only from CREATED or AWAITING_PICKUP (before any physical
 * handover has taken place). Accepts an optional reason string that is
 * stored in the statusHistory entry for audit purposes.
 */
export async function cancelInvoice(
  args: BaseArgs & { reason?: string }
): Promise<void> {
  const expectedFrom = await (async () => {
    const snap = await firestore().doc(`invoices/${args.invoiceId}`).get();
    if (!snap.exists) throw new Error(`Invoice ${args.invoiceId} not found.`);
    const parsed = InvoiceDocSchema.safeParse(snap.data());
    if (!parsed.success) throw new Error(`Invoice ${args.invoiceId} is malformed.`);
    const status = parsed.data.status;
    if (status !== "CREATED" && status !== "AWAITING_PICKUP") {
      throw new InvalidStateError(args.invoiceId, status, ["CREATED", "AWAITING_PICKUP"]);
    }
    return status as "CREATED" | "AWAITING_PICKUP";
  })();

  await runStateChange({
    ...args,
    expectedFrom,
    nextStatus: "CANCELLED",
    action: "cancelInvoice",
    ...(args.reason ? { invoicePatch: { cancelReason: args.reason } } : {}),
  });
}

// -----------------------------------------------------------------------
// internal
// -----------------------------------------------------------------------

interface RunArgs {
  caller: TransitionCaller;
  invoiceId: string;
  /** Single status or any-of list the invoice must currently be in. */
  expectedFrom: OrderStatus | OrderStatus[];
  nextStatus: OrderStatus;
  action: string;
  invoicePatch?: Record<string, unknown>;
  handover?: {
    stage: "shop_to_pickup" | "pickup_to_plant" | "plant_to_pickup" | "pickup_to_shop";
    expectedQty: number;
    receivedQty: number;
    mismatch: boolean;
    notes?: string;
  };
}

async function runStateChange(args: RunArgs): Promise<void> {
  const db = firestore();
  const invoiceRef = db.doc(`invoices/${args.invoiceId}`);
  const statusHistoryRef = invoiceRef.collection("statusHistory").doc();
  const handoverRef = args.handover ? invoiceRef.collection("handovers").doc() : null;
  const auditRef = db.collection("auditLogs").doc();

  // Capture the post-update invoice shape so we can fan out notifications
  // after the transaction commits. Notifications are intentionally outside
  // the txn: failure to notify must not roll back a valid state change.
  let mergedInvoice: InvoiceDoc | null = null;
  // Actual from-status resolved inside the txn (expectedFrom may be a list).
  let resolvedFrom: OrderStatus | null = null;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(invoiceRef);
    if (!snap.exists) {
      throw new Error(`Invoice ${args.invoiceId} not found.`);
    }
    const parsed = InvoiceDocSchema.safeParse(snap.data());
    if (!parsed.success) {
      throw new Error(`Invoice ${args.invoiceId} is malformed.`);
    }
    const inv: InvoiceDoc = parsed.data;
    const expectedList = Array.isArray(args.expectedFrom)
      ? args.expectedFrom
      : [args.expectedFrom];
    if (!expectedList.includes(inv.status)) {
      throw new InvalidStateError(args.invoiceId, inv.status, args.expectedFrom);
    }
    // Record the ACTUAL from-status (matters when expectedFrom is a list).
    const fromStatus = inv.status;
    resolvedFrom = fromStatus;

    const now = Date.now();
    tx.update(invoiceRef, {
      status: args.nextStatus,
      updatedAt: now,
      ...(args.invoicePatch ?? {}),
    });
    tx.set(statusHistoryRef, {
      from: fromStatus,
      to: args.nextStatus,
      action: args.action,
      byUid: args.caller.uid,
      byRole: args.caller.role,
      at: now,
    });
    if (handoverRef && args.handover) {
      tx.set(handoverRef, {
        stage: args.handover.stage,
        expectedQty: args.handover.expectedQty,
        receivedQty: args.handover.receivedQty,
        mismatch: args.handover.mismatch,
        ...(args.handover.notes ? { notes: args.handover.notes } : {}),
        byUid: args.caller.uid,
        byRole: args.caller.role,
        at: now,
      });
    }
    tx.set(auditRef, {
      action: args.action,
      byUid: args.caller.uid,
      byRole: args.caller.role,
      invoiceId: args.invoiceId,
      from: fromStatus,
      to: args.nextStatus,
      at: now,
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
    });

    mergedInvoice = {
      ...inv,
      status: args.nextStatus,
      updatedAt: now,
      ...((args.invoicePatch ?? {}) as Partial<InvoiceDoc>),
    } as InvoiceDoc;
  });

  const finalInvoice = mergedInvoice;
  if (finalInvoice) {
    try {
      await notifyTransition({
        invoice: finalInvoice,
        action: args.action,
        callerUid: args.caller.uid,
        fromStatus: resolvedFrom ?? args.nextStatus,
        toStatus: args.nextStatus,
      });
    } catch {
      // Best-effort fan-out — the state change already committed.
    }
  }
}
