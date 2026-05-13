import {
  type RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { bootEnv, seedAdmin, seedUser, seedInvoice } from "./_helpers";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await bootEnv();
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

async function seedHistory(invoiceId: string, historyId: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`invoices/${invoiceId}/statusHistory/${historyId}`).set(doc);
  });
}

async function seedHandover(invoiceId: string, handoverId: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`invoices/${invoiceId}/handovers/${handoverId}`).set(doc);
  });
}

async function seedPayment(invoiceId: string, paymentId: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`invoices/${invoiceId}/payments/${paymentId}`).set(doc);
  });
}

describe("/invoices/{id}/statusHistory — append-only", () => {
  test("shop owner creates a status-history doc", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("invoices/I1/statusHistory/h1")
        .set({
          from: "CREATED",
          to: "AWAITING_PICKUP",
          byUid: "shop-A",
          byRole: "shop",
          at: Date.now(),
        })
    );
  });

  test("rejects byUid mismatch", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/statusHistory/h1").set({
        byUid: "someone-else",
        byRole: "shop",
        at: Date.now(),
      })
    );
  });

  test("rejects byRole mismatch", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/statusHistory/h1").set({
        byUid: "shop-A",
        byRole: "admin",
        at: Date.now(),
      })
    );
  });

  test("admin can read history of any invoice", async () => {
    const adminUid = await seedAdmin(env);
    await seedInvoice(env, "I1", { status: "CREATED" });
    await seedHistory("I1", "h1", {
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("invoices/I1/statusHistory/h1").get());
  });

  test("non-readers cannot read history", async () => {
    await seedUser(env, "shop-X", "shop", { shopId: "OTHER" });
    await seedInvoice(env, "I1", { shopId: "S1", status: "CREATED" });
    await seedHistory("I1", "h1", {
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-X");
    await assertFails(ctx.firestore().doc("invoices/I1/statusHistory/h1").get());
  });

  test("update is denied", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    await seedHistory("I1", "h1", {
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/statusHistory/h1").update({ at: Date.now() })
    );
  });

  test("delete is denied", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    await seedHistory("I1", "h1", {
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("invoices/I1/statusHistory/h1").delete());
  });
});

describe("/invoices/{id}/handovers — append-only", () => {
  test("pickup creates a pickup_to_plant handover", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "IN_TRANSIT_TO_PLANT",
      assignedPickupBoyUid: "pickup-1",
      assignedPlantId: "P1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("invoices/I1/handovers/h1")
        .set({
          stage: "pickup_to_plant",
          expectedQty: 5,
          receivedQty: 5,
          mismatch: false,
          byUid: "pickup-1",
          byRole: "pickup",
          at: Date.now(),
        })
    );
  });

  test("plant creates a plant_to_pickup handover", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      status: "DISPATCHED_FROM_PLANT",
      assignedPickupBoyUid: "pickup-1",
      assignedPlantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("invoices/I1/handovers/h1")
        .set({
          stage: "plant_to_pickup",
          expectedQty: 5,
          receivedQty: 5,
          mismatch: false,
          byUid: "plant-1",
          byRole: "plant",
          at: Date.now(),
        })
    );
  });

  test("rejects invalid stage", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1/handovers/h1").set({
        stage: "totally_invalid",
        expectedQty: 5,
        receivedQty: 5,
        mismatch: false,
        byUid: "pickup-1",
        byRole: "pickup",
        at: Date.now(),
      })
    );
  });

  test("rejects byUid != caller", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1/handovers/h1").set({
        stage: "shop_to_pickup",
        expectedQty: 5,
        receivedQty: 5,
        mismatch: false,
        byUid: "someone-else",
        byRole: "pickup",
        at: Date.now(),
      })
    );
  });

  test("update is denied", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-1",
    });
    await seedHandover("I1", "h1", {
      stage: "shop_to_pickup",
      expectedQty: 5,
      receivedQty: 5,
      mismatch: false,
      byUid: "pickup-1",
      byRole: "pickup",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1/handovers/h1").update({ receivedQty: 6 })
    );
  });

  test("delete is denied", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-1",
    });
    await seedHandover("I1", "h1", {
      stage: "shop_to_pickup",
      expectedQty: 5,
      receivedQty: 5,
      mismatch: false,
      byUid: "pickup-1",
      byRole: "pickup",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(ctx.firestore().doc("invoices/I1/handovers/h1").delete());
  });
});

describe("/invoices/{id}/payments — append-only with cross-doc balance check", () => {
  test("shop creates payment with balanceAfter == parent.amountPaid", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    // Simulate the in-tx state: parent already updated to amountPaid=30.
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 30,
      netPayable: 100,
      paymentStatus: "partial",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("invoices/I1/payments/p1")
        .set({
          amount: 30,
          method: "cash",
          balanceAfter: 30,
          byUid: "shop-A",
          at: Date.now(),
        })
    );
  });

  test("admin can create payment", async () => {
    const adminUid = await seedAdmin(env);
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 50,
      netPayable: 100,
      paymentStatus: "partial",
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("invoices/I1/payments/p1")
        .set({
          amount: 50,
          method: "cash",
          balanceAfter: 50,
          byUid: adminUid,
          at: Date.now(),
        })
    );
  });

  test("rejects amount <= 0", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      netPayable: 100,
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/payments/p1").set({
        amount: 0,
        method: "cash",
        balanceAfter: 0,
        byUid: "shop-A",
        at: Date.now(),
      })
    );
  });

  test("rejects balanceAfter that lies about parent amountPaid", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 50,
      netPayable: 100,
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/payments/p1").set({
        amount: 30,
        method: "cash",
        balanceAfter: 30, // != parent.amountPaid (50)
        byUid: "shop-A",
        at: Date.now(),
      })
    );
  });

  test("rejects non-cash method", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 30,
      netPayable: 100,
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/payments/p1").set({
        amount: 30,
        method: "upi",
        balanceAfter: 30,
        byUid: "shop-A",
        at: Date.now(),
      })
    );
  });

  test("pickup CANNOT create payments", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 30,
      netPayable: 100,
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1/payments/p1").set({
        amount: 30,
        method: "cash",
        balanceAfter: 30,
        byUid: "pickup-1",
        at: Date.now(),
      })
    );
  });

  test("update is denied", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 30,
      netPayable: 100,
    });
    await seedPayment("I1", "p1", {
      amount: 30,
      method: "cash",
      balanceAfter: 30,
      byUid: "shop-A",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1/payments/p1").update({ amount: 99 })
    );
  });

  test("delete is denied", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 30,
      netPayable: 100,
    });
    await seedPayment("I1", "p1", {
      amount: 30,
      method: "cash",
      balanceAfter: 30,
      byUid: "shop-A",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("invoices/I1/payments/p1").delete());
  });
});
