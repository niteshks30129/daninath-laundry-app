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

async function seedAuditLog(id: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`auditLogs/${id}`).set(doc);
  });
}

describe("/auditLogs/{id} — append-only, admin-read", () => {
  test("active shop user can append a log entry", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("auditLogs/log-1")
        .set({
          action: "submitForPickup",
          byUid: "shop-A",
          byRole: "shop",
          invoiceId: "I1",
          at: Date.now(),
        })
    );
  });

  test("rejects byUid != caller", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("auditLogs/log-1").set({
        action: "x",
        byUid: "someone-else",
        byRole: "shop",
        at: Date.now(),
      })
    );
  });

  test("rejects byRole != caller's role", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("auditLogs/log-1").set({
        action: "x",
        byUid: "shop-A",
        byRole: "admin",
        at: Date.now(),
      })
    );
  });

  test("inactive user cannot append", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, false);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("auditLogs/log-1").set({
        action: "x",
        byUid: "shop-A",
        byRole: "shop",
        at: Date.now(),
      })
    );
  });

  test("unauthenticated cannot append", async () => {
    const ctx = env.unauthenticatedContext();
    await assertFails(
      ctx.firestore().doc("auditLogs/log-1").set({
        action: "x",
        byUid: "anon",
        byRole: "shop",
        at: Date.now(),
      })
    );
  });

  test("admin can read any log", async () => {
    const adminUid = await seedAdmin(env);
    await seedAuditLog("log-1", {
      action: "x",
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("auditLogs/log-1").get());
  });

  test("non-admin cannot read logs (even their own)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedAuditLog("log-1", {
      action: "x",
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("auditLogs/log-1").get());
  });

  test("update is denied (admin too)", async () => {
    const adminUid = await seedAdmin(env);
    await seedAuditLog("log-1", {
      action: "x",
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("auditLogs/log-1").update({ action: "y" })
    );
  });

  test("delete is denied (admin too)", async () => {
    const adminUid = await seedAdmin(env);
    await seedAuditLog("log-1", {
      action: "x",
      byUid: "shop-A",
      byRole: "shop",
      at: Date.now(),
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("auditLogs/log-1").delete());
  });
});
