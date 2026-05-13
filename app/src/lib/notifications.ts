import firestore from "@react-native-firebase/firestore";
import type { InvoiceDoc, NotificationKind, OrderStatus } from "@laundry/shared";

/**
 * In-app notifications (writer-on-transition pattern). The Spark plan has
 * no Cloud Functions / FCM-to-user, so the client that just performed the
 * state change is responsible for fanning out invoice events to the right
 * recipients' /notifications/{uid}/items/ inbox.
 *
 * These writes are intentionally non-atomic with the transition transaction:
 *   - the transition must succeed first; if it fails we never notify
 *   - if notifications themselves fail (network, rules), the worst case
 *     is "user doesn't see the bell ping" — they'll still see the invoice
 *     update via their live list query
 *
 * The recipient resolver lives in-process because Firestore rules already
 * permit cross-user notification writes by any active signed-in user.
 */

export type NotificationActorRole = "shop" | "pickup" | "plant" | "admin";

export interface NotificationPayload {
  kind: NotificationKind;
  title: string;
  body: string;
  invoiceId?: string;
  invoiceNumber?: string;
  fromStatus?: OrderStatus;
  toStatus?: OrderStatus;
  action?: string;
}

/**
 * Write a single notification doc. Caller controls the recipient uid.
 * Fire-and-forget — we surface failures via the returned promise so the
 * caller can swallow them with .catch() without aborting the parent flow.
 */
export async function enqueueNotification(
  recipientUid: string,
  payload: NotificationPayload
): Promise<void> {
  const ref = firestore()
    .collection(`notifications/${recipientUid}/items`)
    .doc();
  await ref.set({
    notificationId: ref.id,
    kind: payload.kind,
    title: payload.title,
    body: payload.body,
    ...(payload.invoiceId ? { invoiceId: payload.invoiceId } : {}),
    ...(payload.invoiceNumber ? { invoiceNumber: payload.invoiceNumber } : {}),
    ...(payload.fromStatus ? { fromStatus: payload.fromStatus } : {}),
    ...(payload.toStatus ? { toStatus: payload.toStatus } : {}),
    ...(payload.action ? { action: payload.action } : {}),
    isRead: false,
    at: Date.now(),
  });
}

/**
 * Resolve "who needs to know" for a given transition action.
 *
 * Returns an array of recipient uids. The caller (whoever invoked the
 * transition) is excluded so we don't self-notify.
 *
 * For pickup/shop targets we use ids directly on the invoice. For "plant"
 * we do a one-shot query on /users to find every user with role=plant
 * and plantId==invoice.assignedPlantId (a plant can have multiple ops).
 */
export async function recipientsForTransition(
  action: string,
  invoice: InvoiceDoc,
  callerUid: string
): Promise<string[]> {
  const want: Set<NotificationActorRole> = new Set();

  switch (action) {
    case "submitForPickup":
      want.add("pickup");
      break;
    case "verifyHandoverShopToPickup":
      want.add("shop");
      break;
    case "startTransitToPlant":
      want.add("plant");
      break;
    case "verifyHandoverPickupToPlant":
      want.add("shop");
      want.add("pickup");
      break;
    case "startProcessing":
      want.add("shop");
      break;
    case "markReady":
      want.add("pickup");
      break;
    case "dispatchFromPlant":
      want.add("pickup");
      break;
    case "pickupReturnFromPlant":
      want.add("plant");
      want.add("shop");
      break;
    case "startTransitToShop":
      want.add("shop");
      break;
    case "verifyHandoverPickupToShop":
      want.add("pickup");
      break;
    case "recordPayment":
      // Closing payment is interesting to nobody but the shop owner; the
      // partial loop is even less interesting. Skip.
      return [];
    case "markDeliveredToCustomer":
    case "closeInvoice":
      // Terminal-ish; no fan-out.
      return [];
    default:
      return [];
  }

  const uids = new Set<string>();

  if (want.has("shop")) {
    // The user who created the invoice is the shop owner of record.
    if (invoice.createdBy && invoice.createdBy !== callerUid) {
      uids.add(invoice.createdBy);
    }
  }
  if (want.has("pickup") && invoice.assignedPickupBoyUid) {
    if (invoice.assignedPickupBoyUid !== callerUid) {
      uids.add(invoice.assignedPickupBoyUid);
    }
  }
  if (want.has("plant") && invoice.assignedPlantId) {
    const plantUids = await plantUsersFor(invoice.assignedPlantId);
    for (const uid of plantUids) {
      if (uid !== callerUid) uids.add(uid);
    }
  }

  return Array.from(uids);
}

async function plantUsersFor(plantId: string): Promise<string[]> {
  try {
    const snap = await firestore()
      .collection("users")
      .where("role", "==", "plant")
      .where("plantId", "==", plantId)
      .get();
    return snap.docs.map((d) => d.id);
  } catch {
    // Best-effort — if the index isn't there yet or the query fails, we
    // just skip plant notifications. Plant users will still see the
    // invoice in their inbox via the role-scoped list query.
    return [];
  }
}

/**
 * Convenience: resolve recipients for a transition and write one
 * notification per recipient. Returns once all writes settle (rejecting
 * if any individual write throws — callers can swallow with .catch()).
 */
export async function notifyTransition(args: {
  invoice: InvoiceDoc;
  action: string;
  callerUid: string;
  fromStatus: OrderStatus;
  toStatus: OrderStatus;
}): Promise<void> {
  const recipients = await recipientsForTransition(
    args.action,
    args.invoice,
    args.callerUid
  );
  if (recipients.length === 0) return;

  const { title, body } = describeTransition(args);
  await Promise.all(
    recipients.map((uid) =>
      enqueueNotification(uid, {
        kind: "invoice_transition",
        title,
        body,
        invoiceId: args.invoice.invoiceId,
        invoiceNumber: args.invoice.invoiceNumber,
        fromStatus: args.fromStatus,
        toStatus: args.toStatus,
        action: args.action,
      })
    )
  );
}

function describeTransition(args: {
  invoice: InvoiceDoc;
  action: string;
  fromStatus: OrderStatus;
  toStatus: OrderStatus;
}): { title: string; body: string } {
  const num = args.invoice.invoiceNumber;
  switch (args.action) {
    case "submitForPickup":
      return {
        title: "New pickup assigned",
        body: `${num} is waiting for you at ${args.invoice.shopName}.`,
      };
    case "verifyHandoverShopToPickup":
      return {
        title: "Order picked up",
        body: `${num} has been collected from your shop.`,
      };
    case "startTransitToPlant":
      return {
        title: "Order on the way",
        body: `${num} is heading to ${args.invoice.plantName ?? "your plant"}.`,
      };
    case "verifyHandoverPickupToPlant":
      return {
        title: "Plant received order",
        body: `${num} is now at ${args.invoice.plantName ?? "the plant"}.`,
      };
    case "startProcessing":
      return {
        title: "Processing started",
        body: `${num} is being processed at ${args.invoice.plantName ?? "the plant"}.`,
      };
    case "markReady":
      return {
        title: "Order ready",
        body: `${num} is ready for pickup at ${args.invoice.plantName ?? "the plant"}.`,
      };
    case "dispatchFromPlant":
      return {
        title: "Order dispatched",
        body: `${num} has left the plant; pick it up for return transit.`,
      };
    case "pickupReturnFromPlant":
      return {
        title: "Pickup confirmed return",
        body: `${num} is back with the pickup boy.`,
      };
    case "startTransitToShop":
      return {
        title: "Order coming back",
        body: `${num} is on the way back to your shop.`,
      };
    case "verifyHandoverPickupToShop":
      return {
        title: "Shop received order",
        body: `${num} has been confirmed at the shop.`,
      };
    default:
      return {
        title: "Invoice updated",
        body: `${num}: ${args.fromStatus} → ${args.toStatus}`,
      };
  }
}
