import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const PROJECT_ID = "demo-laundry-rules";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(
        resolve(__dirname, "../../firestore.rules"),
        "utf8"
      ),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(":")[0] ?? "127.0.0.1",
      port: Number(
        process.env.FIRESTORE_EMULATOR_HOST?.split(":")[1] ?? "8080"
      ),
    },
  });
});

afterAll(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

async function seedAdmin(uid = "admin-1", isActive = true) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`users/${uid}`).set({
      uid,
      email: `${uid}@example.com`,
      name: "Admin",
      role: "admin",
      isActive,
      fcmTokens: [],
      createdAt: Date.now(),
    });
  });
  return uid;
}

async function seedUser(
  uid: string,
  role: "shop" | "pickup" | "plant",
  scope: Record<string, unknown> = {},
  isActive = true
) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx
      .firestore()
      .doc(`users/${uid}`)
      .set({
        uid,
        email: `${uid}@example.com`,
        name: uid,
        role,
        isActive,
        fcmTokens: [],
        createdAt: Date.now(),
        ...scope,
      });
  });
}

describe("/users/{uid}", () => {
  describe("read", () => {
    test("user can read own profile", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertSucceeds(ctx.firestore().doc("users/shop-1").get());
    });

    test("active user can read any peer's profile (workflow needs cross-role discovery)", async () => {
      // Shop owners list pickup boys when submitting an invoice, pickup
      // boys list plants to pick a destination, etc. Profile fields are
      // workflow-essential, not personal secrets — broad active-user read
      // is the v1 policy.
      await seedUser("shop-1", "shop", { shopId: "S1" });
      await seedUser("pickup-1", "pickup");
      const ctx = env.authenticatedContext("shop-1");
      await assertSucceeds(ctx.firestore().doc("users/pickup-1").get());
    });

    test("inactive user CANNOT read another user's profile", async () => {
      // Self-read is still allowed when inactive (so the user can see the
      // PendingScreen), but other reads require an active session.
      await seedUser("shop-1", "shop", { shopId: "S1" }, /* isActive */ false);
      await seedUser("pickup-1", "pickup");
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(ctx.firestore().doc("users/pickup-1").get());
    });

    test("admin can read any user", async () => {
      const adminUid = await seedAdmin();
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(ctx.firestore().doc("users/shop-1").get());
    });

    test("unauthenticated cannot read users", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.unauthenticatedContext();
      await assertFails(ctx.firestore().doc("users/shop-1").get());
    });
  });

  describe("create", () => {
    test("admin can create a shop user with shopId", async () => {
      const adminUid = await seedAdmin();
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx.firestore().doc("users/new-shop").set({
          uid: "new-shop",
          email: "newshop@example.com",
          name: "New Shop",
          role: "shop",
          shopId: "S1",
          isActive: true,
          fcmTokens: [],
          createdBy: adminUid,
          createdAt: Date.now(),
        })
      );
    });

    test("admin create rejected when role=shop has no shopId", async () => {
      const adminUid = await seedAdmin();
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("users/new-shop").set({
          uid: "new-shop",
          email: "newshop@example.com",
          name: "New Shop",
          role: "shop",
          isActive: true,
          fcmTokens: [],
          createdBy: adminUid,
          createdAt: Date.now(),
        })
      );
    });

    test("admin create rejected when uid field doesn't match doc id", async () => {
      const adminUid = await seedAdmin();
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("users/new-shop").set({
          uid: "different-uid",
          email: "x@example.com",
          name: "X",
          role: "shop",
          shopId: "S1",
          isActive: true,
          fcmTokens: [],
          createdBy: adminUid,
          createdAt: Date.now(),
        })
      );
    });

    test("admin create rejected when createdBy != caller", async () => {
      const adminUid = await seedAdmin();
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("users/new-shop").set({
          uid: "new-shop",
          email: "x@example.com",
          name: "X",
          role: "shop",
          shopId: "S1",
          isActive: true,
          fcmTokens: [],
          createdBy: "someone-else",
          createdAt: Date.now(),
        })
      );
    });

    test("non-admin cannot create another user", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx.firestore().doc("users/new-user").set({
          uid: "new-user",
          email: "new@example.com",
          name: "New",
          role: "shop",
          shopId: "S2",
          isActive: true,
          fcmTokens: [],
          createdBy: "shop-1",
          createdAt: Date.now(),
        })
      );
    });

    test("inactive admin cannot create users", async () => {
      const adminUid = await seedAdmin("admin-inactive", false);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("users/new-shop").set({
          uid: "new-shop",
          email: "x@example.com",
          name: "X",
          role: "shop",
          shopId: "S1",
          isActive: true,
          fcmTokens: [],
          createdBy: adminUid,
          createdAt: Date.now(),
        })
      );
    });
  });

  describe("update", () => {
    test("self-update allowlist accepts name/phone/fcmTokens/updatedAt", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertSucceeds(
        ctx.firestore().doc("users/shop-1").update({
          name: "Updated Name",
          phone: "+919999999999",
          fcmTokens: ["token-1"],
          updatedAt: Date.now(),
        })
      );
    });

    test("self-update rejects role change (privilege escalation)", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx.firestore().doc("users/shop-1").update({ role: "admin" })
      );
    });

    test("self-update rejects shopId change", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx.firestore().doc("users/shop-1").update({ shopId: "S99" })
      );
    });

    test("self-update rejects isActive change", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx.firestore().doc("users/shop-1").update({ isActive: false })
      );
    });

    test("self-update rejects email change (not in allowlist)", async () => {
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-1");
      await assertFails(
        ctx
          .firestore()
          .doc("users/shop-1")
          .update({ email: "new@example.com" })
      );
    });

    test("admin can deactivate any user", async () => {
      const adminUid = await seedAdmin();
      await seedUser("shop-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx
          .firestore()
          .doc("users/shop-1")
          .update({ isActive: false, updatedAt: Date.now() })
      );
    });

    test("admin can change another user's role", async () => {
      const adminUid = await seedAdmin();
      await seedUser("user-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx.firestore().doc("users/user-1").update({
          role: "pickup",
          shopId: null,
          updatedAt: Date.now(),
        })
      );
    });

    test("admin update fails if shopId removed but role stays shop", async () => {
      const adminUid = await seedAdmin();
      await seedUser("user-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("users/user-1")
          .update({ shopId: null, updatedAt: Date.now() })
      );
    });
  });

  describe("delete", () => {
    test("admin can delete a user", async () => {
      const adminUid = await seedAdmin();
      await seedUser("user-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(ctx.firestore().doc("users/user-1").delete());
    });

    test("non-admin cannot delete a user", async () => {
      await seedUser("user-1", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("user-1");
      await assertFails(ctx.firestore().doc("users/user-1").delete());
    });
  });
});

describe("/system/health", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("system/health")
        .set({ name: "daninath-laundary-app", version: "0.1.0" });
    });
  });

  test("anyone (unauthenticated) can read", async () => {
    const ctx = env.unauthenticatedContext();
    await assertSucceeds(ctx.firestore().doc("system/health").get());
  });

  test("nobody can write", async () => {
    const ctx = env.authenticatedContext("anyone");
    await assertFails(
      ctx.firestore().doc("system/health").set({ name: "evil" })
    );
  });
});

describe("locked-by-default collections (Phase 3 opens these)", () => {
  test("invoices write is denied for any signed-in user", async () => {
    const ctx = env.authenticatedContext("any-user");
    await assertFails(
      ctx.firestore().doc("invoices/foo").set({ x: 1 })
    );
  });

  test("invoices read is denied for any signed-in user", async () => {
    const ctx = env.authenticatedContext("any-user");
    await assertFails(ctx.firestore().doc("invoices/foo").get());
  });

  test("counters write is denied", async () => {
    const ctx = env.authenticatedContext("any-user");
    await assertFails(
      ctx.firestore().doc("counters/invoice_S1").set({ value: 1 })
    );
  });

  test("auditLogs write is denied", async () => {
    const ctx = env.authenticatedContext("any-user");
    await assertFails(
      ctx.firestore().doc("auditLogs/foo").set({ a: 1 })
    );
  });
});
