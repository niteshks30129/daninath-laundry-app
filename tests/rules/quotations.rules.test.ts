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

function quotationDoc(
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    quotationId: "Q1",
    quotationNumber: "GD-2026-000001",
    category: "gardening",
    docType: "quotation",
    customer: { name: "Mr. Tushar Tayade", mobile: "9425036599" },
    items: [
      {
        description: "Annual Garden Maintenance",
        rate: 24000,
        qty: 1,
        discount: 12000,
        amount: 12000,
      },
    ],
    subTotal: 24000,
    totalDiscount: 12000,
    total: 12000,
    grandTotal: 12000,
    receivedAmount: 0,
    balance: 12000,
    paymentStatus: "unpaid",
    createdBy,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe("/quotations/{id} — Corporate quotation/invoice module", () => {
  describe("read", () => {
    test("admin can read", async () => {
      const adminUid = await seedAdmin(env);
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc("quotations/Q1").set(quotationDoc("seed"));
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(ctx.firestore().doc("quotations/Q1").get());
    });

    test("non-admin cannot read", async () => {
      await seedUser(env, "shop-A", "shop", { shopId: "S1" });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc("quotations/Q1").set(quotationDoc("seed"));
      });
      const ctx = env.authenticatedContext("shop-A");
      await assertFails(ctx.firestore().doc("quotations/Q1").get());
    });

    test("unauthenticated cannot read", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc("quotations/Q1").set(quotationDoc("seed"));
      });
      const ctx = env.unauthenticatedContext();
      await assertFails(ctx.firestore().doc("quotations/Q1").get());
    });
  });

  describe("create", () => {
    test("admin creates a Gardening quotation", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx.firestore().doc("quotations/Q1").set(quotationDoc(adminUid)),
      );
    });

    test("admin creates one quotation in each of the 6 categories", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      const db = ctx.firestore();
      const categories = [
        "laundry",
        "pest-control",
        "housekeeping",
        "gardening",
        "manpower",
        "miscellaneous",
      ] as const;
      for (let i = 0; i < categories.length; i++) {
        const id = `Q${i + 1}`;
        await assertSucceeds(
          db.doc(`quotations/${id}`).set(
            quotationDoc(adminUid, {
              quotationId: id,
              category: categories[i],
              quotationNumber: `XX-2026-00000${i + 1}`,
            }),
          ),
        );
      }
    });

    test("rejects unknown category", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid, { category: "carpentry" })),
      );
    });

    test("rejects unknown docType", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid, { docType: "estimate" })),
      );
    });

    test("rejects invalid payment status", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid, { paymentStatus: "overdue" })),
      );
    });

    test("rejects mismatched quotationId", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid, { quotationId: "OTHER" })),
      );
    });

    test("rejects createdBy != caller", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx.firestore().doc("quotations/Q1").set(quotationDoc("other-uid")),
      );
    });

    test("rejects empty items array", async () => {
      const adminUid = await seedAdmin(env);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid, { items: [] })),
      );
    });

    test("non-admin cannot create", async () => {
      await seedUser(env, "shop-A", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-A");
      await assertFails(
        ctx.firestore().doc("quotations/Q1").set(quotationDoc("shop-A")),
      );
    });
  });

  describe("update", () => {
    async function seedQuotation(adminUid: string) {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid));
      });
    }

    test("admin can promote quotation → invoice", async () => {
      const adminUid = await seedAdmin(env);
      await seedQuotation(adminUid);
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .update({ docType: "invoice", updatedAt: Date.now() }),
      );
    });

    test("admin can record partial payment", async () => {
      const adminUid = await seedAdmin(env);
      await seedQuotation(adminUid);
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .update({
            receivedAmount: 5000,
            balance: 7000,
            paymentStatus: "partial",
            updatedAt: Date.now(),
          }),
      );
    });

    test("category is immutable post-create", async () => {
      const adminUid = await seedAdmin(env);
      await seedQuotation(adminUid);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .update({ category: "pest-control", updatedAt: Date.now() }),
      );
    });

    test("quotationNumber is immutable", async () => {
      const adminUid = await seedAdmin(env);
      await seedQuotation(adminUid);
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .update({
            quotationNumber: "FAKE-2026-000099",
            updatedAt: Date.now(),
          }),
      );
    });

    test("non-admin cannot update", async () => {
      const adminUid = await seedAdmin(env);
      await seedQuotation(adminUid);
      await seedUser(env, "shop-A", "shop", { shopId: "S1" });
      const ctx = env.authenticatedContext("shop-A");
      await assertFails(
        ctx
          .firestore()
          .doc("quotations/Q1")
          .update({ docType: "invoice", updatedAt: Date.now() }),
      );
    });
  });

  describe("delete", () => {
    test("admin cannot delete (retention)", async () => {
      const adminUid = await seedAdmin(env);
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx
          .firestore()
          .doc("quotations/Q1")
          .set(quotationDoc(adminUid));
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(ctx.firestore().doc("quotations/Q1").delete());
    });
  });
});

describe("/counters/quotation_{category}", () => {
  test("admin can create a quotation counter at 1", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("counters/quotation_gardening")
        .set({ value: 1, updatedAt: Date.now() }),
    );
  });

  test("admin can increment a quotation counter by +1", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .doc("counters/quotation_pest-control")
        .set({ value: 4, updatedAt: Date.now() });
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("counters/quotation_pest-control")
        .update({ value: 5, updatedAt: Date.now() }),
    );
  });

  test("non-admin cannot touch quotation counter", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx
        .firestore()
        .doc("counters/quotation_gardening")
        .set({ value: 1, updatedAt: Date.now() }),
    );
  });
});

/* -------- /clients -------- */

function clientDoc(
  createdBy: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    clientId: "C1",
    name: "Mr. Tushar Tayade",
    mobile: "9425036599",
    isActive: true,
    createdBy,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe("/clients/{id} — Corporate client directory", () => {
  test("admin can create a client", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("clients/C1").set(clientDoc(adminUid)),
    );
  });

  test("admin can read clients", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("clients/C1").set(clientDoc("seed"));
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("clients/C1").get());
  });

  test("non-admin cannot read", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("clients/C1").set(clientDoc("seed"));
    });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(ctx.firestore().doc("clients/C1").get());
  });

  test("admin can update client details", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("clients/C1").set(clientDoc(adminUid));
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("clients/C1")
        .update({
          companyName: "Tushar Pvt Ltd",
          updatedAt: Date.now(),
        }),
    );
  });

  test("clientId is immutable", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("clients/C1").set(clientDoc(adminUid));
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("clients/C1")
        .update({ clientId: "C2", updatedAt: Date.now() }),
    );
  });

  test("non-admin cannot create", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("clients/C1").set(clientDoc("shop-A")),
    );
  });

  test("admin can delete a client", async () => {
    const adminUid = await seedAdmin(env);
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().doc("clients/C1").set(clientDoc(adminUid));
    });
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("clients/C1").delete());
  });
});
