import {
  type RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { bootEnv, seedAdmin, seedUser } from "./_helpers";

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

async function seedCounter(value: number, id = "invoice_S1") {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`counters/${id}`).set({ value, updatedAt: Date.now() });
  });
}

describe("/counters/{id} — read", () => {
  test("any active signed-in user may read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(1);
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("counters/invoice_S1").get());
  });

  test("unauthenticated cannot read", async () => {
    await seedCounter(1);
    const ctx = env.unauthenticatedContext();
    await assertFails(ctx.firestore().doc("counters/invoice_S1").get());
  });

  test("inactive user cannot read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, false);
    await seedCounter(1);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("counters/invoice_S1").get());
  });
});

describe("/counters/{id} — create", () => {
  test("shop creates counter with value 1", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 1, updatedAt: Date.now() })
    );
  });

  test("admin creates counter with value 1", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 1, updatedAt: Date.now() })
    );
  });

  test("pickup CANNOT create", async () => {
    await seedUser(env, "pickup-1", "pickup");
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 1, updatedAt: Date.now() })
    );
  });

  test("plant CANNOT create", async () => {
    await seedUser(env, "plant-1", "plant", { plantId: "P1" });
    const ctx = env.authenticatedContext("plant-1");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 1, updatedAt: Date.now() })
    );
  });

  test("create rejects value != 1", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 5, updatedAt: Date.now() })
    );
  });

  test("create rejects extra fields", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx
        .firestore()
        .doc("counters/invoice_S1")
        .set({ value: 1, updatedAt: Date.now(), extra: "nope" })
    );
  });

  test("inactive shop CANNOT create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, false);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 1, updatedAt: Date.now() })
    );
  });
});

describe("/counters/{id} — update (monotonic +1)", () => {
  test("shop can increment by exactly +1", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(5);
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("counters/invoice_S1").update({ value: 6, updatedAt: Date.now() })
    );
  });

  test("admin can increment by exactly +1", async () => {
    const adminUid = await seedAdmin(env);
    await seedCounter(5);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("counters/invoice_S1").update({ value: 6, updatedAt: Date.now() })
    );
  });

  test("update rejects +2", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(5);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").update({ value: 7, updatedAt: Date.now() })
    );
  });

  test("update rejects -1", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(5);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").update({ value: 4, updatedAt: Date.now() })
    );
  });

  test("update rejects same value", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(5);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").update({ value: 5, updatedAt: Date.now() })
    );
  });

  test("update rejects unrelated field changes", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(5);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx
        .firestore()
        .doc("counters/invoice_S1")
        .update({ value: 6, foo: "bar", updatedAt: Date.now() })
    );
  });

  test("pickup CANNOT update", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedCounter(5);
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").update({ value: 6, updatedAt: Date.now() })
    );
  });
});

describe("/counters/{id} — delete", () => {
  test("admin cannot delete a counter", async () => {
    const adminUid = await seedAdmin(env);
    await seedCounter(1);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("counters/invoice_S1").delete());
  });

  test("shop cannot delete a counter", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedCounter(1);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("counters/invoice_S1").delete());
  });
});
