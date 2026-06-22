import firestore from "@react-native-firebase/firestore";
import { CustomerDocSchema, type CustomerDoc } from "@laundry/shared";

/**
 * Retail customer directory for a shop.
 *
 * Each customer doc lives at /customers/{customerId} and is scoped to
 * one shop via the `lastShopId` field. Firestore rules enforce this
 * scoping so a shop owner only sees their own contacts.
 *
 * Use these helpers in the invoice-creation flow:
 *   - listRecentCustomers  → show quick-pick chips on the form
 *   - searchCustomers      → filter as the user types (by name / phone)
 *   - saveCustomer         → upsert after a new invoice is created
 */

const col = () => firestore().collection("customers");

// ---------- reads ----------

/** Fetch up to `limit` most-recently-created customers for a shop. */
export async function listRecentCustomers(
  shopId: string,
  limit = 10
): Promise<CustomerDoc[]> {
  const snap = await col()
    .where("lastShopId", "==", shopId)
    .orderBy("createdAt", "desc")
    .limit(limit)
    .get();
  return snap.docs.flatMap((d) => {
    const r = CustomerDocSchema.safeParse(d.data());
    return r.success ? [r.data] : [];
  });
}

/**
 * Search customers by phone (exact prefix) or name (case-insensitive
 * prefix via nameSearch field). Returns up to 20 matches.
 *
 * Firestore can't do case-insensitive full-text search, so we store a
 * lowercase `nameSearch` field for prefix queries when saving a customer.
 */
export async function searchCustomers(
  shopId: string,
  query: string
): Promise<CustomerDoc[]> {
  const q = query.trim().toLowerCase();
  if (!q) return listRecentCustomers(shopId);

  // Phone search: if query looks like digits, match on phone prefix.
  const isPhone = /^[0-9+\- ]{3,}$/.test(q);
  const field = isPhone ? "phone" : "nameSearch";
  const snap = await col()
    .where("lastShopId", "==", shopId)
    .where(field, ">=", isPhone ? q : q)
    .where(field, "<=", q + "")
    .limit(20)
    .get();
  return snap.docs.flatMap((d) => {
    const r = CustomerDocSchema.safeParse(d.data());
    return r.success ? [r.data] : [];
  });
}

// ---------- writes ----------

export interface SaveCustomerInput {
  name: string;
  phone: string;
  address?: string;
  shopId: string;
  callerUid: string;
}

/**
 * Create a new customer contact.
 * Returns the generated customerId.
 */
export async function saveCustomer(input: SaveCustomerInput): Promise<string> {
  const ref = col().doc();
  const now = Date.now();
  const doc: CustomerDoc & { nameSearch: string } = {
    customerId: ref.id,
    name: input.name.trim(),
    // lowercase for prefix-search queries
    nameSearch: input.name.trim().toLowerCase(),
    phone: input.phone.trim(),
    ...(input.address?.trim() ? { address: input.address.trim() } : {}),
    type: "retail",
    lastShopId: input.shopId,
    createdBy: input.callerUid,
    createdAt: now,
  };
  await ref.set(doc);
  return ref.id;
}

/**
 * Update mutable fields on an existing customer.
 * Immutable fields (customerId, createdBy, createdAt) are never touched.
 */
export async function updateCustomer(
  customerId: string,
  patch: Partial<Pick<CustomerDoc, "name" | "phone" | "address">>
): Promise<void> {
  const update: Record<string, unknown> = { updatedAt: Date.now() };
  if (patch.name !== undefined) {
    update.name = patch.name.trim();
    update.nameSearch = patch.name.trim().toLowerCase();
  }
  if (patch.phone !== undefined) update.phone = patch.phone.trim();
  if (patch.address !== undefined) update.address = patch.address.trim();
  await col().doc(customerId).update(update);
}
