import {
  type RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import {
  bootEnv,
  seedAdmin,
  seedUser,
  seedInvoice,
  makeInvoice,
} from "./_helpers";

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

describe("/invoices/{invoiceId} — read", () => {
  test("admin can read any invoice", async () => {
    const adminUid = await seedAdmin(env);
    await seedInvoice(env, "I1", { shopId: "S1" });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("invoices/I1").get());
  });

  test("shop owner can read invoice in their shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("invoices/I1").get());
  });

  test("shop owner CANNOT read invoice in another shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { shopId: "S2" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("invoices/I1").get());
  });

  test("assigned pickup can read", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      shopId: "S1",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(ctx.firestore().doc("invoices/I1").get());
  });

  test("unassigned pickup CANNOT read", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedUser(env, "pickup-2", "pickup");
    await seedInvoice(env, "I1", {
      shopId: "S1",
      assignedPickupBoyUid: "pickup-2",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(ctx.firestore().doc("invoices/I1").get());
  });

  test("assigned plant can read", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      shopId: "S1",
      assignedPlantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertSucceeds(ctx.firestore().doc("invoices/I1").get());
  });

  test("unassigned plant CANNOT read", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      shopId: "S1",
      assignedPlantId: "P2",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertFails(ctx.firestore().doc("invoices/I1").get());
  });

  test("unauthenticated cannot read", async () => {
    await seedInvoice(env, "I1", { shopId: "S1" });
    const ctx = env.unauthenticatedContext();
    await assertFails(ctx.firestore().doc("invoices/I1").get());
  });
});

describe("/invoices/{invoiceId} — create", () => {
  test("shop owner creates a valid invoice", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "shop-A", { shopId: "S1" });
    await assertSucceeds(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("admin creates a valid invoice", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    const inv = makeInvoice("I1", adminUid, { shopId: "S1" });
    await assertSucceeds(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("non-owner shop CANNOT create (shopId mismatch)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "shop-A", { shopId: "S2" });
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("pickup CANNOT create", async () => {
    await seedUser(env, "pickup-1", "pickup");
    const ctx = env.authenticatedContext("pickup-1");
    const inv = makeInvoice("I1", "pickup-1");
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("plant CANNOT create", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    const ctx = env.authenticatedContext("plant-1");
    const inv = makeInvoice("I1", "plant-1");
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("rejects status != CREATED on create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "shop-A", { status: "AWAITING_PICKUP" });
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("rejects amountPaid != 0 on create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "shop-A", { amountPaid: 10 });
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("rejects mismatched invoiceId", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("WRONG", "shop-A");
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("rejects createdBy != caller", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "someone-else");
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("rejects empty items array", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "shop-A", { items: [] });
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });

  test("inactive shop user CANNOT create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, false);
    const ctx = env.authenticatedContext("shop-A");
    const inv = makeInvoice("I1", "shop-A");
    await assertFails(ctx.firestore().doc("invoices/I1").set(inv));
  });
});

describe("/invoices/{invoiceId} — transitions", () => {
  test("T1: shop CREATED → AWAITING_PICKUP with assignedPickupBoyUid", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "AWAITING_PICKUP",
        assignedPickupBoyUid: "pickup-1",
        pickupBoyName: "Pickup Person",
        updatedAt: Date.now(),
      })
    );
  });

  test("T1 fails without assignedPickupBoyUid", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "AWAITING_PICKUP",
        updatedAt: Date.now(),
      })
    );
  });

  test("T1 fails for non-owner shop", async () => {
    await seedUser(env, "shop-X", "shop", { shopId: "OTHER" });
    await seedInvoice(env, "I1", { status: "CREATED", shopId: "S1" });
    const ctx = env.authenticatedContext("shop-X");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "AWAITING_PICKUP",
        assignedPickupBoyUid: "pickup-1",
        updatedAt: Date.now(),
      })
    );
  });

  test("T2: assigned pickup AWAITING_PICKUP → RECEIVED_FROM_SHOP", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "RECEIVED_FROM_SHOP",
        updatedAt: Date.now(),
      })
    );
  });

  test("T2 fails for unassigned pickup", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedUser(env, "pickup-2", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-2",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "RECEIVED_FROM_SHOP",
        updatedAt: Date.now(),
      })
    );
  });

  test("T3: pickup sets assignedPlantId on RECEIVED_FROM_SHOP → IN_TRANSIT_TO_PLANT", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "RECEIVED_FROM_SHOP",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "IN_TRANSIT_TO_PLANT",
        assignedPlantId: "P1",
        plantName: "Plant One",
        updatedAt: Date.now(),
      })
    );
  });

  test("T3 fails without assignedPlantId", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "RECEIVED_FROM_SHOP",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "IN_TRANSIT_TO_PLANT",
        updatedAt: Date.now(),
      })
    );
  });

  test("T4: assigned plant IN_TRANSIT_TO_PLANT → RECEIVED_AT_PLANT", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      status: "IN_TRANSIT_TO_PLANT",
      assignedPickupBoyUid: "pickup-1",
      assignedPlantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "RECEIVED_AT_PLANT",
        updatedAt: Date.now(),
      })
    );
  });

  test("T4 fails for unassigned plant", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      status: "IN_TRANSIT_TO_PLANT",
      assignedPickupBoyUid: "pickup-1",
      assignedPlantId: "P2",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "RECEIVED_AT_PLANT",
        updatedAt: Date.now(),
      })
    );
  });

  test("T11: shop closes balance with amountPaid==netPayable", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      netPayable: 100,
      paymentStatus: "unpaid",
    });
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

  test("T11 fails if amountPaid < netPayable", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      netPayable: 100,
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "PAYMENT_SETTLED",
        amountPaid: 50,
        paymentStatus: "settled",
        updatedAt: Date.now(),
      })
    );
  });

  test("rejects illegal jump CREATED → COMPLETED", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "COMPLETED",
        updatedAt: Date.now(),
      })
    );
  });

  test("rejects regression RECEIVED_AT_PLANT → CREATED", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_PLANT",
      assignedPickupBoyUid: "pickup-1",
      assignedPlantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "CREATED",
        updatedAt: Date.now(),
      })
    );
  });
});

describe("/invoices/{invoiceId} — partial payment loop", () => {
  test("shop increases amountPaid while RECEIVED_AT_SHOP & paymentStatus=partial", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      netPayable: 100,
      paymentStatus: "unpaid",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 30,
        paymentStatus: "partial",
        updatedAt: Date.now(),
      })
    );
  });

  test("partial loop fails if amountPaid stays the same", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 30,
      netPayable: 100,
      paymentStatus: "partial",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 30,
        paymentStatus: "partial",
        updatedAt: Date.now(),
      })
    );
  });

  test("partial loop fails if amountPaid >= netPayable (must use T11)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      netPayable: 100,
      paymentStatus: "unpaid",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 100,
        paymentStatus: "partial",
        updatedAt: Date.now(),
      })
    );
  });

  test("partial loop fails for non-owner shop", async () => {
    await seedUser(env, "shop-X", "shop", { shopId: "OTHER" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      netPayable: 100,
      shopId: "S1",
    });
    const ctx = env.authenticatedContext("shop-X");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 30,
        paymentStatus: "partial",
        updatedAt: Date.now(),
      })
    );
  });
});

describe("/invoices/{invoiceId} — deliver-first flow (v3)", () => {
  test("shop delivers RECEIVED_AT_SHOP → DELIVERED_TO_CUSTOMER without payment", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      paymentStatus: "unpaid",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "DELIVERED_TO_CUSTOMER",
        updatedAt: Date.now(),
      })
    );
  });

  test("admin can deliver RECEIVED_AT_SHOP → DELIVERED_TO_CUSTOMER", async () => {
    await seedAdmin(env, "admin-1");
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_SHOP",
      amountPaid: 0,
      paymentStatus: "unpaid",
    });
    const ctx = env.authenticatedContext("admin-1");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "DELIVERED_TO_CUSTOMER",
        updatedAt: Date.now(),
      })
    );
  });

  test("non-owner shop CANNOT deliver", async () => {
    await seedUser(env, "shop-X", "shop", { shopId: "OTHER" });
    await seedInvoice(env, "I1", { status: "RECEIVED_AT_SHOP", shopId: "S1" });
    const ctx = env.authenticatedContext("shop-X");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "DELIVERED_TO_CUSTOMER",
        updatedAt: Date.now(),
      })
    );
  });

  test("partial payment AFTER delivery (status stays DELIVERED_TO_CUSTOMER)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "DELIVERED_TO_CUSTOMER",
      amountPaid: 0,
      paymentStatus: "unpaid",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 40,
        paymentStatus: "partial",
        updatedAt: Date.now(),
      })
    );
  });

  test("closing payment settles at DELIVERED_TO_CUSTOMER (amountPaid==totalAmount)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "DELIVERED_TO_CUSTOMER",
      amountPaid: 40,
      paymentStatus: "partial",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 100,
        paymentStatus: "settled",
        updatedAt: Date.now(),
      })
    );
  });

  test("payment at DELIVERED cannot exceed totalAmount", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "DELIVERED_TO_CUSTOMER",
      amountPaid: 0,
      paymentStatus: "unpaid",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        amountPaid: 150,
        paymentStatus: "settled",
        updatedAt: Date.now(),
      })
    );
  });

  test("close DELIVERED_TO_CUSTOMER → COMPLETED with outstanding balance (udhaar)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", {
      status: "DELIVERED_TO_CUSTOMER",
      amountPaid: 40,
      paymentStatus: "partial",
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("invoices/I1").update({
        status: "COMPLETED",
        updatedAt: Date.now(),
      })
    );
  });
});

describe("/invoices/{invoiceId} — locked fields", () => {
  test("shop cannot change items via update", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        items: [],
        updatedAt: Date.now(),
      })
    );
  });

  test("shop cannot change totalAmount", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "AWAITING_PICKUP",
        assignedPickupBoyUid: "pickup-1",
        totalAmount: 9999,
        updatedAt: Date.now(),
      })
    );
  });

  test("shop cannot change shopId", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED", shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        shopId: "S2",
        updatedAt: Date.now(),
      })
    );
  });

  test("shop cannot change createdBy", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1", { status: "CREATED" }, "shop-A");
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        createdBy: "someone-else",
        updatedAt: Date.now(),
      })
    );
  });
});

describe("/invoices/{invoiceId} — assignment locks", () => {
  test("pickup cannot reassign assignedPickupBoyUid mid-flow", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedInvoice(env, "I1", {
      status: "AWAITING_PICKUP",
      assignedPickupBoyUid: "pickup-1",
    });
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "RECEIVED_FROM_SHOP",
        assignedPickupBoyUid: "pickup-2",
        updatedAt: Date.now(),
      })
    );
  });

  test("plant cannot reassign assignedPlantId mid-flow", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    await seedInvoice(env, "I1", {
      status: "RECEIVED_AT_PLANT",
      assignedPickupBoyUid: "pickup-1",
      assignedPlantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-1");
    await assertFails(
      ctx.firestore().doc("invoices/I1").update({
        status: "PROCESSING",
        assignedPlantId: "P2",
        updatedAt: Date.now(),
      })
    );
  });
});

describe("/invoices/{invoiceId} — delete", () => {
  test("admin cannot delete an invoice", async () => {
    const adminUid = await seedAdmin(env);
    await seedInvoice(env, "I1");
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("invoices/I1").delete());
  });

  test("shop cannot delete an invoice", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedInvoice(env, "I1");
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("invoices/I1").delete());
  });
});
