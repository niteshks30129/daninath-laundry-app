import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  AUDIT_LOG_RETENTION_MS,
  RATE_CARD,
  RateCardDocSchema,
  ShopDocSchema,
  computeGstBreakup,
  computeShopCommission,
  resolveRateCardLine,
  type CreateInvoiceInput,
  type GstBlock,
  type InvoiceDoc,
  type InvoiceItem,
  type RateCardItem,
  type ShopDoc,
} from "@laundry/shared";
import { round2 } from "./money";
import { getOrgProfile } from "@/store/orgProfile";

/**
 * Atomic createInvoice transaction.
 *
 * Reads:
 *   - /shops/{shopId}              (commission percent + code)
 *   - /system/rateCard             (authoritative catalog; missing → bundled)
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
  const rateCardRef = db.doc("system/rateCard");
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

    // /system/rateCard is the authoritative catalog. If admin hasn't seeded
    // it yet we fall back to the bundled defaults — same effect as before
    // the catalog moved to Firestore.
    const rateCardSnap = await tx.get(rateCardRef);
    const catalog: ReadonlyArray<RateCardItem> = (() => {
      if (!rateCardSnap.exists) return RATE_CARD;
      const parsed = RateCardDocSchema.safeParse(rateCardSnap.data());
      return parsed.success ? parsed.data.items : RATE_CARD;
    })();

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
      const { rate, name } = resolveRateCardLine(i.itemType, i.service, catalog);
      const amount = round2(i.qty * rate);
      return {
        itemType: i.itemType,
        service: i.service,
        name,
        qty: i.qty,
        rate,
        amount,
      };
    });
    const totalAmount = round2(items.reduce((s, l) => s + l.amount, 0));
    // v2 commission: a single percent on the gross. Snapshot the absolute
    // rupee value onto the invoice so later edits to shop.commissionPercent
    // don't retro-affect already-issued invoices.
    const commissionAmount = computeShopCommission(shop, totalAmount);

    // GST (Module 4 / BLUEPRINT §19): when the form supplied gst input,
    // compute the tax breakup against the platform's org profile. The
    // customer's grand-total bill (netPayable) becomes tax-inclusive.
    let gst: GstBlock | undefined;
    let netPayable: number;
    if (input.gst) {
      const orgProfile = getOrgProfile();
      const intraState = input.gst.customerStateCode === orgProfile.stateCode;
      const breakup = computeGstBreakup({
        subTotal: totalAmount,
        rate: input.gst.rate,
        intraState,
      });
      gst = {
        enabled: true,
        customerGstin: input.gst.customerGstin,
        hsn: input.gst.hsn,
        rate: input.gst.rate,
        intraState,
        subTotal: breakup.subTotal,
        cgst: breakup.cgst,
        sgst: breakup.sgst,
        igst: breakup.igst,
        grandTotal: breakup.grandTotal,
        invoiceNumberGst: `${shop.code}/GST/${year}/${String(nextSeq).padStart(6, "0")}`,
      };
      netPayable = breakup.grandTotal;
    } else {
      netPayable = round2(totalAmount - commissionAmount);
    }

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
      ...(gst ? { gst } : {}),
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
      expiresAt: firestore.Timestamp.fromMillis(now + AUDIT_LOG_RETENTION_MS),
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
