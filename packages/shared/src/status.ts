import { z } from "zod";
import { Role } from "./roles";

/**
 * Order lifecycle states. The authoritative state machine lives here so
 * both the client (for UI gating) and Cloud Functions (server-side
 * enforcement) agree on legal transitions.
 *
 * Product rules (v3):
 *   - Admin-only cancellation is allowed from CREATED or AWAITING_PICKUP
 *     (before any physical handover has happened). The cancelled invoice
 *     becomes a terminal record — no further transitions are permitted.
 *   - Deliver-first flow: once the order is back at the shop
 *     (RECEIVED_AT_SHOP) the shop hands it to the customer
 *     (DELIVERED_TO_CUSTOMER) WITHOUT requiring payment — selling on credit
 *     (udhaar) is allowed. Payment is then recorded against the delivered
 *     invoice; partial payments cycle paymentStatus unpaid -> partial ->
 *     settled while the order stays DELIVERED_TO_CUSTOMER. The invoice can
 *     be closed (COMPLETED) even with an outstanding balance.
 *   - Back-compat (v2 pay-first): older clients collect full payment first
 *     (RECEIVED_AT_SHOP -> PAYMENT_SETTLED) and then deliver. Those
 *     transitions are retained so in-flight invoices / not-yet-updated
 *     apps keep working.
 */
export const OrderStatus = {
  Created: "CREATED",
  AwaitingPickup: "AWAITING_PICKUP",
  ReceivedFromShop: "RECEIVED_FROM_SHOP",
  InTransitToPlant: "IN_TRANSIT_TO_PLANT",
  ReceivedAtPlant: "RECEIVED_AT_PLANT",
  Processing: "PROCESSING",
  Ready: "READY",
  DispatchedFromPlant: "DISPATCHED_FROM_PLANT",
  ReceivedFromPlant: "RECEIVED_FROM_PLANT",
  InTransitToShop: "IN_TRANSIT_TO_SHOP",
  ReceivedAtShop: "RECEIVED_AT_SHOP",
  PaymentSettled: "PAYMENT_SETTLED",
  DeliveredToCustomer: "DELIVERED_TO_CUSTOMER",
  Completed: "COMPLETED",
  /** Admin-only terminal state. Set when a bill is cancelled before pickup. */
  Cancelled: "CANCELLED",
} as const;

export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const OrderStatusSchema = z.enum([
  "CREATED",
  "AWAITING_PICKUP",
  "RECEIVED_FROM_SHOP",
  "IN_TRANSIT_TO_PLANT",
  "RECEIVED_AT_PLANT",
  "PROCESSING",
  "READY",
  "DISPATCHED_FROM_PLANT",
  "RECEIVED_FROM_PLANT",
  "IN_TRANSIT_TO_SHOP",
  "RECEIVED_AT_SHOP",
  "PAYMENT_SETTLED",
  "DELIVERED_TO_CUSTOMER",
  "COMPLETED",
  "CANCELLED",
]);

export const PaymentStatus = {
  Unpaid: "unpaid",
  Partial: "partial",
  Settled: "settled",
} as const;

export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export const PaymentStatusSchema = z.enum(["unpaid", "partial", "settled"]);

// ---------------------------------------------------------------------------
// State machine: legal transitions and which role may trigger each.
// ---------------------------------------------------------------------------

export interface TransitionRule {
  from: OrderStatus;
  to: OrderStatus;
  allowedRoles: Role[];
  /** short machine-safe name of the callable that performs this transition */
  action: string;
}

export const TRANSITIONS: ReadonlyArray<TransitionRule> = [
  { from: OrderStatus.Created, to: OrderStatus.AwaitingPickup, allowedRoles: [Role.Shop, Role.Admin], action: "submitForPickup" },

  { from: OrderStatus.AwaitingPickup, to: OrderStatus.ReceivedFromShop, allowedRoles: [Role.Pickup], action: "verifyHandoverShopToPickup" },
  { from: OrderStatus.ReceivedFromShop, to: OrderStatus.InTransitToPlant, allowedRoles: [Role.Pickup], action: "startTransitToPlant" },

  { from: OrderStatus.InTransitToPlant, to: OrderStatus.ReceivedAtPlant, allowedRoles: [Role.Plant], action: "verifyHandoverPickupToPlant" },
  { from: OrderStatus.ReceivedAtPlant, to: OrderStatus.Processing, allowedRoles: [Role.Plant], action: "startProcessing" },
  { from: OrderStatus.Processing, to: OrderStatus.Ready, allowedRoles: [Role.Plant], action: "markReady" },
  { from: OrderStatus.Ready, to: OrderStatus.DispatchedFromPlant, allowedRoles: [Role.Plant], action: "dispatchFromPlant" },

  { from: OrderStatus.DispatchedFromPlant, to: OrderStatus.ReceivedFromPlant, allowedRoles: [Role.Pickup], action: "pickupReturnFromPlant" },
  { from: OrderStatus.ReceivedFromPlant, to: OrderStatus.InTransitToShop, allowedRoles: [Role.Pickup], action: "startTransitToShop" },

  { from: OrderStatus.InTransitToShop, to: OrderStatus.ReceivedAtShop, allowedRoles: [Role.Shop], action: "verifyHandoverPickupToShop" },

  // v3 deliver-first: hand the order to the customer before any payment is
  // collected (udhaar allowed). Payment is recorded afterwards against the
  // DELIVERED_TO_CUSTOMER invoice via the partial-payment loop (status stays
  // put while paymentStatus cycles unpaid -> partial -> settled).
  { from: OrderStatus.ReceivedAtShop, to: OrderStatus.DeliveredToCustomer, allowedRoles: [Role.Shop, Role.Admin], action: "markDeliveredToCustomer" },

  // Back-compat (v2 pay-first): older clients close the balance first
  // (RECEIVED_AT_SHOP -> PAYMENT_SETTLED) and then deliver. The partial loop
  // for those clients keeps status at RECEIVED_AT_SHOP until this closing
  // transition fires. Retained so not-yet-updated apps keep working.
  { from: OrderStatus.ReceivedAtShop, to: OrderStatus.PaymentSettled, allowedRoles: [Role.Shop], action: "recordPayment" },
  { from: OrderStatus.PaymentSettled, to: OrderStatus.DeliveredToCustomer, allowedRoles: [Role.Shop, Role.Admin], action: "markDeliveredToCustomer" },

  // Close — allowed even with an outstanding balance (udhaar write-up).
  { from: OrderStatus.DeliveredToCustomer, to: OrderStatus.Completed, allowedRoles: [Role.Shop, Role.Admin], action: "closeInvoice" },

  // Admin-only emergency cancel. Only allowed before any physical handover
  // (i.e. while the bill is still CREATED or the pickup boy has been
  // assigned but hasn't collected the items yet).
  { from: OrderStatus.Created,       to: OrderStatus.Cancelled, allowedRoles: [Role.Admin], action: "cancelInvoice" },
  { from: OrderStatus.AwaitingPickup, to: OrderStatus.Cancelled, allowedRoles: [Role.Admin], action: "cancelInvoice" },
];

export function legalTransitions(from: OrderStatus): TransitionRule[] {
  return TRANSITIONS.filter((r) => r.from === from);
}

export function isLegalTransition(from: OrderStatus, to: OrderStatus, by: Role): TransitionRule | null {
  const rule = TRANSITIONS.find((r) => r.from === from && r.to === to);
  if (!rule) return null;
  if (!rule.allowedRoles.includes(by)) return null;
  return rule;
}

/**
 * Terminal states — no further user-driven transitions are possible.
 */
export const TERMINAL_STATUSES: ReadonlyArray<OrderStatus> = [
  OrderStatus.Completed,
  OrderStatus.Cancelled,
];

export const isTerminal = (s: OrderStatus): boolean => TERMINAL_STATUSES.includes(s);
