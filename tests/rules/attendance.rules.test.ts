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

async function seedEmployee(
  employeeId: string,
  doc: Record<string, unknown>,
): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`employees/${employeeId}`).set(doc);
  });
}

function attendanceDoc(
  byUid: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    employeeId: "E1",
    date: "2026-05-17",
    status: "present",
    markedBy: byUid,
    markedByRole: "admin",
    markedAt: Date.now(),
    ...overrides,
  };
}

const PATH = "employees/E1/attendance/2026-05-17";

describe("/employees/{id}/attendance/{date} — Phase 13", () => {
  describe("create", () => {
    test("admin can mark a plant employee", async () => {
      const adminUid = await seedAdmin(env);
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(
        ctx.firestore().doc(PATH).set(attendanceDoc(adminUid)),
      );
    });

    test("plant manager of same plant can mark", async () => {
      await seedUser(env, "plant-A", "plant", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext("plant-A");
      await assertSucceeds(
        ctx
          .firestore()
          .doc(PATH)
          .set(attendanceDoc("plant-A", { markedByRole: "plant" })),
      );
    });

    test("plant manager of DIFFERENT plant cannot mark", async () => {
      await seedUser(env, "plant-B", "plant", { plantId: "P2" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext("plant-B");
      await assertFails(
        ctx
          .firestore()
          .doc(PATH)
          .set(attendanceDoc("plant-B", { markedByRole: "plant" })),
      );
    });

    test("linked employee can self check-in as present", async () => {
      await seedUser(env, "linked-uid", "pickup", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        linkedUid: "linked-uid",
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext("linked-uid");
      await assertSucceeds(
        ctx
          .firestore()
          .doc(PATH)
          .set(attendanceDoc("linked-uid", { markedByRole: "self" })),
      );
    });

    test("linked employee CANNOT self-mark as absent", async () => {
      await seedUser(env, "linked-uid", "pickup", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        linkedUid: "linked-uid",
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext("linked-uid");
      await assertFails(
        ctx
          .firestore()
          .doc(PATH)
          .set(
            attendanceDoc("linked-uid", {
              markedByRole: "self",
              status: "absent",
            }),
          ),
      );
    });

    test("non-linked stranger cannot self-mark", async () => {
      await seedUser(env, "stranger", "pickup", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        linkedUid: "someone-else",
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext("stranger");
      await assertFails(
        ctx
          .firestore()
          .doc(PATH)
          .set(attendanceDoc("stranger", { markedByRole: "self" })),
      );
    });

    test("doc id must equal date field", async () => {
      const adminUid = await seedAdmin(env);
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("employees/E1/attendance/2026-05-18")
          .set(attendanceDoc(adminUid, { date: "2026-05-17" })),
      );
    });

    test("invalid status rejected", async () => {
      const adminUid = await seedAdmin(env);
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc(PATH)
          .set(attendanceDoc(adminUid, { status: "vacation" })),
      );
    });

    test("malformed date doc id rejected", async () => {
      const adminUid = await seedAdmin(env);
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertFails(
        ctx
          .firestore()
          .doc("employees/E1/attendance/17-05-2026")
          .set(attendanceDoc(adminUid, { date: "17-05-2026" })),
      );
    });
  });

  describe("read", () => {
    test("plant manager of same plant can read", async () => {
      await seedUser(env, "plant-A", "plant", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "plant_ironing",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(PATH).set(attendanceDoc("seed"));
      });
      const ctx = env.authenticatedContext("plant-A");
      await assertSucceeds(ctx.firestore().doc(PATH).get());
    });

    test("linked self can read own attendance", async () => {
      await seedUser(env, "linked-uid", "pickup", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        linkedUid: "linked-uid",
        createdBy: "seed",
        createdAt: Date.now(),
      });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(PATH).set(attendanceDoc("seed"));
      });
      const ctx = env.authenticatedContext("linked-uid");
      await assertSucceeds(ctx.firestore().doc(PATH).get());
    });

    test("plant manager of OTHER plant cannot read", async () => {
      await seedUser(env, "plant-B", "plant", { plantId: "P2" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(PATH).set(attendanceDoc("seed"));
      });
      const ctx = env.authenticatedContext("plant-B");
      await assertFails(ctx.firestore().doc(PATH).get());
    });
  });

  describe("delete", () => {
    test("admin can delete", async () => {
      const adminUid = await seedAdmin(env);
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(PATH).set(attendanceDoc("seed"));
      });
      const ctx = env.authenticatedContext(adminUid);
      await assertSucceeds(ctx.firestore().doc(PATH).delete());
    });

    test("plant manager cannot delete", async () => {
      await seedUser(env, "plant-A", "plant", { plantId: "P1" });
      await seedEmployee("E1", {
        employeeId: "E1",
        name: "Rahul",
        role: "pickup",
        plantId: "P1",
        baseSalary: 15000,
        joinedAt: Date.now(),
        isActive: true,
        createdBy: "seed",
        createdAt: Date.now(),
      });
      await env.withSecurityRulesDisabled(async (ctx) => {
        await ctx.firestore().doc(PATH).set(attendanceDoc("seed"));
      });
      const ctx = env.authenticatedContext("plant-A");
      await assertFails(ctx.firestore().doc(PATH).delete());
    });
  });
});
