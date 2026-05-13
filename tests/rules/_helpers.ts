import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const PROJECT_ID = "demo-laundry-rules";

export async function bootEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(":")[0] ?? "127.0.0.1",
      port: Number(process.env.FIRESTORE_EMULATOR_HOST?.split(":")[1] ?? "8080"),
    },
  });
}

export async function seedAdmin(
  env: RulesTestEnvironment,
  uid = "admin-1",
  isActive = true
): Promise<string> {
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

export async function seedUser(
  env: RulesTestEnvironment,
  uid: string,
  role: "shop" | "pickup" | "plant",
  scope: Record<string, unknown> = {},
  isActive = true
): Promise<string> {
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
  return uid;
}

export type InvoiceOverrides = Partial<Record<string, unknown>> & {
  status?: string;
  paymentStatus?: string;
  amountPaid?: number;
  netPayable?: number;
};

/**
 * Returns a base invoice doc that satisfies the create rule. Tests pass
 * overrides to flex specific fields. Defaults: shop S1, status CREATED,
 * unpaid, netPayable 100.
 */
export function makeInvoice(
  invoiceId: string,
  createdBy: string,
  overrides: InvoiceOverrides = {}
): Record<string, unknown> {
  const now = Date.now();
  return {
    invoiceId,
    invoiceNumber: `DNL01-2026-${invoiceId}`,
    shopId: "S1",
    shopName: "Demo Shop",
    customerId: "C1",
    customerName: "Customer",
    customerPhone: "+919999999999",
    items: [
      {
        itemType: "shirt",
        name: "Shirt",
        qty: 2,
        rate: 50,
        amount: 100,
        commissionPerUnit: 5,
        commissionAmount: 10,
      },
    ],
    totalAmount: 100,
    commissionAmount: 10,
    netPayable: 100,
    amountPaid: 0,
    status: "CREATED",
    paymentStatus: "unpaid",
    createdBy,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export async function seedInvoice(
  env: RulesTestEnvironment,
  invoiceId: string,
  overrides: InvoiceOverrides = {},
  createdBy = "shop-uid-1"
): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx
      .firestore()
      .doc(`invoices/${invoiceId}`)
      .set(makeInvoice(invoiceId, createdBy, overrides));
  });
}
