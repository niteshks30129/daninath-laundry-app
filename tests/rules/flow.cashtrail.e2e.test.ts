/**
 * End-to-end cash-trail integration test.
 *
 * Covers the Phase-10..13 modules layered on top of the invoice lifecycle:
 *   1. Shop hands platform-payable cash to pickup boy  (shop → pickup remittance)
 *   2. Pickup boy deposits cash at the plant           (pickup → platform remittance, plantId)
 *   3. Plant manager reads today's deposits            (plant-role read broadening)
 *   4. Admin records an operating expense              (/expenses)
 *   5. Admin records a customer wallet entry           (/wallets + entries)
 *   6. Admin records an employee + salary payment      (/employees, /salaryPayments)
 *   7. Cross-party read matrix — nobody sees what they shouldn't
 *
 * Re-implements the production library logic against the rules-unit-testing
 * web SDK (same pattern as flow.e2e.test.ts).
 */
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const PROJECT_ID = "demo-laundry-rules";

const ADMIN_UID = "admin-uid";
const SHOP_UID = "shop-A-uid";
const PICKUP_UID = "pickup-A-uid";
const PLANT_UID = "plant-A-uid";
const OTHER_SHOP_UID = "shop-B-uid";
const OTHER_PLANT_UID = "plant-B-uid";

const SHOP_ID = "S1";
const PLANT_ID = "P1";

const INVOICE_IDS = ["INV-A", "INV-B"];
const TOTAL_AMOUNT = 1000;
const COMMISSION = 150;
const PLATFORM_PAYABLE = TOTAL_AMOUNT - COMMISSION;
const HANDOVER_AMOUNT = PLATFORM_PAYABLE * INVOICE_IDS.length;

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(":")[0] ?? "127.0.0.1",
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(":")[1] ?? "8080"),
    },
  });

  // Seed users + shop + plant + two PAYMENT_SETTLED invoices so the cash
  // trail has something to act on.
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
    await db.doc(`users/${OTHER_SHOP_UID}`).set(baseUser(OTHER_SHOP_UID, "shop", { shopId: "S2" }));
    await db.doc(`users/${OTHER_PLANT_UID}`).set(baseUser(OTHER_PLANT_UID, "plant", { plantId: "P2" }));

    await db.doc(`shops/${SHOP_ID}`).set({
      shopId: SHOP_ID,
      name: "Test Shop A",
      code: "DNL01",
      ownerUid: SHOP_UID,
      commissionPercent: 15,
      isActive: true,
      createdAt: now,
    });
    await db.doc(`plants/${PLANT_ID}`).set({
      plantId: PLANT_ID,
      name: "Test Plant A",
      isActive: true,
      createdAt: now,
    });

    for (const id of INVOICE_IDS) {
      await db.doc(`invoices/${id}`).set({
        invoiceId: id,
        invoiceNumber: `DNL01-2026-${id}`,
        shopId: SHOP_ID,
        shopName: "Test Shop A",
        customerId: `cust_${id}`,
        customerName: "Test Customer",
        customerPhone: "+919999999999",
        assignedPickupBoyUid: PICKUP_UID,
        pickupBoyName: PICKUP_UID,
        assignedPlantId: PLANT_ID,
        plantName: "Test Plant A",
        items: [{ itemType: "shirt", name: "Shirt", qty: 10, rate: 100, amount: 1000 }],
        totalAmount: TOTAL_AMOUNT,
        commissionAmount: COMMISSION,
        netPayable: TOTAL_AMOUNT,
        amountPaid: TOTAL_AMOUNT,
        status: "PAYMENT_SETTLED",
        paymentStatus: "settled",
        createdBy: SHOP_UID,
        createdAt: now,
        updatedAt: now,
      });
    }
  });
});

afterAll(async () => {
  await env.cleanup();
});

/* role helpers */
function asAdmin()   { return env.authenticatedContext(ADMIN_UID).firestore(); }
function asShop()    { return env.authenticatedContext(SHOP_UID).firestore(); }
function asPickup()  { return env.authenticatedContext(PICKUP_UID).firestore(); }
function asPlant()   { return env.authenticatedContext(PLANT_UID).firestore(); }
function asOtherShop()  { return env.authenticatedContext(OTHER_SHOP_UID).firestore(); }
function asOtherPlant() { return env.authenticatedContext(OTHER_PLANT_UID).firestore(); }

/* ------------------------------------------------------------------ */

describe("Cash trail end-to-end (Phase 10–13)", () => {
  let shopToPickupRemId: string;
  let pickupToPlatformRemId: string;
  let expenseId: string;
  let employeeId: string;

  test("step 1 — Shop hands cash to pickup boy (shop → pickup)", async () => {
    const db = asShop();
    const ref = db.collection("remittances").doc();
    shopToPickupRemId = ref.id;
    const now = Date.now();
    const auditRef = db.collection("auditLogs").doc();
    await assertSucceeds(
      db.runTransaction(async (tx) => {
        tx.set(ref, {
          remittanceId: ref.id,
          fromUid: SHOP_UID,
          fromRole: "shop",
          fromName: "shop A",
          toUid: PICKUP_UID,
          toRole: "pickup",
          amount: HANDOVER_AMOUNT,
          method: "cash",
          appliesTo: { invoiceIds: INVOICE_IDS },
          shopId: SHOP_ID,
          shopName: "Test Shop A",
          byUid: SHOP_UID,
          at: now,
        });
        tx.set(auditRef, {
          action: "recordRemittance",
          byUid: SHOP_UID,
          byRole: "shop",
          remittanceId: ref.id,
          fromRole: "shop",
          toRole: "pickup",
          amount: HANDOVER_AMOUNT,
          at: now,
        });
      }),
    );
  });

  test("step 1.b — Pickup boy can read the incoming remittance", async () => {
    await assertSucceeds(asPickup().doc(`remittances/${shopToPickupRemId}`).get());
  });

  test("step 1.c — Other shop owner CANNOT read it", async () => {
    await assertFails(asOtherShop().doc(`remittances/${shopToPickupRemId}`).get());
  });

  test("step 2 — Pickup boy deposits at plant (pickup → platform, plantId set)", async () => {
    const db = asPickup();
    const ref = db.collection("remittances").doc();
    pickupToPlatformRemId = ref.id;
    const now = Date.now();
    const auditRef = db.collection("auditLogs").doc();
    await assertSucceeds(
      db.runTransaction(async (tx) => {
        tx.set(ref, {
          remittanceId: ref.id,
          fromUid: PICKUP_UID,
          fromRole: "pickup",
          fromName: "pickup A",
          toRole: "platform",
          amount: HANDOVER_AMOUNT,
          method: "cash",
          appliesTo: { invoiceIds: INVOICE_IDS },
          plantId: PLANT_ID,
          plantName: "Test Plant A",
          byUid: PICKUP_UID,
          at: now,
        });
        tx.set(auditRef, {
          action: "recordRemittance",
          byUid: PICKUP_UID,
          byRole: "pickup",
          remittanceId: ref.id,
          fromRole: "pickup",
          toRole: "platform",
          amount: HANDOVER_AMOUNT,
          at: now,
        });
      }),
    );
  });

  test("step 2.b — Plant manager (same plant) can read the deposit", async () => {
    await assertSucceeds(asPlant().doc(`remittances/${pickupToPlatformRemId}`).get());
  });

  test("step 2.c — Plant manager of OTHER plant CANNOT read", async () => {
    await assertFails(asOtherPlant().doc(`remittances/${pickupToPlatformRemId}`).get());
  });

  test("step 2.d — Plant can query their plant's deposits (uses composite index)", async () => {
    const snap = await asPlant()
      .collection("remittances")
      .where("plantId", "==", PLANT_ID)
      .orderBy("at", "desc")
      .get();
    expect(snap.size).toBeGreaterThan(0);
  });

  test("step 3 — Admin records an operating expense", async () => {
    const db = asAdmin();
    const ref = db.collection("expenses").doc();
    expenseId = ref.id;
    const now = Date.now();
    const auditRef = db.collection("auditLogs").doc();
    await assertSucceeds(
      db.runTransaction(async (tx) => {
        tx.set(ref, {
          expenseId: ref.id,
          scope: "platform",
          category: "supplies",
          amount: 250,
          paidAt: now,
          method: "cash",
          byUid: ADMIN_UID,
          createdAt: now,
        });
        tx.set(auditRef, {
          action: "recordExpense",
          byUid: ADMIN_UID,
          byRole: "admin",
          expenseId: ref.id,
          scope: "platform",
          category: "supplies",
          amount: 250,
          at: now,
        });
      }),
    );
  });

  test("step 3.b — Non-admin (shop) CANNOT read expense", async () => {
    await assertFails(asShop().doc(`expenses/${expenseId}`).get());
  });

  test("step 4 — Admin creates customer wallet + entry", async () => {
    const db = asAdmin();
    const walletId = "9999999999";
    const walletRef = db.doc(`wallets/${walletId}`);
    const entryRef = walletRef.collection("entries").doc();
    const now = Date.now();
    await assertSucceeds(
      db.runTransaction(async (tx) => {
        tx.set(walletRef, {
          customerId: walletId,
          balance: 500,
          updatedAt: now,
        });
        tx.set(entryRef, {
          entryId: entryRef.id,
          delta: 500,
          reason: "topup",
          balanceAfter: 500,
          byUid: ADMIN_UID,
          at: now,
        });
      }),
    );

    // Subsequent debit via second entry
    await assertSucceeds(
      db.runTransaction(async (tx) => {
        const snap = await tx.get(walletRef);
        const cur = (snap.data()?.balance as number) ?? 0;
        const next = cur - 100;
        tx.update(walletRef, { balance: next, updatedAt: Date.now() });
        const e2 = walletRef.collection("entries").doc();
        tx.set(e2, {
          entryId: e2.id,
          delta: -100,
          reason: "invoice_payment",
          invoiceId: INVOICE_IDS[0],
          balanceAfter: next,
          byUid: ADMIN_UID,
          at: Date.now(),
        });
      }),
    );

    const walletSnap = await db.doc(`wallets/${walletId}`).get();
    expect(walletSnap.data()?.balance).toBe(400);
  });

  test("step 4.b — Non-admin CANNOT read wallet", async () => {
    await assertFails(asShop().doc("wallets/9999999999").get());
  });

  test("step 5 — Admin creates employee + records salary payment", async () => {
    const db = asAdmin();
    const empRef = db.collection("employees").doc();
    employeeId = empRef.id;
    const now = Date.now();

    await assertSucceeds(
      db.doc(`employees/${employeeId}`).set({
        employeeId,
        name: "Pickup Boy A",
        role: "pickup",
        plantId: PLANT_ID,
        baseSalary: 15000,
        joinedAt: now,
        isActive: true,
        linkedUid: PICKUP_UID,
        createdBy: ADMIN_UID,
        createdAt: now,
      }),
    );

    const payRef = db
      .doc(`employees/${employeeId}`)
      .collection("salaryPayments")
      .doc();
    await assertSucceeds(
      payRef.set({
        salaryPaymentId: payRef.id,
        employeeId,
        amount: 15000,
        forMonth: "2026-05",
        paidAt: now,
        method: "cash",
        byUid: ADMIN_UID,
        at: now,
      }),
    );
  });

  test("step 5.b — Plant manager of same plant CAN read employee", async () => {
    await assertSucceeds(asPlant().doc(`employees/${employeeId}`).get());
  });

  test("step 5.c — Plant manager of OTHER plant CANNOT read employee", async () => {
    await assertFails(asOtherPlant().doc(`employees/${employeeId}`).get());
  });

  test("step 5.d — Linked employee (pickup boy) can read their own record", async () => {
    await assertSucceeds(asPickup().doc(`employees/${employeeId}`).get());
  });

  test("step 6 — Final balance check: shop's payable fully covered", async () => {
    // From the admin's POV, sum shop→pickup + shop→platform for this shop.
    // The single shop→pickup remittance above covered the full payable.
    const snap = await asAdmin()
      .collection("remittances")
      .where("fromUid", "==", SHOP_UID)
      .get();
    const total = snap.docs.reduce((s, d) => s + ((d.data().amount as number) ?? 0), 0);
    expect(total).toBe(HANDOVER_AMOUNT);
    // Platform payable for the two invoices = 2 × (1000 − 150) = 1700
    expect(HANDOVER_AMOUNT).toBe(PLATFORM_PAYABLE * INVOICE_IDS.length);
  });

  test("step 7 — Append-only invariant: nobody can amend a recorded remittance", async () => {
    await assertFails(
      asAdmin()
        .doc(`remittances/${pickupToPlatformRemId}`)
        .update({ amount: 1 }),
    );
    await assertFails(
      asShop()
        .doc(`remittances/${shopToPickupRemId}`)
        .update({ amount: 1 }),
    );
  });
});
