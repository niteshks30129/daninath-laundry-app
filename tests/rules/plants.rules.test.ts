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

function makePlant(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    plantId: "P1",
    name: "Andheri Plant",
    isActive: true,
    createdAt: Date.now(),
    ...overrides,
  };
}

async function seedPlant(plantId: string, overrides: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`plants/${plantId}`).set(makePlant({ plantId, ...overrides }));
  });
}

describe("/plants/{plantId}", () => {
  test("admin creates a plant", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("plants/P1").set(makePlant()));
  });

  test("non-admin cannot create a plant", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("plants/P1").set(makePlant()));
  });

  test("create rejects plantId mismatch", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("plants/P1").set(makePlant({ plantId: "P2" }))
    );
  });

  test("create rejects empty name", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("plants/P1").set(makePlant({ name: "" }))
    );
  });

  test("active pickup user can read plants", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedPlant("P1");
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(ctx.firestore().doc("plants/P1").get());
  });

  test("active shop user can read plants", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedPlant("P1");
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("plants/P1").get());
  });

  test("inactive user cannot read plants", async () => {
    await seedUser(env, "pickup-1", "pickup", {}, false);
    await seedPlant("P1");
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(ctx.firestore().doc("plants/P1").get());
  });

  test("unauthenticated user cannot read plants", async () => {
    await seedPlant("P1");
    const ctx = env.unauthenticatedContext();
    await assertFails(ctx.firestore().doc("plants/P1").get());
  });

  test("admin can update plant", async () => {
    const adminUid = await seedAdmin(env);
    await seedPlant("P1");
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("plants/P1").update({ name: "Andheri West Plant" })
    );
  });

  test("non-admin cannot update plant", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedPlant("P1");
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("plants/P1").update({ name: "Tampered" })
    );
  });

  test("update rejects plantId change", async () => {
    const adminUid = await seedAdmin(env);
    await seedPlant("P1");
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("plants/P1").update({ plantId: "P2" })
    );
  });

  test("delete is denied (admin too)", async () => {
    const adminUid = await seedAdmin(env);
    await seedPlant("P1");
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("plants/P1").delete());
  });
});
