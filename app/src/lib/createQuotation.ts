import firestore, {
  FirebaseFirestoreTypes,
} from "@react-native-firebase/firestore";
import {
  SERVICE_PRESETS,
  computeQuoteTotals,
  type CreateQuotationInput,
  type QuotationDoc,
  type QuoteLine,
  type ServiceCategory,
} from "@laundry/shared";
import { getOrgProfile } from "@/store/orgProfile";

/**
 * Atomic createQuotation transaction.
 *
 * Reads:
 *   - /counters/quotation_{category}              (may not exist yet)
 *
 * Writes (single tx):
 *   - /counters/quotation_{category}              create or +1
 *   - /quotations/{quotationId}                   new doc
 *
 * Quotation numbers are per-category: NC-2026-000001, PC-2026-000007, etc.
 * The `_{category}` in the counter id matches the service preset's
 * lowercase enum value (with hyphens preserved).
 */

interface CreateQuotationArgs {
  caller: { uid: string };
  input: CreateQuotationInput;
}

interface CreateQuotationResult {
  quotationId: string;
  quotationNumber: string;
  grandTotal: number;
  balance: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Compute each line's `amount` so the persisted doc is self-consistent. */
function fillLineAmounts(items: CreateQuotationInput["items"]): QuoteLine[] {
  return items.map((it) => {
    const gross = round2(it.qty * it.rate);
    const amount = round2(gross - (it.discount ?? 0));
    return {
      description: it.description,
      ...(it.hsn ? { hsn: it.hsn } : {}),
      rate: it.rate,
      qty: it.qty,
      // Persist the unit chosen on the form (kg / hrs / months / etc).
      // Omit when missing/default-"pcs" so older docs read back the same
      // way and we don't fatten the doc unnecessarily.
      ...(it.unit && it.unit !== "pcs" ? { unit: it.unit } : {}),
      ...(it.discount && it.discount > 0 ? { discount: it.discount } : {}),
      amount,
    };
  });
}

export async function createQuotation(
  args: CreateQuotationArgs,
): Promise<CreateQuotationResult> {
  const { caller, input } = args;
  const db = firestore();

  const category: ServiceCategory = input.category;
  const counterRef = db.doc(`counters/quotation_${category}`);
  const quotationRef = db.collection("quotations").doc();
  const quotationId = quotationRef.id;

  return db.runTransaction(async (tx) => {
    const counterSnap = await tx.get(counterRef);
    const lastSeq = readSeq(counterSnap);
    const nextSeq = lastSeq + 1;

    const preset = SERVICE_PRESETS[category];
    const year = new Date().getFullYear();
    const quotationNumber = `${preset.numberPrefix}-${year}-${String(nextSeq).padStart(6, "0")}`;

    const items = fillLineAmounts(input.items);

    // GST resolution: customer state vs platform state decides intra/inter.
    const platform = getOrgProfile();
    const intraState = input.gst
      ? input.customer.stateCode === platform.stateCode
      : false;

    const totals = computeQuoteTotals({
      items,
      gstRate: input.gst?.rate,
      intraState,
      receivedAmount: input.receivedAmount ?? 0,
    });

    const now = Date.now();
    const doc: QuotationDoc = {
      quotationId,
      quotationNumber,
      category,
      docType: input.docType ?? "quotation",
      customer: input.customer,
      items,
      subTotal: totals.subTotal,
      totalDiscount: totals.totalDiscount,
      total: totals.total,
      ...(totals.gst ? { gst: totals.gst } : {}),
      grandTotal: totals.grandTotal,
      receivedAmount: totals.receivedAmount,
      balance: totals.balance,
      paymentStatus: totals.paymentStatus,
      ...(input.dueDate ? { dueDate: input.dueDate } : {}),
      ...(input.terms ? { terms: input.terms } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      createdBy: caller.uid,
      createdAt: now,
    };

    if (counterSnap.exists) {
      tx.update(counterRef, { value: nextSeq, updatedAt: now });
    } else {
      tx.set(counterRef, { value: nextSeq, updatedAt: now });
    }
    tx.set(quotationRef, doc);

    return {
      quotationId,
      quotationNumber,
      grandTotal: totals.grandTotal,
      balance: totals.balance,
    };
  }) as Promise<CreateQuotationResult>;
}

function readSeq(snap: FirebaseFirestoreTypes.DocumentSnapshot): number {
  if (!snap.exists) return 0;
  const v = snap.data()?.value;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}
