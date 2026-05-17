/**
 * End-to-end happy-path test for an invoice's full lifecycle.
 *
 * Drives one invoice through every transition T0..T13 against the actual
 * firestore.rules and the production transaction logic (createInvoice,
 * runStateChange, recordPayment) — but inlined here so the Node test
 * environment doesn't pull in @react-native-firebase.
 *
 * Each test step runs as the role that owns that transition, so a failure
 * pinpoints both the rule and the role.
 */
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const PROJECT_ID = "demo-laundry-rules";

const ADMIN_UID  = "admin-uid";
const SHOP_UID   = "shop-uid";
const PICKUP_UID = "pickup-uid";
const PLANT_UID  = "plant-uid";

const SHOP_ID  = "S1";
const PLANT_ID = "P1";

let env: RulesTestEnvironment;
let invoiceId: string;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(":")[0] ?? "127.0.0.1",
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(":")[1] ?? "8080"),
    },
  });

  // Seed users, shop, plant with rules disabled.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Date.now();
    const baseUser = (uid: string, role: string, extra: Record<string, unknown> = {}) => ({
      uid,
      email: `${uid}@daninath.test`,
      name: uid,
      role,
      isActive: true,
      fcmTokens: [],
      createdAt: now,
      ...extra,
    });

    await db.doc(`users/${ADMIN_UID}`).set(baseUser(ADMIN_UID, "admin"));
    await db.doc(`users/${SHOP_UID}`).set(baseUser(SHOP_UID, "shop", { shopId: SHOP_ID }));
    await db.doc(`users/${PICKUP_UID}`).set(baseUser(PICKUP_UID, "pickup"));
    await db.doc(`users/${PLANT_UID}`).set(baseUser(PLANT_UID, "plant", { plantId: PLANT_ID }));

    await db.doc(`shops/${SHOP_ID}`).set({
      shopId: SHOP_ID,
      name: "Demo Shop",
      code: "DNL01",
      ownerUid: SHOP_UID,
      // v2: single % on gross. 25% × Rs 60 = Rs 15 — same numbers as the
      // old per-item model so downstream assertions don't have to shift.
      commissionPercent: 25,
      isActive: true,
      createdAt: now,
    });

    await db.doc(`plants/${PLANT_ID}`).set({
      plantId: PLANT_ID,
      name: "Demo Plant",
      isActive: true,
      createdAt: now,
    });
  });
});

afterAll(async () => {
  await env.cleanup();
});

// ---------------------------------------------------------------------------
// helpers — re-implement the production transaction logic against the
// rules-unit-testing firestore client (web SDK) instead of RN-firebase.
// ---------------------------------------------------------------------------

async function logStatus(label: string) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const snap = await ctx.firestore().doc(`invoices/${invoiceId}`).get();
    const d = snap.data() ?? {};
    // eslint-disable-next-line no-console
    console.log(
      `  [${label}]  status=${d.status}  paid=${d.amountPaid}/${d.totalAmount}  paymentStatus=${d.paymentStatus}`
    );
  });
}

function asShop()   { return env.authenticatedContext(SHOP_UID).firestore(); }
function asPickup() { return env.authenticatedContext(PICKUP_UID).firestore(); }
function asPlant()  { return env.authenticatedContext(PLANT_UID).firestore(); }

type Db = ReturnType<typeof asShop>;

interface TransitionInput {
  db: Db;
  callerUid: string;
  callerRole: "shop" | "pickup" | "plant" | "admin";
  expectedFrom: string;
  nextStatus: string;
  action: string;
  invoicePatch?: Record<string, unknown>;
  handover?: {
    stage: "shop_to_pickup" | "pickup_to_plant" | "plant_to_pickup" | "pickup_to_shop";
    expectedQty: number;
    receivedQty: number;
  };
}

async function transition(args: TransitionInput) {
  const { db } = args;
  const invoiceRef = db.doc(`invoices/${invoiceId}`);
  const statusHistoryRef = invoiceRef.collection("statusHistory").doc();
  const handoverRef = args.handover ? invoiceRef.collection("handovers").doc() : null;
  const auditRef = db.collection("auditLogs").doc();

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(invoiceRef);
    if (!snap.exists) throw new Error("Invoice missing");
    const inv = snap.data()!;
    if (inv.status !== args.expectedFrom) {
      throw new Error(`expected ${args.expectedFrom}, got ${inv.status}`);
    }
    const now = Date.now();
    tx.update(invoiceRef, {
      status: args.nextStatus,
      updatedAt: now,
      ...(args.invoicePatch ?? {}),
    });
    tx.set(statusHistoryRef, {
      from: args.expectedFrom,
      to: args.nextStatus,
      action: args.action,
      byUid: args.callerUid,
      byRole: args.callerRole,
      at: now,
    });
    if (handoverRef && args.handover) {
      tx.set(handoverRef, {
        stage: args.handover.stage,
        expectedQty: args.handover.expectedQty,
        receivedQty: args.handover.receivedQty,
        mismatch: args.handover.expectedQty !== args.handover.receivedQty,
        byUid: args.callerUid,
        byRole: args.callerRole,
        at: now,
      });
    }
    tx.set(auditRef, {
      action: args.action,
      byUid: args.callerUid,
      byRole: args.callerRole,
      invoiceId,
      from: args.expectedFrom,
      to: args.nextStatus,
      at: now,
    });
  });
}

// ---------------------------------------------------------------------------
// the test
// ---------------------------------------------------------------------------

describe("Full invoice lifecycle (T0 → T13) on emulator", () => {
  test("T0  shop creates an invoice (createInvoice tx)", async () => {
    const db = await asShop();

    const shopSnap = await db.doc(`shops/${SHOP_ID}`).get();
    expect(shopSnap.exists).toBe(true);
    const shop = shopSnap.data()!;

    const counterRef = db.doc(`counters/invoice_${SHOP_ID}`);
    const invoiceRef = db.collection("invoices").doc();
    invoiceId = invoiceRef.id;
    const statusHistoryRef = invoiceRef.collection("statusHistory").doc();
    const auditRef = db.collection("auditLogs").doc();

    await assertSucceeds(
      db.runTransaction(async (tx) => {
        const counterSnap = await tx.get(counterRef);
        const lastSeq = counterSnap.exists ? (counterSnap.data()!.value as number) : 0;
        const nextSeq = lastSeq + 1;
        const now = Date.now();

        // One item: 3 shirts @ Rs 20 = Rs 60. Shop commission 25% = Rs 15.
        const qty = 3;
        const rate = 20;
        const amount = qty * rate;
        const totalAmount = amount;
        const commissionAmount = Math.round((totalAmount * shop.commissionPercent) / 100 * 100) / 100;
        const netPayable = totalAmount - commissionAmount;

        const doc = {
          invoiceId,
          invoiceNumber: `${shop.code}-2026-${String(nextSeq).padStart(6, "0")}`,
          shopId: SHOP_ID,
          shopName: shop.name,
          customerId: `cust_${now}`,
          customerName: "Walk-in Customer",
          customerPhone: "+919999999999",
          items: [
            {
              itemType: "male-shirt",
              service: "washingIroning",
              name: "Shirt/Paint/Daily wear — Washing & Ironing",
              qty,
              rate,
              amount,
            },
          ],
          totalAmount,
          commissionAmount,
          netPayable,
          amountPaid: 0,
          status: "CREATED",
          paymentStatus: "unpaid",
          createdBy: SHOP_UID,
          createdAt: now,
          updatedAt: now,
        };

        if (counterSnap.exists) {
          tx.update(counterRef, { value: nextSeq, updatedAt: now });
        } else {
          tx.set(counterRef, { value: nextSeq, updatedAt: now });
        }
        tx.set(invoiceRef, doc);
        tx.set(statusHistoryRef, {
          from: null,
          to: "CREATED",
          action: "createInvoice",
          byUid: SHOP_UID,
          byRole: "shop",
          at: now,
        });
        tx.set(auditRef, {
          action: "createInvoice",
          byUid: SHOP_UID,
          byRole: "shop",
          invoiceId,
          shopId: SHOP_ID,
          at: now,
        });
      })
    );

    await logStatus("T0 created");
  });

  test("T1  shop submits for pickup (CREATED → AWAITING_PICKUP)", async () => {
    const db = await asShop();
    await assertSucceeds(
      transition({
        db, callerUid: SHOP_UID, callerRole: "shop",
        expectedFrom: "CREATED", nextStatus: "AWAITING_PICKUP",
        action: "submitForPickup",
        invoicePatch: { assignedPickupBoyUid: PICKUP_UID, pickupBoyName: "pickup-uid" },
      })
    );
    await logStatus("T1 awaiting pickup");
  });

  test("T2  pickup verifies handover from shop", async () => {
    const db = await asPickup();
    await assertSucceeds(
      transition({
        db, callerUid: PICKUP_UID, callerRole: "pickup",
        expectedFrom: "AWAITING_PICKUP", nextStatus: "RECEIVED_FROM_SHOP",
        action: "verifyHandoverShopToPickup",
        handover: { stage: "shop_to_pickup", expectedQty: 3, receivedQty: 3 },
      })
    );
    await logStatus("T2 received from shop");
  });

  test("T3  pickup starts transit to plant (assigns plant)", async () => {
    const db = await asPickup();
    await assertSucceeds(
      transition({
        db, callerUid: PICKUP_UID, callerRole: "pickup",
        expectedFrom: "RECEIVED_FROM_SHOP", nextStatus: "IN_TRANSIT_TO_PLANT",
        action: "startTransitToPlant",
        invoicePatch: { assignedPlantId: PLANT_ID, plantName: "Demo Plant" },
      })
    );
    await logStatus("T3 in transit to plant");
  });

  test("T4  plant verifies handover from pickup", async () => {
    const db = await asPlant();
    await assertSucceeds(
      transition({
        db, callerUid: PLANT_UID, callerRole: "plant",
        expectedFrom: "IN_TRANSIT_TO_PLANT", nextStatus: "RECEIVED_AT_PLANT",
        action: "verifyHandoverPickupToPlant",
        handover: { stage: "pickup_to_plant", expectedQty: 3, receivedQty: 3 },
      })
    );
    await logStatus("T4 received at plant");
  });

  test("T5  plant starts processing", async () => {
    const db = await asPlant();
    await assertSucceeds(
      transition({
        db, callerUid: PLANT_UID, callerRole: "plant",
        expectedFrom: "RECEIVED_AT_PLANT", nextStatus: "PROCESSING",
        action: "startProcessing",
      })
    );
    await logStatus("T5 processing");
  });

  test("T6  plant marks ready", async () => {
    const db = await asPlant();
    await assertSucceeds(
      transition({
        db, callerUid: PLANT_UID, callerRole: "plant",
        expectedFrom: "PROCESSING", nextStatus: "READY",
        action: "markReady",
      })
    );
    await logStatus("T6 ready");
  });

  test("T7  plant dispatches back to pickup", async () => {
    const db = await asPlant();
    await assertSucceeds(
      transition({
        db, callerUid: PLANT_UID, callerRole: "plant",
        expectedFrom: "READY", nextStatus: "DISPATCHED_FROM_PLANT",
        action: "dispatchFromPlant",
      })
    );
    await logStatus("T7 dispatched from plant");
  });

  test("T8  pickup verifies return handover from plant", async () => {
    const db = await asPickup();
    await assertSucceeds(
      transition({
        db, callerUid: PICKUP_UID, callerRole: "pickup",
        expectedFrom: "DISPATCHED_FROM_PLANT", nextStatus: "RECEIVED_FROM_PLANT",
        action: "pickupReturnFromPlant",
        handover: { stage: "plant_to_pickup", expectedQty: 3, receivedQty: 3 },
      })
    );
    await logStatus("T8 received from plant");
  });

  test("T9  pickup transit back to shop", async () => {
    const db = await asPickup();
    await assertSucceeds(
      transition({
        db, callerUid: PICKUP_UID, callerRole: "pickup",
        expectedFrom: "RECEIVED_FROM_PLANT", nextStatus: "IN_TRANSIT_TO_SHOP",
        action: "startTransitToShop",
      })
    );
    await logStatus("T9 in transit to shop");
  });

  test("T10 shop verifies handover from pickup on return", async () => {
    const db = await asShop();
    await assertSucceeds(
      transition({
        db, callerUid: SHOP_UID, callerRole: "shop",
        expectedFrom: "IN_TRANSIT_TO_SHOP", nextStatus: "RECEIVED_AT_SHOP",
        action: "verifyHandoverPickupToShop",
        handover: { stage: "pickup_to_shop", expectedQty: 3, receivedQty: 3 },
      })
    );
    await logStatus("T10 received at shop");
  });

  test("T11a shop records a PARTIAL payment of Rs 20", async () => {
    const db = await asShop();
    const invoiceRef = db.doc(`invoices/${invoiceId}`);
    const paymentRef = invoiceRef.collection("payments").doc();
    const auditRef = db.collection("auditLogs").doc();

    await assertSucceeds(
      db.runTransaction(async (tx) => {
        const snap = await tx.get(invoiceRef);
        const inv = snap.data()!;
        const newAmountPaid = inv.amountPaid + 20;
        const now = Date.now();
        tx.update(invoiceRef, {
          amountPaid: newAmountPaid,
          paymentStatus: "partial",
          status: "RECEIVED_AT_SHOP",
          updatedAt: now,
        });
        tx.set(paymentRef, {
          paymentId: paymentRef.id,
          invoiceId,
          amount: 20,
          method: "cash",
          balanceAfter: newAmountPaid,
          byUid: SHOP_UID,
          at: now,
        });
        tx.set(auditRef, {
          action: "recordPayment",
          byUid: SHOP_UID,
          byRole: "shop",
          invoiceId,
          from: "RECEIVED_AT_SHOP",
          to: "RECEIVED_AT_SHOP",
          amount: 20,
          balanceAfter: newAmountPaid,
          at: now,
        });
      })
    );
    await logStatus("T11a partial payment");
  });

  test("T11b shop records the FINAL Rs 40 → PAYMENT_SETTLED", async () => {
    const db = await asShop();
    const invoiceRef = db.doc(`invoices/${invoiceId}`);
    const paymentRef = invoiceRef.collection("payments").doc();
    const statusHistoryRef = invoiceRef.collection("statusHistory").doc();
    const auditRef = db.collection("auditLogs").doc();

    await assertSucceeds(
      db.runTransaction(async (tx) => {
        const snap = await tx.get(invoiceRef);
        const inv = snap.data()!;
        const remaining = inv.totalAmount - inv.amountPaid;
        const newAmountPaid = inv.amountPaid + remaining;
        const now = Date.now();
        tx.update(invoiceRef, {
          amountPaid: newAmountPaid,
          paymentStatus: "settled",
          status: "PAYMENT_SETTLED",
          updatedAt: now,
        });
        tx.set(paymentRef, {
          paymentId: paymentRef.id,
          invoiceId,
          amount: remaining,
          method: "cash",
          balanceAfter: newAmountPaid,
          byUid: SHOP_UID,
          at: now,
        });
        tx.set(statusHistoryRef, {
          from: "RECEIVED_AT_SHOP",
          to: "PAYMENT_SETTLED",
          action: "recordPayment",
          byUid: SHOP_UID,
          byRole: "shop",
          at: now,
        });
        tx.set(auditRef, {
          action: "recordPayment",
          byUid: SHOP_UID,
          byRole: "shop",
          invoiceId,
          from: "RECEIVED_AT_SHOP",
          to: "PAYMENT_SETTLED",
          amount: remaining,
          balanceAfter: newAmountPaid,
          at: now,
        });
      })
    );
    await logStatus("T11b payment settled");
  });

  test("T12 shop marks delivered to customer", async () => {
    const db = await asShop();
    await assertSucceeds(
      transition({
        db, callerUid: SHOP_UID, callerRole: "shop",
        expectedFrom: "PAYMENT_SETTLED", nextStatus: "DELIVERED_TO_CUSTOMER",
        action: "markDeliveredToCustomer",
      })
    );
    await logStatus("T12 delivered");
  });

  test("T13 shop closes the invoice → COMPLETED", async () => {
    const db = await asShop();
    await assertSucceeds(
      transition({
        db, callerUid: SHOP_UID, callerRole: "shop",
        expectedFrom: "DELIVERED_TO_CUSTOMER", nextStatus: "COMPLETED",
        action: "closeInvoice",
      })
    );
    await logStatus("T13 completed");
  });

  test("final invariants: status COMPLETED, amountPaid==totalAmount, paymentStatus=settled, audit trail intact", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const inv = (await db.doc(`invoices/${invoiceId}`).get()).data()!;
      expect(inv.status).toBe("COMPLETED");
      expect(inv.paymentStatus).toBe("settled");
      expect(inv.amountPaid).toBe(inv.totalAmount);

      const history = await db.collection(`invoices/${invoiceId}/statusHistory`).get();
      const payments = await db.collection(`invoices/${invoiceId}/payments`).get();
      const handovers = await db.collection(`invoices/${invoiceId}/handovers`).get();
      const audits = await db.collection(`auditLogs`).where("invoiceId", "==", invoiceId).get();

      // T0 + T1..T10 + T11b (payment-settled) + T12 + T13 = 14 status entries
      // (T11a partial payment does NOT write a statusHistory entry)
      expect(history.size).toBe(14);
      // T11a partial + T11b final = 2 payment docs
      expect(payments.size).toBe(2);
      // 4 handovers: shop→pickup, pickup→plant, plant→pickup, pickup→shop
      expect(handovers.size).toBe(4);
      // T0 + T1..T10 + T11a + T11b + T12 + T13 = 15 audit entries
      expect(audits.size).toBe(15);
    });
  });
});
