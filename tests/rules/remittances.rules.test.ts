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

/* -------- shared seeding -------- */

async function seedRemittance(id: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`remittances/${id}`).set(doc);
  });
}

/** Minimum valid doc for a given direction. Tests override fields. */
function baseDoc(opts: {
  fromUid: string;
  fromRole: "shop" | "pickup" | "platform";
  toRole: "shop" | "pickup" | "platform";
  toUid?: string;
  amount?: number;
}): Record<string, unknown> {
  const now = Date.now();
  return {
    fromUid: opts.fromUid,
    fromRole: opts.fromRole,
    toRole: opts.toRole,
    ...(opts.toUid ? { toUid: opts.toUid } : {}),
    amount: opts.amount ?? 850,
    method: "cash",
    appliesTo: { invoiceIds: ["INV-1"] },
    byUid: opts.fromUid,
    at: now,
  };
}

describe("/remittances/{id} — Phase 10 cash trail", () => {
  /* ---------------- valid pair: shop → pickup ---------------- */

  test("shop owner can create shop → pickup", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "pickup-A", "pickup");
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({
          fromUid: "shop-A",
          fromRole: "shop",
          toRole: "pickup",
          toUid: "pickup-A",
        }),
      ),
    );
  });

  test("shop → pickup requires toUid (pickup boy)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "pickup" }),
      ),
    );
  });

  /* ---------------- valid pair: pickup → platform ---------------- */

  test("pickup boy can create pickup → platform (no toUid needed)", async () => {
    await seedUser(env, "pickup-A", "pickup");
    const ctx = env.authenticatedContext("pickup-A");
    await assertSucceeds(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({ fromUid: "pickup-A", fromRole: "pickup", toRole: "platform" }),
      ),
    );
  });

  /* ---------------- valid pair: shop → platform ---------------- */

  test("shop owner can create shop → platform (bank/admin-visit)", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "platform" }),
      ),
    );
  });

  /* ---------------- valid pair: pickup → shop (secondary flow) ---------------- */

  test("pickup boy can create pickup → shop (secondary home-delivery flow)", async () => {
    await seedUser(env, "pickup-A", "pickup");
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("pickup-A");
    await assertSucceeds(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({
          fromUid: "pickup-A",
          fromRole: "pickup",
          toRole: "shop",
          toUid: "shop-A",
        }),
      ),
    );
  });

  /* ---------------- valid pair: platform → shop (admin only) ---------------- */

  test("admin can create platform → shop", async () => {
    const adminUid = await seedAdmin(env);
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({
          fromUid: adminUid,
          fromRole: "platform",
          toRole: "shop",
          toUid: "shop-A",
        }),
      ),
    );
  });

  test("non-admin (shop) cannot create platform → shop", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({
          fromUid: "shop-A",
          fromRole: "platform",
          toRole: "shop",
          toUid: "shop-A",
        }),
      ),
    );
  });

  /* ---------------- pair rejection: wrong role tries valid-looking pair ---------------- */

  test("pickup boy CANNOT impersonate shop → pickup", async () => {
    await seedUser(env, "pickup-A", "pickup");
    const ctx = env.authenticatedContext("pickup-A");
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({
          fromUid: "pickup-A",
          fromRole: "shop",   // lying about role
          toRole: "pickup",
          toUid: "pickup-A",
        }),
      ),
    );
  });

  test("plant role cannot create any remittance", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    const ctx = env.authenticatedContext("plant-A");
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({ fromUid: "plant-A", fromRole: "pickup", toRole: "platform" }),
      ),
    );
  });

  /* ---------------- caller identity ---------------- */

  test("rejects fromUid != caller.uid", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "shop-B", "shop", { shopId: "S2" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({
          fromUid: "shop-B",   // impersonating
          fromRole: "shop",
          toRole: "platform",
        }),
      ),
    );
  });

  test("rejects byUid != caller.uid", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const doc = baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "platform" });
    doc.byUid = "shop-B";
    await assertFails(ctx.firestore().doc("remittances/R1").set(doc));
  });

  /* ---------------- field validation ---------------- */

  test("amount must be > 0", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const doc = baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "platform", amount: 0 });
    await assertFails(ctx.firestore().doc("remittances/R1").set(doc));
  });

  test("method must be cash", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const doc = baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "platform" });
    doc.method = "card";
    await assertFails(ctx.firestore().doc("remittances/R1").set(doc));
  });

  test("appliesTo must reference invoiceIds or collectionId", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    const doc = baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "platform" });
    doc.appliesTo = {}; // empty
    await assertFails(ctx.firestore().doc("remittances/R1").set(doc));
  });

  test("collectionId in appliesTo is also accepted", async () => {
    await seedUser(env, "pickup-A", "pickup");
    const ctx = env.authenticatedContext("pickup-A");
    const doc = baseDoc({ fromUid: "pickup-A", fromRole: "pickup", toRole: "platform" });
    doc.appliesTo = { collectionId: "COL-1" };
    await assertSucceeds(ctx.firestore().doc("remittances/R1").set(doc));
  });

  /* ---------------- read access ---------------- */

  test("fromUid can read their own remittance", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedRemittance("R1", baseDoc({
      fromUid: "shop-A",
      fromRole: "shop",
      toRole: "platform",
    }));
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("remittances/R1").get());
  });

  test("toUid can read remittance addressed to them", async () => {
    await seedUser(env, "pickup-A", "pickup");
    await seedRemittance("R1", baseDoc({
      fromUid: "shop-A",
      fromRole: "shop",
      toRole: "pickup",
      toUid: "pickup-A",
    }));
    const ctx = env.authenticatedContext("pickup-A");
    await assertSucceeds(ctx.firestore().doc("remittances/R1").get());
  });

  test("admin can read any remittance", async () => {
    const adminUid = await seedAdmin(env);
    await seedRemittance("R1", baseDoc({
      fromUid: "shop-A",
      fromRole: "shop",
      toRole: "platform",
    }));
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("remittances/R1").get());
  });

  test("unrelated party CANNOT read", async () => {
    await seedUser(env, "shop-B", "shop", { shopId: "S2" });
    await seedRemittance("R1", baseDoc({
      fromUid: "shop-A",
      fromRole: "shop",
      toRole: "platform",
    }));
    const ctx = env.authenticatedContext("shop-B");
    await assertFails(ctx.firestore().doc("remittances/R1").get());
  });

  test("plant user can read remittance with their plantId", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    await seedRemittance("R1", {
      ...baseDoc({
        fromUid: "pickup-A",
        fromRole: "pickup",
        toRole: "platform",
      }),
      plantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-A");
    await assertSucceeds(ctx.firestore().doc("remittances/R1").get());
  });

  test("plant user CANNOT read remittance for a different plant", async () => {
    await seedUser(env, "plant-B", "plant", { plantId: "P2" });
    await seedRemittance("R1", {
      ...baseDoc({
        fromUid: "pickup-A",
        fromRole: "pickup",
        toRole: "platform",
      }),
      plantId: "P1",
    });
    const ctx = env.authenticatedContext("plant-B");
    await assertFails(ctx.firestore().doc("remittances/R1").get());
  });

  /* ---------------- append-only ---------------- */

  test("update is denied (even admin)", async () => {
    const adminUid = await seedAdmin(env);
    await seedRemittance("R1", baseDoc({
      fromUid: "shop-A",
      fromRole: "shop",
      toRole: "platform",
    }));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("remittances/R1").update({ amount: 999 }));
  });

  test("delete is denied (even admin)", async () => {
    const adminUid = await seedAdmin(env);
    await seedRemittance("R1", baseDoc({
      fromUid: "shop-A",
      fromRole: "shop",
      toRole: "platform",
    }));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(ctx.firestore().doc("remittances/R1").delete());
  });

  /* ---------------- unauthenticated ---------------- */

  test("unauthenticated cannot create", async () => {
    const ctx = env.unauthenticatedContext();
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({ fromUid: "anon", fromRole: "shop", toRole: "platform" }),
      ),
    );
  });

  test("inactive shop user cannot create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" }, false);
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("remittances/R1").set(
        baseDoc({ fromUid: "shop-A", fromRole: "shop", toRole: "platform" }),
      ),
    );
  });
});
