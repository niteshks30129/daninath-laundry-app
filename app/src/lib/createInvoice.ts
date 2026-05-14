import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  ShopDocSchema,
  resolveCommissionPerUnit,
  resolveRateCardLine,
  type CreateInvoiceInput,
  type InvoiceDoc,
  type InvoiceItem,
  type ShopDoc,
} from "@laundry/shared";
import { round2 } from "./money";

/**
 * Atomic createInvoice transaction.
 *
 * Reads:
 *   - /shops/{shopId}              (commission rules + code)
 *   - /counters/invoice_{shopId}   (last sequence number; may not exist yet)
 *
 * Writes (all in the same transaction so rules see a consistent before/after):
 *   - /counters/invoice_{shopId}                   create or +1 update
 *   - /invoices/{invoiceId}                        new doc, status=CREATED
 *   - /invoices/{invoiceId}/statusHistory/{auto}   first status entry
 *   - /auditLogs/{auto}                            createInvoice action
 *
 * No `partial`/`failure` partial states are ever written: the transaction is
 * either applied entirely (per Firestore semantics) or not at all.
 */

interface CreateInvoiceArgs {
  caller: { uid: string; role: "shop" | "admin"; name: string };
  input: CreateInvoiceInput;
}

interface CreateInvoiceResult {
  invoiceId: string;
  invoiceNumber: string;
  totalAmount: number;
  commissionAmount: number;
  netPayable: number;
}

export async function createInvoice(
  args: CreateInvoiceArgs
): Promise<CreateInvoiceResult> {
  const { caller, input } = args;
  const db = firestore();

  const shopRef = db.doc(`shops/${input.shopId}`);
  const counterRef = db.doc(`counters/invoice_${input.shopId}`);
  // Pre-allocate the invoice doc id outside the transaction so we can
  // reference it for both the parent and the statusHistory subcollection.
  const invoiceRef = db.collection("invoices").doc();
  const invoiceId = invoiceRef.id;
  const statusHistoryRef = invoiceRef.collection("statusHistory").doc();
  const auditRef = db.collection("auditLogs").doc();

  return db.runTransaction(async (tx) => {
    const shopSnap = await tx.get(shopRef);
    if (!shopSnap.exists) {
      throw new Error(`Shop ${input.shopId} does not exist.`);
    }
    const shop = parseShop(shopSnap);
    if (!shop.isActive) {
      throw new Error(`Shop ${input.shopId} is inactive.`);
    }

    const counterSnap = await tx.get(counterRef);
    const lastSeq = readSeq(counterSnap);
    const nextSeq = lastSeq + 1;
    const year = new Date().getFullYear();
    const invoiceNumber = `${shop.code}-${year}-${String(nextSeq).padStart(6, "0")}`;

    // Rate-lock: resolve name + rate from the central rate card. The
    // client never gets to set these — "the rate I fix once, all shops
    // follow". Any attempt to pass an unknown itemType or an unsupported
    // service throws and aborts the whole transaction.
    const items: InvoiceItem[] = input.items.map((i) => {
      const { rate, name } = resolveRateCardLine(i.itemType, i.service);
      const commissionPerUnit = resolveCommissionPerUnit(shop, i.itemType);
      const amount = round2(i.qty * rate);
      const commissionAmount = round2(i.qty * commissionPerUnit);
      return {
        itemType: i.itemType,
        service: i.service,
        name,
        qty: i.qty,
        rate,
        amount,
        commissionPerUnit,
        commissionAmount,
      };
    });
    const totalAmount = round2(items.reduce((s, l) => s + l.amount, 0));
    const commissionAmount = round2(items.reduce((s, l) => s + l.commissionAmount, 0));
    const netPayable = round2(totalAmount - commissionAmount);

    const now = Date.now();
    const invoiceDoc: InvoiceDoc = {
      invoiceId,
      invoiceNumber,
      shopId: input.shopId,
      shopName: shop.name,
      customerId: input.customer.customerId ?? `cust_${now}`,
      customerName: input.customer.name,
      customerPhone: input.customer.phone,
      ...(input.customer.address ? { customerAddress: input.customer.address } : {}),
      items,
      totalAmount,
      commissionAmount,
      netPayable,
      amountPaid: 0,
      status: "CREATED",
      paymentStatus: "unpaid",
      ...(input.specialNotes ? { specialNotes: input.specialNotes } : {}),
      createdBy: caller.uid,
      createdAt: now,
      updatedAt: now,
    };

    if (counterSnap.exists) {
      tx.update(counterRef, { value: nextSeq, updatedAt: now });
    } else {
      tx.set(counterRef, { value: nextSeq, updatedAt: now });
    }
    tx.set(invoiceRef, invoiceDoc);
    tx.set(statusHistoryRef, {
      from: null,
      to: "CREATED",
      action: "createInvoice",
      byUid: caller.uid,
      byRole: caller.role,
      at: now,
    });
    tx.set(auditRef, {
      action: "createInvoice",
      byUid: caller.uid,
      byRole: caller.role,
      invoiceId,
      shopId: input.shopId,
      at: now,
    });

    return { invoiceId, invoiceNumber, totalAmount, commissionAmount, netPayable };
  }) as Promise<CreateInvoiceResult>;
}

function parseShop(snap: FirebaseFirestoreTypes.DocumentSnapshot): ShopDoc {
  const parsed = ShopDocSchema.safeParse(snap.data());
  if (!parsed.success) {
    throw new Error(`Shop doc ${snap.id} failed validation: ${parsed.error.message}`);
  }
  return parsed.data;
}

function readSeq(snap: FirebaseFirestoreTypes.DocumentSnapshot): number {
  if (!snap.exists) return 0;
  const v = snap.data()?.value;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}
