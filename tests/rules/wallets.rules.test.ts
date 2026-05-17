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

async function seedWallet(id: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`wallets/${id}`).set(doc);
  });
}

describe("/wallets/{id} — Phase 13 customer wallet", () => {
  test("admin can create a wallet", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("wallets/9999999999").set({
        customerId: "9999999999",
        balance: 0,
        updatedAt: Date.now(),
      }),
    );
  });

  test("customerId must match walletId", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("wallets/9999999999").set({
        customerId: "8888888888",
        balance: 0,
        updatedAt: Date.now(),
      }),
    );
  });

  test("non-admin (shop) cannot create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("wallets/9999999999").set({
        customerId: "9999999999",
        balance: 0,
        updatedAt: Date.now(),
      }),
    );
  });

  test("admin can update balance", async () => {
    const adminUid = await seedAdmin(env);
    await seedWallet("9999999999", {
      customerId: "9999999999",
      balance: 0,
      updatedAt: Date.now() - 1,
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("wallets/9999999999")
        .update({ balance: 100, updatedAt: Date.now() }),
    );
  });

  test("update cannot change customerId", async () => {
    const adminUid = await seedAdmin(env);
    await seedWallet("9999999999", {
      customerId: "9999999999",
      balance: 0,
      updatedAt: Date.now() - 1,
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("wallets/9999999999")
        .update({ customerId: "OTHER", balance: 50, updatedAt: Date.now() }),
    );
  });

  test("delete is denied", async () => {
    const adminUid = await seedAdmin(env);
    await seedWallet("9999999999", {
      customerId: "9999999999",
      balance: 0,
      updatedAt: Date.now(),
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("wallets/9999999999").delete());
  });

  test("non-admin cannot read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedWallet("9999999999", {
      customerId: "9999999999",
      balance: 0,
      updatedAt: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("wallets/9999999999").get());
  });
});

describe("/wallets/{id}/entries/{auto} — append-only", () => {
  function entryDoc(byUid: string, overrides: Record<string, unknown> = {}) {
    return {
      entryId: "EN1",
      delta: 100,
      reason: "topup",
      balanceAfter: 100,
      byUid,
      at: Date.now(),
      ...overrides,
    };
  }

  test("admin can append an entry", async () => {
    const adminUid = await seedAdmin(env);
    await seedWallet("9999999999", {
      customerId: "9999999999",
      balance: 0,
      updatedAt: Date.now(),
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .set(entryDoc(adminUid)),
    );
  });

  test("delta must be non-zero", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .set(entryDoc(adminUid, { delta: 0 })),
    );
  });

  test("invalid reason rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .set(entryDoc(adminUid, { reason: "vibes" })),
    );
  });

  test("non-admin cannot append", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .set(entryDoc("shop-A")),
    );
  });

  test("update is denied", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (c) =>
      c
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .set(entryDoc(adminUid)),
    );
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .update({ delta: 999 }),
    );
  });

  test("delete is denied", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (c) =>
      c
        .firestore()
        .doc("wallets/9999999999/entries/EN1")
        .set(entryDoc(adminUid)),
    );
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("wallets/9999999999/entries/EN1").delete(),
    );
  });
});

