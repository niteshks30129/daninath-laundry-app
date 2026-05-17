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

async function seedEmployee(id: string, doc: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`employees/${id}`).set(doc);
  });
}

function employeeDoc(
  byUid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = Date.now();
  return {
    employeeId: "E1",
    name: "Rahul",
    role: "pickup",
    plantId: "P1",
    baseSalary: 15000,
    joinedAt: now,
    isActive: true,
    createdBy: byUid,
    createdAt: now,
    ...overrides,
  };
}

describe("/employees/{id} — Phase 13", () => {
  test("admin can create an employee", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("employees/E1").set(employeeDoc(adminUid)),
    );
  });

  test("plant user can create an employee for their plant", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    const ctx = env.authenticatedContext("plant-A");
    await assertSucceeds(
      ctx.firestore().doc("employees/E1").set(employeeDoc("plant-A")),
    );
  });

  test("plant user CANNOT create an employee for a different plant", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    const ctx = env.authenticatedContext("plant-A");
    await assertFails(
      ctx.firestore().doc("employees/E1").set(
        employeeDoc("plant-A", { plantId: "P2" }),
      ),
    );
  });

  test("shop user cannot create an employee", async () => {
    await seedUser(env, "shop-A", "shop", { shopId: "S1" });
    const ctx = env.authenticatedContext("shop-A");
    await assertFails(
      ctx.firestore().doc("employees/E1").set(employeeDoc("shop-A")),
    );
  });

  test("invalid employee role rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("employees/E1").set(
        employeeDoc(adminUid, { role: "ceo" }),
      ),
    );
  });

  test("employeeId must match doc path", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("employees/E1").set(
        employeeDoc(adminUid, { employeeId: "WRONG" }),
      ),
    );
  });

  test("negative baseSalary rejected", async () => {
    const adminUid = await seedAdmin(env);
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("employees/E1").set(
        employeeDoc(adminUid, { baseSalary: -1 }),
      ),
    );
  });

  test("admin can read any employee", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc("someone"));
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(ctx.firestore().doc("employees/E1").get());
  });

  test("plant manager of same plant can read", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    await seedEmployee("E1", employeeDoc("admin"));
    const ctx = env.authenticatedContext("plant-A");
    await assertSucceeds(ctx.firestore().doc("employees/E1").get());
  });

  test("plant manager of OTHER plant cannot read", async () => {
    await seedUser(env, "plant-B", "plant", { plantId: "P2" });
    await seedEmployee("E1", employeeDoc("admin"));
    const ctx = env.authenticatedContext("plant-B");
    await assertFails(ctx.firestore().doc("employees/E1").get());
  });

  test("linked employee can read their own record", async () => {
    await seedUser(env, "pickup-A", "pickup");
    await seedEmployee("E1", employeeDoc("admin", { linkedUid: "pickup-A" }));
    const ctx = env.authenticatedContext("pickup-A");
    await assertSucceeds(ctx.firestore().doc("employees/E1").get());
  });

  test("plantId is immutable post-create", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc(adminUid));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx.firestore().doc("employees/E1").update({ plantId: "P2" }),
    );
  });

  test("admin can update name/baseSalary/isActive", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc(adminUid));
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx.firestore().doc("employees/E1").update({
        name: "Rahul K",
        baseSalary: 16000,
        isActive: false,
      }),
    );
  });

  test("non-admin cannot delete (only soft-delete via isActive)", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    await seedEmployee("E1", employeeDoc("admin"));
    const ctx = env.authenticatedContext("plant-A");
    await assertFails(ctx.firestore().doc("employees/E1").delete());
  });
});

describe("/employees/{id}/salaryPayments/{auto} — append-only", () => {
  function paymentDoc(byUid: string, overrides: Record<string, unknown> = {}) {
    const now = Date.now();
    return {
      salaryPaymentId: "SP1",
      employeeId: "E1",
      amount: 15000,
      forMonth: "2026-05",
      paidAt: now,
      method: "cash",
      byUid,
      at: now,
      ...overrides,
    };
  }

  test("admin can record a salary payment", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc("admin"));
    const ctx = env.authenticatedContext(adminUid);
    await assertSucceeds(
      ctx
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .set(paymentDoc(adminUid)),
    );
  });

  test("plant manager of same plant can record a payment", async () => {
    await seedUser(env, "plant-A", "plant", { plantId: "P1" });
    await seedEmployee("E1", employeeDoc("admin", { plantId: "P1" }));
    const ctx = env.authenticatedContext("plant-A");
    await assertSucceeds(
      ctx
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .set(paymentDoc("plant-A")),
    );
  });

  test("plant manager of OTHER plant CANNOT record", async () => {
    await seedUser(env, "plant-B", "plant", { plantId: "P2" });
    await seedEmployee("E1", employeeDoc("admin", { plantId: "P1" }));
    const ctx = env.authenticatedContext("plant-B");
    await assertFails(
      ctx
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .set(paymentDoc("plant-B")),
    );
  });

  test("malformed forMonth rejected", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc("admin"));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .set(paymentDoc(adminUid, { forMonth: "May-2026" })),
    );
  });

  test("amount must be > 0", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc("admin"));
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .set(paymentDoc(adminUid, { amount: 0 })),
    );
  });

  test("update is denied", async () => {
    const adminUid = await seedAdmin(env);
    await seedEmployee("E1", employeeDoc("admin"));
    await env.withSecurityRulesDisabled(async (c) =>
      c
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .set(paymentDoc(adminUid)),
    );
    const ctx = env.authenticatedContext(adminUid);
    await assertFails(
      ctx
        .firestore()
        .doc("employees/E1/salaryPayments/SP1")
        .update({ amount: 99999 }),
    );
  });
});
