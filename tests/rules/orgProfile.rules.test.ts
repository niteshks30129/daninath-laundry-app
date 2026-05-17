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

function validDoc(overrides: Record<string, unknown> = {}) {
  return {
    legalName: "Daninath Laundry Pvt Ltd",
    address: "Plot 12, Industrial Area Phase II, New Delhi 110020",
    gstin: "07AAAAA0000A1Z5",
    stateCode: "07",
    hsnDefault: "999719",
    updatedAt: Date.now(),
    ...overrides,
  };
}

async function seedOrgProfile(doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("orgProfile/main").set(doc);
  });
}

describe("/orgProfile/{id} — Phase 4 GST identity", () => {
  test("admin can create the org profile", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("orgProfile/main").set(validDoc()));
  });

  test("admin can update", async () => {
    const adminUid = await seedAdmin(env);
    await seedOrgProfile(validDoc());
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("orgProfile/main")
        .set(validDoc({ legalName: "Daninath Laundry Limited" })),
    );
  });

  test("non-admin (shop) cannot write", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("orgProfile/main").set(validDoc()));
  });

  test("invalid GSTIN length rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("orgProfile/main").set(validDoc({ gstin: "TOOSHORT" })),
    );
  });

  test("invalid state code rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("orgProfile/main")
        .set(validDoc({ stateCode: "ABC" })),
    );
  });

  test("any active user can read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedOrgProfile(validDoc());
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("orgProfile/main").get());
  });

  test("unauthenticated cannot read", async () => {
    await seedOrgProfile(validDoc());
    const ctx = env.unauthenticatedContext();
    await assertFails(ctx.firestore().doc("orgProfile/main").get());
  });

  test("delete is denied (even admin)", async () => {
    const adminUid = await seedAdmin(env);
    await seedOrgProfile(validDoc());
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("orgProfile/main").delete());
  });

  test("admin can set a promoMessage", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("orgProfile/main")
        .set(
          validDoc({
            promoMessage: "Diwali offer: 5% off on orders above Rs 500!",
          }),
        ),
    );
  });

  test("promoMessage over 280 chars rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("orgProfile/main")
        .set(validDoc({ promoMessage: "x".repeat(281) })),
    );
  });

  test("non-admin cannot set promoMessage", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx
        .firestore()
        .doc("orgProfile/main")
        .set(validDoc({ promoMessage: "Sneaky promo" })),
    );
  });
});
