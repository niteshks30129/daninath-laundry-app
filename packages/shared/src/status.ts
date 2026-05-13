import { z } from "zod";
import { Role } from "./roles";

/**
 * Order lifecycle states. The authoritative state machine lives here so
 * both the client (for UI gating) and Cloud Functions (server-side
 * enforcement) agree on legal transitions.
 *
 * Product rules (v1):
 *   - No cancellation path. If we need emergency corrections we'll add
 *     an admin-only `voidInvoice` function later; it is NOT exposed now.
 *   - Partial payments are allowed. The order stays in RECEIVED_AT_SHOP
 *     while paymentStatus cycles unpaid -> partial; it transitions to
 *     PAYMENT_SETTLED only once the full net-payable is collected.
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

  // Partial-payment loop: `recordPayment` may be called multiple times while
  // status == RECEIVED_AT_SHOP and paymentStatus ∈ {unpaid, partial}. Only
  // the call that closes the balance emits this transition.
  { from: OrderStatus.ReceivedAtShop, to: OrderStatus.PaymentSettled, allowedRoles: [Role.Shop], action: "recordPayment" },

  { from: OrderStatus.PaymentSettled, to: OrderStatus.DeliveredToCustomer, allowedRoles: [Role.Shop], action: "markDeliveredToCustomer" },
  { from: OrderStatus.DeliveredToCustomer, to: OrderStatus.Completed, allowedRoles: [Role.Shop, Role.Admin], action: "closeInvoice" },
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
export const TERMINAL_STATUSES: ReadonlyArray<OrderStatus> = [OrderStatus.Completed];

export const isTerminal = (s: OrderStatus): boolean => TERMINAL_STATUSES.includes(s);
