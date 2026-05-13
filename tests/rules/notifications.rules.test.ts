import {
  type RulesTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import { bootEnv, seedUser } from "./_helpers";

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

async function seedNotification(uid: string, id: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`notifications/${uid}/items/${id}`).set(doc);
  });
}

describe("/notifications/{uid}/items/{id}", () => {
  test("recipient can read their own notification", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedNotification("shop-A", "n1", {
      title: "Pickup assigned",
      body: "Order I1 has been picked up",
      isRead: false,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("notifications/shop-A/items/n1").get());
  });

  test("non-recipient cannot read another user's notification", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "shop-B", "shop", { shopId: "S2" });
    await seedNotification("shop-A", "n1", {
      title: "x",
      body: "y",
      isRead: false,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-B");
    await assertFails(ctx.firestore().doc("notifications/shop-A/items/n1").get());
  });

  test("any active user can write a notification for any recipient", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "pickup-1", "pickup");
    const ctx = env.authenticatedContext("pickup-1");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("notifications/shop-A/items/n1")
        .set({
          title: "Pickup completed",
          body: "Order I1 received from shop",
          isRead: false,
          at: Date.now(),
        })
    );
  });

  test("inactive user cannot write a notification", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "pickup-1", "pickup", {}, false);
    const ctx = env.authenticatedContext("pickup-1");
    await assertFails(
      ctx
        .firestore()
        .doc("notifications/shop-A/items/n1")
        .set({
          title: "x",
          body: "y",
          isRead: false,
          at: Date.now(),
        })
    );
  });

  test("recipient marks their notification as read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedNotification("shop-A", "n1", {
      title: "x",
      body: "y",
      isRead: false,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(
      ctx.firestore().doc("notifications/shop-A/items/n1").update({
        isRead: true,
        readAt: Date.now(),
      })
    );
  });

  test("recipient cannot update unrelated fields", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedNotification("shop-A", "n1", {
      title: "x",
      body: "y",
      isRead: false,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("notifications/shop-A/items/n1").update({
        title: "tampered",
      })
    );
  });

  test("non-recipient cannot mark someone else's notification read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "shop-B", "shop", { shopId: "S2" });
    await seedNotification("shop-A", "n1", {
      title: "x",
      body: "y",
      isRead: false,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-B");
    await assertFails(
      ctx.firestore().doc("notifications/shop-A/items/n1").update({
        isRead: true,
      })
    );
  });

  test("recipient deletes their own notification", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedNotification("shop-A", "n1", {
      title: "x",
      body: "y",
      isRead: true,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertSucceeds(ctx.firestore().doc("notifications/shop-A/items/n1").delete());
  });

  test("non-recipient cannot delete", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await seedUser(env, "shop-B", "shop", { shopId: "S2" });
    await seedNotification("shop-A", "n1", {
      title: "x",
      body: "y",
      isRead: false,
      at: Date.now(),
    });
    const ctx = env.authenticatedContext("shop-B");
    await assertFails(ctx.firestore().doc("notifications/shop-A/items/n1").delete());
  });
});
