import {
  type RulesTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import { bootEnv, seedAdmin, seedUser, seedInvoice } from "./_helpers";

/**
 * Phase 9 hardening — extra rule edge cases not covered by the per-domain
 * suites. These target footguns we noticed while wiring the client-side
 * transactions: subtle ways a malicious / buggy client could try to
 * sneak invalid writes past the rule engine.
 */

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

describe("payment loop edge cases", () => {
  test("partial-payment write rejected when amountPaid does not strictly increase", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(
      env,
      "I1",
      {
        status: "RECEIVED_AT_SHOP",
        amountPaid: 40,
        paymentStatus: "partial",
        netPayable: 100,
      },
      "shop-A"
    );
    const ctx = env.authenticatedContext("shop-A");
    // Same amountPaid (no strict increase) should be rejected.
    await assertFails(
      ctx
        .firestore()
        .doc("invoices/I1")
        .update({ amountPaid: 40, paymentStatus: "partial", updatedAt: Date.now() })
    );
  });

  test("partial-payment write rejected when amountPaid lands exactly on netPayable", async () => {
    // The closing payment must come through the T11 status-change branch
    // (status -> PAYMENT_SETTLED, paymentStatus -> settled). The partial
    // loop is restricted to amountPaid < netPayable.
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(
      env,
      "I1",
      {
        status: "RECEIVED_AT_SHOP",
        amountPaid: 80,
        paymentStatus: "partial",
        netPayable: 100,
      },
      "shop-A"
    );
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 100,
        paymentStatus: "partial",
        updatedAt: Date.now(),
      })
    );
  });

  test("partial-payment write rejected when paymentStatus jumps to settled without status change", async () => {
    // paymentStatus=='settled' while status stays RECEIVED_AT_SHOP would
    // imply the invoice is fully paid but never visited PAYMENT_SETTLED.
    // The partial-loop branch only accepts 'partial'; the transition
    // branch requires status to actually change.
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(
      env,
      "I1",
      {
        status: "RECEIVED_AT_SHOP",
        amountPaid: 80,
        paymentStatus: "partial",
        netPayable: 100,
      },
      "shop-A"
    );
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 90,
        paymentStatus: "settled",
        updatedAt: Date.now(),
      })
    );
  });

  test("T11 closing payment accepted only when amountPaid == netPayable AND paymentStatus == settled", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(
      env,
      "I1",
      {
        status: "RECEIVED_AT_SHOP",
        amountPaid: 80,
        paymentStatus: "partial",
        netPayable: 100,
      },
      "shop-A"
    );
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "PAYMENT_SETTLED",
        amountPaid: 100,
        paymentStatus: "settled",
        updatedAt: Date.now(),
      })
    );
  });

  test("T11 closing payment rejected when amountPaid < netPayable", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(
      env,
      "I1",
      {
        status: "RECEIVED_AT_SHOP",
        amountPaid: 80,
        paymentStatus: "partial",
        netPayable: 100,
      },
      "shop-A"
    );
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "PAYMENT_SETTLED",
        amountPaid: 90,
        paymentStatus: "settled",
        updatedAt: Date.now(),
      })
    );
  });
});

describe("counter cross-shop guard", () => {
  test("shop owner cannot bump a counter belonging to another shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    // Seed the foreign-shop counter at value 5.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("counters/invoice_S2").set({
        counterId: "invoice_S2",
        value: 5,
      });
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S2").update({ value: 6 })
    );
  });

  test("admin can bump any shop's counter", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("counters/invoice_S2").set({
        counterId: "invoice_S2",
        value: 5,
      });
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("counters/invoice_S2").update({ value: 6 })
    );
  });
});

describe("inactive-user gate on transitions", () => {
  test("inactive shop owner cannot fire T1 (submit for pickup)", async () => {
    // isActive=false on the user doc — should fail even though the shop
    // ownership and from/to status are otherwise valid.
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, /* isActive */ false);
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", { shopId: "S1", status: "CREATED" }, "shop-A");
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "AWAITING_PICKUP",
        assignedPickupBoyUid: "pickup-1",
        pickupBoyName: "Pickup 1",
        updatedAt: Date.now(),
      })
    );
  });

  test("inactive pickup cannot fire T2 (verify shop-to-pickup)", async () => {
    await seedUser(env, "pickup-1", "pickup", {}, /* isActive */ false);
    await seedInvoice(
      env,
      "I1",
      {
        shopId: "S1",
        status: "AWAITING_PICKUP",
        assignedPickupBoyUid: "pickup-1",
        pickupBoyName: "Pickup 1",
      },
      "shop-A"
    );
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "RECEIVED_FROM_SHOP",
        updatedAt: Date.now(),
      })
    );
  });
});
