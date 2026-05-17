/**
 * Rules tests for /system/rateCard (admin-editable catalog).
 *   - Read: any active user (so CreateInvoiceScreen can render the picker
 *     and createInvoice can snapshot prices).
 *   - Write: admin only, must include items list + updatedAt.
 *   - Delete: never.
 */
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

const makeDoc = (overrides: Record<string, unknown> = {}) => ({
  items: [
    {
      itemType: "shirt",
      category: "Male",
      name: "Shirt",
      unit: "Per Pcs.",
      ironingOnly: 10,
      washingIroning: 20,
      dryCleaning: 40,
    },
  ],
  updatedAt: Date.now(),
  ...overrides,
});

async function seedRateCard(extra: Record<string, unknown> = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("system/rateCard").set(makeDoc(extra));
  });
}

describe("/system/rateCard", () => {
  describe("read", () => {
    test("active shop user can read", async () => {
      await seedUser(env, "shop-1", "shop", { shopId: "S1" });
      await seedRateCard();
      const ctx = env.authenticatedContext("shop-1");
      await assertSucceeds(ctx.firestore().doc("system/rateCard").get());
    });

    test("active pickup user can read", async () => {
      await seedUser(env, "pickup-1", "pickup");
      await seedRateCard();
      const ctx = env.authenticatedContext("pickup-1");
      await assertSucceeds(ctx.firestore().doc("system/rateCard").get());
    });

    test("active plant user can read", async () => {
      await seedUser(env, "plant-1", "plant", { plantId: "P1" });
      await seedRateCard();
      const ctx = env.authenticatedContext("plant-1");
      await assertSucceeds(ctx.firestore().doc("system/rateCard").get());
    });

    test("admin can read", async () => {
      const adminUid = await seedAdmin(env);
      await seedRateCard();
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(ctx.firestore().doc("system/rateCard").get());
    });

    test("inactive user CANNOT read", async () => {
      await seedUser(env, "shop-1", "shop", { shopId: "S1" }, false);
      await seedRateCard();
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(ctx.firestore().doc("system/rateCard").get());
    });

    test("unauthenticated CANNOT read", async () => {
      await seedRateCard();
      const ctx = env.unauthenticatedContext();
      await assertFails(ctx.firestore().doc("system/rateCard").get());
    });
  });

  describe("create / update", () => {
    test("admin can create", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx.firestore().doc("system/rateCard").set(makeDoc())
      );
    });

    test("admin can update", async () => {
      const adminUid = await seedAdmin(env);
      await seedRateCard();
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx.firestore().doc("system/rateCard").set(makeDoc({ updatedAt: Date.now() + 1 }))
      );
    });

    test("non-admin CANNOT create", async () => {
      await seedUser(env, "shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx.firestore().doc("system/rateCard").set(makeDoc())
      );
    });

    test("non-admin CANNOT update", async () => {
      await seedRateCard();
      await seedUser(env, "shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx.firestore().doc("system/rateCard").set(makeDoc({ updatedAt: Date.now() + 1 }))
      );
    });

    test("create rejects empty items list", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("system/rateCard").set(makeDoc({ items: [] }))
      );
    });

    test("create rejects non-list items", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("system/rateCard").set(makeDoc({ items: "not-a-list" }))
      );
    });

    test("create rejects missing updatedAt", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      const bad = makeDoc();
      delete (bad as Record<string, unknown>).updatedAt;
      await assertFails(ctx.firestore().doc("system/rateCard").set(bad));
    });

    test("inactive admin CANNOT create", async () => {
      await seedAdmin(env, "admin-inactive", /* isActive */ false);
      const ctx = env.authenticatedContext("admin-inactive");
      await assertFails(
        ctx.firestore().doc("system/rateCard").set(makeDoc())
      );
    });
  });

  describe("delete", () => {
    test("admin CANNOT delete", async () => {
      const adminUid = await seedAdmin(env);
      await seedRateCard();
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(ctx.firestore().doc("system/rateCard").delete());
    });
  });
});
