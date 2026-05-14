/**
 * Full-fidelity E2E flow test:
 *   - Real Auth emulator (createUser + signInWithEmailAndPassword)
 *   - Real Firestore emulator (security rules in force)
 *   - One Firebase app per role; each Firestore write goes through that
 *     role's ID token so request.auth.uid matches the rule expectations.
 *
 * Differs from flow.e2e.test.ts in that it does NOT use
 * `@firebase/rules-unit-testing`'s authenticatedContext shortcut — the auth
 * tokens here are minted by the Auth emulator the same way prod mints them.
 */
import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  type Auth,
} from "firebase/auth";
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  collection,
  getDoc,
  runTransaction,
  type Firestore,
} from "firebase/firestore";
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const PROJECT_ID = "demo-laundry-rules";

// Match prod credentials so the test reflects reality.
const CREDENTIALS = {
  admin:  { email: "niteshksa0129@gmail.com",     password: "Nitesh0129@" },
  shop:   { email: "neha.shankar1996@gmail.com",  password: "9870215810" },
  pickup: { email: "pickup1@daninath.test",       password: "Nitesh0129@" },
  plant:  { email: "plant1@daninath.test",        password: "Nitesh0129@" },
} as const;

const SHOP_ID  = "S1";
const PLANT_ID = "P1";

type Role = keyof typeof CREDENTIALS;

interface Session {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  uid: string;
  role: Role;
}

let env: RulesTestEnvironment;
const sessions: Partial<Record<Role, Session>> = {};
let invoiceId: string;

const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreHostPort = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const firestoreHost = firestoreHostPort[0];
const firestorePort = Number(firestoreHostPort[1]);

async function makeSession(role: Role): Promise<Session> {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: "fake-emulator-key" }, `app-${role}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, firestoreHost, firestorePort);

  const { email, password } = CREDENTIALS[role];
  // Try sign-in first; if the account doesn't exist yet, create it.
  let uid: string;
  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    uid = cred.user.uid;
  } catch {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    uid = cred.user.uid;
  }
  return { app, auth, db, uid, role };
}

beforeAll(async () => {
  // Boot rules-unit-testing env solely to (a) load the rules and (b) get a
  // privileged context for seeding /users, /shops, /plants. All actual
  // assertion writes use the per-role sessions below.
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: firestoreHost,
      port: firestorePort,
    },
  });
  await env.clearFirestore();

  // 1. Create Auth accounts (sign in if they already exist from a prior run).
  for (const role of Object.keys(CREDENTIALS) as Role[]) {
    sessions[role] = await makeSession(role);
  }

  // 2. Bootstrap /users/{uid}, /shops/{shopId}, /plants/{plantId} with
  //    rules disabled — this is the production bootstrap path too (admin
  //    flows / one-time scripts).
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Date.now();
    const baseUser = (s: Session, extra: Record<string, unknown> = {}) => ({
      uid: s.uid,
      email: CREDENTIALS[s.role].email,
      name: s.role,
      role: s.role,
      isActive: true,
      fcmTokens: [],
      createdAt: now,
      ...extra,
    });
    await db.doc(`users/${sessions.admin!.uid}`).set(baseUser(sessions.admin!));
    await db.doc(`users/${sessions.shop!.uid}`).set(baseUser(sessions.shop!, { shopId: SHOP_ID }));
    await db.doc(`users/${sessions.pickup!.uid}`).set(baseUser(sessions.pickup!));
    await db.doc(`users/${sessions.plant!.uid}`).set(baseUser(sessions.plant!, { plantId: PLANT_ID }));

    await db.doc(`shops/${SHOP_ID}`).set({
      shopId: SHOP_ID,
      name: "Demo Shop",
      code: "DNL01",
      ownerUid: sessions.shop!.uid,
      commissionRules: [{ itemType: "male-shirt", commissionPerUnit: 5 }],
      defaultCommissionPerUnit: 2,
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
  for (const s of Object.values(sessions)) {
    if (s) await deleteApp(s.app);
  }
  await env.cleanup();
});

// -----------------------------------------------------------------------
// helpers
// -----------------------------------------------------------------------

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

interface TransitionInput {
  s: Session;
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

async function runTransition(args: TransitionInput) {
  const { s } = args;
  const invoiceRef = doc(s.db, `invoices/${invoiceId}`);
  const statusHistoryRef = doc(collection(s.db, `invoices/${invoiceId}/statusHistory`));
  const handoverRef = args.handover ? doc(collection(s.db, `invoices/${invoiceId}/handovers`)) : null;
  const auditRef = doc(collection(s.db, "auditLogs"));

  await runTransaction(s.db, async (tx) => {
    const snap = await tx.get(invoiceRef);
    if (!snap.exists()) throw new Error("invoice missing");
    const inv = snap.data();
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
      byUid: s.uid,
      byRole: s.role,
      at: now,
    });
    if (handoverRef && args.handover) {
      tx.set(handoverRef, {
        stage: args.handover.stage,
        expectedQty: args.handover.expectedQty,
        receivedQty: args.handover.receivedQty,
        mismatch: args.handover.expectedQty !== args.handover.receivedQty,
        byUid: s.uid,
        byRole: s.role,
        at: now,
      });
    }
    tx.set(auditRef, {
      action: args.action,
      byUid: s.uid,
      byRole: s.role,
      invoiceId,
      from: args.expectedFrom,
      to: args.nextStatus,
      at: now,
    });
  });
}

// -----------------------------------------------------------------------
// the test
// -----------------------------------------------------------------------

describe("Full lifecycle with REAL Auth emulator + Firestore emulator", () => {
  test("Sanity: all 4 accounts signed in, /users docs match", async () => {
    for (const role of Object.keys(CREDENTIALS) as Role[]) {
      const s = sessions[role]!;
      expect(s.auth.currentUser).not.toBeNull();
      expect(s.auth.currentUser!.uid).toBe(s.uid);
      const u = await getDoc(doc(s.db, `users/${s.uid}`));
      expect(u.exists()).toBe(true);
      expect(u.data()!.role).toBe(role);
      expect(u.data()!.isActive).toBe(true);
    }
  });

  test("T0  shop creates invoice (createInvoice tx with real auth)", async () => {
    const s = sessions.shop!;
    const shopSnap = await getDoc(doc(s.db, `shops/${SHOP_ID}`));
    expect(shopSnap.exists()).toBe(true);
    const shop = shopSnap.data();

    const counterRef = doc(s.db, `counters/invoice_${SHOP_ID}`);
    const invoiceRef = doc(collection(s.db, "invoices"));
    invoiceId = invoiceRef.id;
    const statusHistoryRef = doc(collection(s.db, `invoices/${invoiceId}/statusHistory`));
    const auditRef = doc(collection(s.db, "auditLogs"));

    await runTransaction(s.db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const lastSeq = counterSnap.exists() ? (counterSnap.data().value as number) : 0;
      const nextSeq = lastSeq + 1;
      const now = Date.now();

      const qty = 3;
      const rate = 20;
      const commissionPerUnit = 5;
      const amount = qty * rate;
      const commissionAmount = qty * commissionPerUnit;
      const totalAmount = amount;
      const netPayable = totalAmount - commissionAmount;

      const docData = {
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
            commissionPerUnit,
            commissionAmount,
          },
        ],
        totalAmount,
        commissionAmount,
        netPayable,
        amountPaid: 0,
        status: "CREATED",
        paymentStatus: "unpaid",
        createdBy: s.uid,
        createdAt: now,
        updatedAt: now,
      };

      if (counterSnap.exists()) {
        tx.update(counterRef, { value: nextSeq, updatedAt: now });
      } else {
        tx.set(counterRef, { value: nextSeq, updatedAt: now });
      }
      tx.set(invoiceRef, docData);
      tx.set(statusHistoryRef, {
        from: null,
        to: "CREATED",
        action: "createInvoice",
        byUid: s.uid,
        byRole: "shop",
        at: now,
      });
      tx.set(auditRef, {
        action: "createInvoice",
        byUid: s.uid,
        byRole: "shop",
        invoiceId,
        shopId: SHOP_ID,
        at: now,
      });
    });

    await logStatus("T0 created");
  });

  test("T1  shop submits for pickup", async () => {
    await runTransition({
      s: sessions.shop!,
      expectedFrom: "CREATED",
      nextStatus: "AWAITING_PICKUP",
      action: "submitForPickup",
      invoicePatch: { assignedPickupBoyUid: sessions.pickup!.uid, pickupBoyName: "pickup" },
    });
    await logStatus("T1 awaiting pickup");
  });

  test("T2  pickup verifies handover from shop", async () => {
    await runTransition({
      s: sessions.pickup!,
      expectedFrom: "AWAITING_PICKUP",
      nextStatus: "RECEIVED_FROM_SHOP",
      action: "verifyHandoverShopToPickup",
      handover: { stage: "shop_to_pickup", expectedQty: 3, receivedQty: 3 },
    });
    await logStatus("T2 received from shop");
  });

  test("T3  pickup starts transit to plant", async () => {
    await runTransition({
      s: sessions.pickup!,
      expectedFrom: "RECEIVED_FROM_SHOP",
      nextStatus: "IN_TRANSIT_TO_PLANT",
      action: "startTransitToPlant",
      invoicePatch: { assignedPlantId: PLANT_ID, plantName: "Demo Plant" },
    });
    await logStatus("T3 in transit to plant");
  });

  test("T4  plant verifies handover", async () => {
    await runTransition({
      s: sessions.plant!,
      expectedFrom: "IN_TRANSIT_TO_PLANT",
      nextStatus: "RECEIVED_AT_PLANT",
      action: "verifyHandoverPickupToPlant",
      handover: { stage: "pickup_to_plant", expectedQty: 3, receivedQty: 3 },
    });
    await logStatus("T4 received at plant");
  });

  test("T5  plant starts processing", async () => {
    await runTransition({
      s: sessions.plant!,
      expectedFrom: "RECEIVED_AT_PLANT",
      nextStatus: "PROCESSING",
      action: "startProcessing",
    });
    await logStatus("T5 processing");
  });

  test("T6  plant marks ready", async () => {
    await runTransition({
      s: sessions.plant!,
      expectedFrom: "PROCESSING",
      nextStatus: "READY",
      action: "markReady",
    });
    await logStatus("T6 ready");
  });

  test("T7  plant dispatches", async () => {
    await runTransition({
      s: sessions.plant!,
      expectedFrom: "READY",
      nextStatus: "DISPATCHED_FROM_PLANT",
      action: "dispatchFromPlant",
    });
    await logStatus("T7 dispatched from plant");
  });

  test("T8  pickup receives back from plant", async () => {
    await runTransition({
      s: sessions.pickup!,
      expectedFrom: "DISPATCHED_FROM_PLANT",
      nextStatus: "RECEIVED_FROM_PLANT",
      action: "pickupReturnFromPlant",
      handover: { stage: "plant_to_pickup", expectedQty: 3, receivedQty: 3 },
    });
    await logStatus("T8 received from plant");
  });

  test("T9  pickup transit back to shop", async () => {
    await runTransition({
      s: sessions.pickup!,
      expectedFrom: "RECEIVED_FROM_PLANT",
      nextStatus: "IN_TRANSIT_TO_SHOP",
      action: "startTransitToShop",
    });
    await logStatus("T9 in transit to shop");
  });

  test("T10 shop verifies handover on return", async () => {
    await runTransition({
      s: sessions.shop!,
      expectedFrom: "IN_TRANSIT_TO_SHOP",
      nextStatus: "RECEIVED_AT_SHOP",
      action: "verifyHandoverPickupToShop",
      handover: { stage: "pickup_to_shop", expectedQty: 3, receivedQty: 3 },
    });
    await logStatus("T10 received at shop");
  });

  test("T11a shop records partial payment Rs 20", async () => {
    const s = sessions.shop!;
    const invoiceRef = doc(s.db, `invoices/${invoiceId}`);
    const paymentRef = doc(collection(s.db, `invoices/${invoiceId}/payments`));
    const auditRef = doc(collection(s.db, "auditLogs"));

    await runTransaction(s.db, async (tx) => {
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
        byUid: s.uid,
        at: now,
      });
      tx.set(auditRef, {
        action: "recordPayment",
        byUid: s.uid,
        byRole: "shop",
        invoiceId,
        from: "RECEIVED_AT_SHOP",
        to: "RECEIVED_AT_SHOP",
        amount: 20,
        balanceAfter: newAmountPaid,
        at: now,
      });
    });

    await logStatus("T11a partial payment");
  });

  test("T11b shop records final Rs 40 → PAYMENT_SETTLED", async () => {
    const s = sessions.shop!;
    const invoiceRef = doc(s.db, `invoices/${invoiceId}`);
    const paymentRef = doc(collection(s.db, `invoices/${invoiceId}/payments`));
    const statusHistoryRef = doc(collection(s.db, `invoices/${invoiceId}/statusHistory`));
    const auditRef = doc(collection(s.db, "auditLogs"));

    await runTransaction(s.db, async (tx) => {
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
        byUid: s.uid,
        at: now,
      });
      tx.set(statusHistoryRef, {
        from: "RECEIVED_AT_SHOP",
        to: "PAYMENT_SETTLED",
        action: "recordPayment",
        byUid: s.uid,
        byRole: "shop",
        at: now,
      });
      tx.set(auditRef, {
        action: "recordPayment",
        byUid: s.uid,
        byRole: "shop",
        invoiceId,
        from: "RECEIVED_AT_SHOP",
        to: "PAYMENT_SETTLED",
        amount: remaining,
        balanceAfter: newAmountPaid,
        at: now,
      });
    });

    await logStatus("T11b payment settled");
  });

  test("T12 shop marks delivered", async () => {
    await runTransition({
      s: sessions.shop!,
      expectedFrom: "PAYMENT_SETTLED",
      nextStatus: "DELIVERED_TO_CUSTOMER",
      action: "markDeliveredToCustomer",
    });
    await logStatus("T12 delivered");
  });

  test("T13 shop closes invoice → COMPLETED", async () => {
    await runTransition({
      s: sessions.shop!,
      expectedFrom: "DELIVERED_TO_CUSTOMER",
      nextStatus: "COMPLETED",
      action: "closeInvoice",
    });
    await logStatus("T13 completed");
  });

  test("final invariants", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const inv = (await db.doc(`invoices/${invoiceId}`).get()).data()!;
      expect(inv.status).toBe("COMPLETED");
      expect(inv.paymentStatus).toBe("settled");
      expect(inv.amountPaid).toBe(inv.totalAmount);

      const history = await db.collection(`invoices/${invoiceId}/statusHistory`).get();
      const payments = await db.collection(`invoices/${invoiceId}/payments`).get();
      const handovers = await db.collection(`invoices/${invoiceId}/handovers`).get();
      const audits = await db.collection("auditLogs").where("invoiceId", "==", invoiceId).get();
      expect(history.size).toBe(14);
      expect(payments.size).toBe(2);
      expect(handovers.size).toBe(4);
      expect(audits.size).toBe(15);
    });
  });

  test("Negative: pickup CANNOT mark the invoice delivered (rule denies)", async () => {
    // Insurance check that real auth tokens are being evaluated by the
    // rules engine — try a transition only shop/admin is allowed to do
    // from a pickup-signed-in session.
    const s = sessions.pickup!;
    const invoiceRef = doc(s.db, `invoices/${invoiceId}`);

    await expect(
      runTransaction(s.db, async (tx) => {
        const snap = await tx.get(invoiceRef);
        tx.update(invoiceRef, { status: "DELIVERED_TO_CUSTOMER", updatedAt: Date.now() });
        // intentionally minimal — should be denied long before reaching here
        if (!snap.exists()) throw new Error("nope");
      })
    ).rejects.toThrow(/PERMISSION_DENIED|permission/i);
  });
});
