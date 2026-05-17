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

async function seedExpense(id: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`expenses/${id}`).set(doc);
  });
}

function baseDoc(byUid: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = Date.now();
  return {
    scope: "platform",
    category: "misc",
    amount: 1500,
    paidAt: now,
    method: "cash",
    note: "Office supplies",
    byUid,
    createdAt: now,
    ...overrides,
  };
}

describe("/expenses/{id} — Phase 13 back-office", () => {
  test("admin can create platform expense", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("expenses/E1").set(baseDoc(adminUid)),
    );
  });

  test("admin can create shop-scoped expense with shopId", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("expenses/E1").set(
        baseDoc(adminUid, { scope: "shop", shopId: "S1", category: "rent" }),
      ),
    );
  });

  test("admin can create plant-scoped expense with plantId", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("expenses/E1").set(
        baseDoc(adminUid, { scope: "plant", plantId: "P1", category: "utilities" }),
      ),
    );
  });

  test("shop-scoped expense WITHOUT shopId is rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(
        baseDoc(adminUid, { scope: "shop" }),
      ),
    );
  });

  test("invalid category rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(
        baseDoc(adminUid, { category: "bogus" }),
      ),
    );
  });

  test("amount must be > 0", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(baseDoc(adminUid, { amount: 0 })),
    );
  });

  test("method must be cash or bank", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(baseDoc(adminUid, { method: "card" })),
    );
  });

  test("byUid must match caller", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(baseDoc("someone-else")),
    );
  });

  test("non-admin (shop role) cannot create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(baseDoc("shop-A")),
    );
  });

  test("non-admin (plant role) cannot create", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    const ctx = env.authenticatedContext("plant-A");
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(
        baseDoc("plant-A", { scope: "plant", plantId: "P1" }),
      ),
    );
  });

  test("unauthenticated cannot create", async () => {
    const ctx = env.unauthenticatedContext();
    await assertFails(
      ctx.firestore().doc("expenses/E1").set(baseDoc("anon")),
    );
  });

  test("admin can read any expense", async () => {
    const adminUid = await seedAdmin(env);
    await seedExpense("E1", baseDoc("someone"));
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("expenses/E1").get());
  });

  test("non-admin cannot read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedExpense("E1", baseDoc("admin"));
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("expenses/E1").get());
  });

  test("update is denied (even admin)", async () => {
    const adminUid = await seedAdmin(env);
    await seedExpense("E1", baseDoc(adminUid));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("expenses/E1").update({ amount: 9999 }),
    );
  });

  test("delete is denied (even admin)", async () => {
    const adminUid = await seedAdmin(env);
    await seedExpense("E1", baseDoc(adminUid));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("expenses/E1").delete());
  });
});
