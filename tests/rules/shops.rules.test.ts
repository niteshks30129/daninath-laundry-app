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

function makeShop(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    shopId: "S1",
    name: "Demo Shop",
    code: "DNL01",
    ownerUid: "shop-A",
    commissionPercent: 20,
    isActive: true,
    createdAt: Date.now(),
    ...overrides,
  };
}

async function seedShop(shopId: string, overrides: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`shops/${shopId}`).set(makeShop({ shopId, ...overrides }));
  });
}

describe("/shops/{shopId}", () => {
  test("admin creates a shop", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("shops/S1").set(makeShop())
    );
  });

  test("non-admin cannot create a shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("shops/S1").set(makeShop())
    );
  });

  test("create rejects shopId mismatch", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("shops/S1").set(makeShop({ shopId: "S2" }))
    );
  });

  test("create rejects bad code format", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("shops/S1").set(makeShop({ code: "lowercase" }))
    );
  });

  test("create rejects commissionPercent < 0", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("shops/S1").set(makeShop({ commissionPercent: -1 }))
    );
  });

  test("create rejects commissionPercent > 100", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("shops/S1").set(makeShop({ commissionPercent: 101 }))
    );
  });

  test("create rejects missing commissionPercent", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    const bad = makeShop();
    delete (bad as Record<string, unknown>).commissionPercent;
    await assertFails(ctx.firestore().doc("shops/S1").set(bad));
  });

  test("active shop user can read any shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedShop("S1");
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("shops/S1").get());
  });

  test("active pickup user can read shops (needed for invoice context)", async () => {
    await seedUser(env, "pickup-1", "pickup");
    await seedShop("S1");
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(ctx.firestore().doc("shops/S1").get());
  });

  test("inactive user cannot read shops", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, false);
    await seedShop("S1");
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("shops/S1").get());
  });

  test("unauthenticated user cannot read shops", async () => {
    await seedShop("S1");
    const ctx = env.unauthenticatedContext();
    await assertFails(ctx.firestore().doc("shops/S1").get());
  });

  test("admin can update commissionPercent", async () => {
    const adminUid = await seedAdmin(env);
    await seedShop("S1");
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("shops/S1").update({
        commissionPercent: 15,
      })
    );
  });

  test("non-admin cannot update shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedShop("S1");
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("shops/S1").update({ name: "Tampered" })
    );
  });

  test("update rejects shopId change", async () => {
    const adminUid = await seedAdmin(env);
    await seedShop("S1");
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("shops/S1").update({ shopId: "S2" })
    );
  });

  test("update rejects createdAt change", async () => {
    const adminUid = await seedAdmin(env);
    await seedShop("S1", { createdAt: 1000 });
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("shops/S1").update({ createdAt: 2000 })
    );
  });

  test("delete is denied (admin too)", async () => {
    const adminUid = await seedAdmin(env);
    await seedShop("S1");
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("shops/S1").delete());
  });
});
