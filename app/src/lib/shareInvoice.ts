import { Alert, Linking, Share } from "react-native";
import { LAUNDRY_SERVICE_LABELS, type InvoiceDoc } from "@laundry/shared";
import { formatINR } from "./money";

/**
 * Customer-facing invoice text. Designed for WhatsApp / SMS / plain share.
 *
 * Key rule: this is the CUSTOMER copy. Commission is internal — between
 * the shop and the platform — and never appears here. The customer sees
 * the line-by-line breakdown, the total, what they've paid so far, and
 * the balance due.
 *
 * WhatsApp renders `*bold*`, `_italic_`, and ``` `mono` ``` if present.
 */
export function buildInvoiceMessage(invoice: InvoiceDoc): string {
  const date = new Date(invoice.createdAt).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const lines: string[] = [];
  lines.push("*Lush-Linen*");
  lines.push(`Invoice: ${invoice.invoiceNumber}`);
  lines.push(`Date: ${date}`);
  lines.push("");
  lines.push(`Shop: ${invoice.shopName}`);
  lines.push(`Customer: ${invoice.customerName}`);
  if (invoice.customerPhone) lines.push(`Phone: ${invoice.customerPhone}`);
  if (invoice.customerAddress) lines.push(`Address: ${invoice.customerAddress}`);
  if (invoice.specialNotes) lines.push(`Notes: ${invoice.specialNotes}`);
  lines.push("");
  lines.push("*Items*");
  for (const it of invoice.items) {
    const svc = it.service ? ` · ${LAUNDRY_SERVICE_LABELS[it.service]}` : "";
    lines.push(`• ${it.name}`);
    lines.push(`   ${it.qty} × ${formatINR(it.rate)}${svc} = ${formatINR(it.amount)}`);
  }
  lines.push("");
  const balance = Math.max(0, invoice.totalAmount - invoice.amountPaid);
  lines.push(`*Total:* ${formatINR(invoice.totalAmount)}`);
  lines.push(`Paid: ${formatINR(invoice.amountPaid)}`);
  lines.push(`*Balance due:* ${formatINR(balance)}`);
  lines.push("");
  lines.push("Thank you for choosing Lush-Linen.");
  return lines.join("\n");
}

/**
 * WhatsApp expects the phone in international format with NO `+`, spaces,
 * or punctuation — e.g. "919999999999". Returns null if we can't extract
 * at least 10 digits; the caller falls back to a generic share so the
 * user can pick a recipient manually.
 */
function normalizePhoneForWhatsApp(raw: string | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10) return null;
  // Assume India if the user typed a bare 10-digit local number.
  return digits.length === 10 ? `91${digits}` : digits;
}

/**
 * Opens WhatsApp with the customer's phone pre-filled and the invoice
 * message ready to send. Falls back to the generic Share sheet if
 * WhatsApp isn't installed or the phone can't be normalized.
 */
export async function shareInvoiceOnWhatsApp(invoice: InvoiceDoc): Promise<void> {
  const message = buildInvoiceMessage(invoice);
  const phone = normalizePhoneForWhatsApp(invoice.customerPhone);

  // Build both forms: deep link (preferred when WhatsApp is installed)
  // and the wa.me web URL (universal fallback that still launches the app
  // when it is installed).
  const deep = phone
    ? `whatsapp://send?phone=${phone}&text=${encodeURIComponent(message)}`
    : `whatsapp://send?text=${encodeURIComponent(message)}`;
  const web = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  try {
    const canDeep = await Linking.canOpenURL(deep);
    if (canDeep) {
      await Linking.openURL(deep);
      return;
    }
    await Linking.openURL(web);
  } catch {
    // Last-ditch fallback: native share sheet so the user can still send
    // it somewhere.
    await shareInvoiceGeneric(invoice);
  }
}

/**
 * Native share sheet — lets the user pick any installed app (WhatsApp,
 * SMS, email, Notes…). Useful when the customer's phone isn't on
 * WhatsApp or we couldn't normalize it.
 */
export async function shareInvoiceGeneric(invoice: InvoiceDoc): Promise<void> {
  const message = buildInvoiceMessage(invoice);
  try {
    await Share.share({
      message,
      title: `Invoice ${invoice.invoiceNumber}`,
    });
  } catch (e) {
    Alert.alert("Share failed", e instanceof Error ? e.message : String(e));
  }
}
