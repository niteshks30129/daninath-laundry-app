import { Alert } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { LAUNDRY_SERVICE_LABELS, type InvoiceDoc } from "@laundry/shared";
import { formatINR } from "./money";
import { getOrgProfile } from "@/store/orgProfile";
import { getInvoicePdfImages, type InvoicePdfImages } from "./invoiceAssets";

/**
 * Customer-facing invoice as a printable PDF. Sent to customers via the
 * native share sheet (WhatsApp / email / Drive…). This is the CUSTOMER
 * copy: commission is internal between shop and platform and never
 * appears here — the customer sees line items, total, paid, and balance.
 *
 * Layout summary:
 *   - Header: Lush-Linen logo (PNG; fallback to text mark if missing)
 *   - Body  : items table + totals
 *   - Behind: Nayra Solutions watermark, faded + rotated, on every page
 *   - Promo : org-wide rotating banner above the footer (admin-editable)
 *   - Footer: "Thank you" / signature line for GST invoices
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface BuildContext {
  images: InvoicePdfImages;
  promoMessage: string | null;
}

function buildInvoiceHtml(invoice: InvoiceDoc, ctx: BuildContext): string {
  if (invoice.gst?.enabled) return buildGstInvoiceHtml(invoice, ctx);
  return buildRetailInvoiceHtml(invoice, ctx);
}

// ---------- shared fragments ----------

function lushLogoFragment(images: InvoicePdfImages): string {
  if (images.lushLinenLogo) {
    return `<img class="logo" src="${images.lushLinenLogo}" alt="Lush-Linen" />`;
  }
  return `
    <div class="logo-fallback">
      <div class="brand">LUSH-LINEN</div>
      <div class="tagline">Specially designed for Laundry Services</div>
    </div>`;
}

function watermarkCss(images: InvoicePdfImages): string {
  if (!images.nayraWatermark) return "";
  // Real element (not body::before) so that expo-print's WebView renderer
  // reliably renders the watermark. position:fixed repeats it on every
  // page when the PDF engine paginates. opacity ≈ 0.06 keeps it faint.
  return `
    .watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      width: 460px;
      height: 460px;
      background-image: url('${images.nayraWatermark}');
      background-size: contain;
      background-repeat: no-repeat;
      background-position: center;
      opacity: 0.06;
      transform: translate(-50%, -50%) rotate(-22deg);
      pointer-events: none;
      z-index: 0;
    }`;
}

function promoBannerFragment(promo: string | null): string {
  if (!promo) return "";
  return `
    <div class="promo">
      <span class="promo-badge">OFFER</span>
      <span class="promo-text">${escapeHtml(promo)}</span>
    </div>`;
}

// Colours pulled straight from the Lush-Linen logo: magenta for the
// brand mark, dark-blue for the script tagline. Green retained for the
// totals strip so existing customers don't get a jarring redesign.
const BASE_CSS = `
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #1a1a1a;
    margin: 0;
    padding: 32px;
    font-size: 12px;
    line-height: 1.5;
    position: relative;
  }
  .content { position: relative; z-index: 1; }
  .logo { height: 120px; max-width: 160px; object-fit: contain; }
  .logo-fallback .brand {
    font-size: 26px;
    font-weight: 800;
    color: #B23A78;
    letter-spacing: 1px;
  }
  .logo-fallback .tagline {
    font-size: 10px;
    color: #2350A0;
    font-style: italic;
  }
  .header {
    border-bottom: 3px solid #0d7d4e;
    padding-bottom: 16px;
    margin-bottom: 24px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
  }
  .meta { text-align: right; font-size: 11px; }
  .meta strong { font-size: 13px; }
  .sect {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 24px;
    margin-bottom: 24px;
  }
  .label {
    text-transform: uppercase;
    letter-spacing: 0.8px;
    font-size: 10px;
    color: #888;
    margin-bottom: 4px;
  }
  .muted { color: #777; font-size: 10px; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 16px;
  }
  th {
    background: #f4f7f5;
    color: #0d7d4e;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    font-size: 10px;
    padding: 8px 10px;
    border-bottom: 2px solid #0d7d4e;
    text-align: left;
  }
  th.num, td.num { text-align: right; }
  td {
    padding: 10px;
    border-bottom: 1px solid #eee;
    vertical-align: top;
  }
  .totals { margin-left: auto; width: 280px; }
  .totals .row { display: flex; justify-content: space-between; padding: 6px 0; }
  .totals .row.grand {
    border-top: 2px solid #0d7d4e;
    margin-top: 6px;
    padding-top: 10px;
    font-weight: 700;
    color: #0d7d4e;
    font-size: 14px;
  }
  .totals .row.balance {
    border-top: 1px dashed #aaa;
    margin-top: 6px;
    padding-top: 10px;
    font-weight: 700;
  }
  .notes {
    background: #fffbe8;
    border-left: 3px solid #d4a017;
    padding: 8px 12px;
    margin-bottom: 16px;
    font-size: 11px;
  }
  .promo {
    margin: 20px 0 12px;
    background: linear-gradient(90deg, #fff7e0, #ffe9b3);
    border-left: 4px solid #d97706;
    border-radius: 6px;
    padding: 12px 14px;
    font-size: 11px;
    color: #78350f;
    display: flex;
    gap: 10px;
    align-items: flex-start;
  }
  .promo-badge {
    background: #d97706;
    color: #fff;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.6px;
    flex-shrink: 0;
  }
  .promo-text { flex: 1; line-height: 1.45; }
  .footer {
    margin-top: 28px;
    padding-top: 16px;
    border-top: 1px solid #ddd;
    text-align: center;
    color: #555;
    font-size: 11px;
  }
  .stamp {
    display: inline-block;
    background: #0d7d4e;
    color: white;
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 10px;
    letter-spacing: 1px;
    font-weight: 700;
    margin-bottom: 8px;
  }
  .sig { text-align: right; }
  .sig .line {
    border-top: 1px solid #555;
    width: 200px;
    margin: 40px 0 4px auto;
  }
`;

// ---------- retail template ----------

function buildRetailInvoiceHtml(invoice: InvoiceDoc, ctx: BuildContext): string {
  const date = new Date(invoice.createdAt).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const balance = Math.max(0, invoice.totalAmount - invoice.amountPaid);

  const rows = invoice.items
    .map((it) => {
      const svc = it.service
        ? `<div class="muted">${escapeHtml(LAUNDRY_SERVICE_LABELS[it.service])}</div>`
        : "";
      return `
        <tr>
          <td>
            <div>${escapeHtml(it.name)}</div>
            ${svc}
          </td>
          <td class="num">${it.qty}</td>
          <td class="num">${formatINR(it.rate)}</td>
          <td class="num">${formatINR(it.amount)}</td>
        </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
<style>${BASE_CSS}${watermarkCss(ctx.images)}</style>
</head>
<body>
  ${ctx.images.nayraWatermark ? '<div class="watermark"></div>' : ""}
  <div class="content">
    <div class="header">
      <div>${lushLogoFragment(ctx.images)}</div>
      <div class="meta">
        <div><strong>Invoice ${escapeHtml(invoice.invoiceNumber)}</strong></div>
        <div>${escapeHtml(date)}</div>
      </div>
    </div>

    <div class="sect">
      <div>
        <div class="label">From</div>
        <div><strong>${escapeHtml(invoice.shopName)}</strong></div>
        <div class="muted">Shop ID: ${escapeHtml(invoice.shopId)}</div>
      </div>
      <div>
        <div class="label">Bill to</div>
        <div><strong>${escapeHtml(invoice.customerName)}</strong></div>
        ${invoice.customerPhone ? `<div class="muted">${escapeHtml(invoice.customerPhone)}</div>` : ""}
        ${invoice.customerAddress ? `<div class="muted">${escapeHtml(invoice.customerAddress)}</div>` : ""}
      </div>
    </div>

    ${invoice.specialNotes ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(invoice.specialNotes)}</div>` : ""}

    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th class="num">Qty</th>
          <th class="num">Rate</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="totals">
      <div class="row">
        <span>Subtotal</span>
        <span>${formatINR(invoice.totalAmount)}</span>
      </div>
      <div class="row grand">
        <span>Total</span>
        <span>${formatINR(invoice.totalAmount)}</span>
      </div>
      <div class="row">
        <span>Paid</span>
        <span>${formatINR(invoice.amountPaid)}</span>
      </div>
      <div class="row balance">
        <span>Balance due</span>
        <span>${formatINR(balance)}</span>
      </div>
    </div>

    ${promoBannerFragment(ctx.promoMessage)}

    <div class="footer">Thank you for choosing Lush-Linen.</div>
  </div>
</body>
</html>`;
}

// ---------- GST tax-invoice template ----------

function buildGstInvoiceHtml(invoice: InvoiceDoc, ctx: BuildContext): string {
  const gst = invoice.gst;
  if (!gst?.enabled) {
    return buildRetailInvoiceHtml(invoice, ctx);
  }
  const orgProfile = getOrgProfile();

  const date = new Date(invoice.createdAt).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const balance = Math.max(0, gst.grandTotal - invoice.amountPaid);

  const rows = invoice.items
    .map((it) => {
      const svc = it.service
        ? `<div class="muted">${escapeHtml(LAUNDRY_SERVICE_LABELS[it.service])}</div>`
        : "";
      return `
        <tr>
          <td>
            <div>${escapeHtml(it.name)}</div>
            ${svc}
          </td>
          <td class="num">${escapeHtml(gst.hsn)}</td>
          <td class="num">${it.qty}</td>
          <td class="num">${formatINR(it.rate)}</td>
          <td class="num">${formatINR(it.amount)}</td>
        </tr>`;
    })
    .join("");

  const taxRows = gst.intraState
    ? `
      <div class="row">
        <span>CGST @ ${gst.rate / 2}%</span>
        <span>${formatINR(gst.cgst)}</span>
      </div>
      <div class="row">
        <span>SGST @ ${gst.rate / 2}%</span>
        <span>${formatINR(gst.sgst)}</span>
      </div>`
    : `
      <div class="row">
        <span>IGST @ ${gst.rate}%</span>
        <span>${formatINR(gst.igst)}</span>
      </div>`;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>Tax Invoice ${escapeHtml(gst.invoiceNumberGst)}</title>
<style>${BASE_CSS}${watermarkCss(ctx.images)}
  .totals { width: 320px; }
  .gst-footer {
    margin-top: 28px;
    padding-top: 16px;
    border-top: 1px solid #ddd;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    color: #555;
    font-size: 11px;
  }
</style>
</head>
<body>
  ${ctx.images.nayraWatermark ? '<div class="watermark"></div>' : ""}
  <div class="content">
    <div class="header">
      <div>
        <div class="stamp">TAX INVOICE</div>
        ${lushLogoFragment(ctx.images)}
        <div class="muted" style="margin-top:6px">${escapeHtml(orgProfile.legalName)}</div>
        <div class="muted">${escapeHtml(orgProfile.address)}</div>
        <div class="muted">GSTIN: ${escapeHtml(orgProfile.gstin)} · State code: ${escapeHtml(orgProfile.stateCode)}</div>
      </div>
      <div class="meta">
        <div><strong>Invoice ${escapeHtml(gst.invoiceNumberGst)}</strong></div>
        <div class="muted">Internal ref: ${escapeHtml(invoice.invoiceNumber)}</div>
        <div>${escapeHtml(date)}</div>
      </div>
    </div>

    <div class="sect">
      <div>
        <div class="label">Pickup shop</div>
        <div><strong>${escapeHtml(invoice.shopName)}</strong></div>
        <div class="muted">Shop ID: ${escapeHtml(invoice.shopId)}</div>
      </div>
      <div>
        <div class="label">Bill to</div>
        <div><strong>${escapeHtml(invoice.customerName)}</strong></div>
        ${invoice.customerPhone ? `<div class="muted">${escapeHtml(invoice.customerPhone)}</div>` : ""}
        ${invoice.customerAddress ? `<div class="muted">${escapeHtml(invoice.customerAddress)}</div>` : ""}
        <div class="muted">GSTIN: ${escapeHtml(gst.customerGstin)}</div>
        <div class="muted">${gst.intraState ? "Intra-state (CGST + SGST)" : "Inter-state (IGST)"}</div>
      </div>
    </div>

    ${invoice.specialNotes ? `<div class="muted" style="margin-bottom:16px"><strong>Notes:</strong> ${escapeHtml(invoice.specialNotes)}</div>` : ""}

    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th class="num">HSN/SAC</th>
          <th class="num">Qty</th>
          <th class="num">Rate</th>
          <th class="num">Taxable</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <div class="totals">
      <div class="row">
        <span>Taxable value</span>
        <span>${formatINR(gst.subTotal)}</span>
      </div>
      ${taxRows}
      <div class="row grand">
        <span>Grand total</span>
        <span>${formatINR(gst.grandTotal)}</span>
      </div>
      <div class="row">
        <span>Paid</span>
        <span>${formatINR(invoice.amountPaid)}</span>
      </div>
      <div class="row balance">
        <span>Balance due</span>
        <span>${formatINR(balance)}</span>
      </div>
    </div>

    ${promoBannerFragment(ctx.promoMessage)}

    <div class="gst-footer">
      <div>
        <div>This is a system-generated tax invoice.</div>
        <div class="muted">Subject to ${escapeHtml(orgProfile.stateCode)} jurisdiction.</div>
      </div>
      <div class="sig">
        <div class="line"></div>
        <div>Authorised signatory</div>
        <div class="muted">${escapeHtml(orgProfile.legalName)}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Generates a PDF of the invoice and opens the native share sheet so the
 * user can pick WhatsApp / email / Drive / etc. PDF is written to a
 * cache file (no permissions needed) and identified by invoice number.
 */
export async function shareInvoicePdf(invoice: InvoiceDoc): Promise<void> {
  try {
    const orgProfile = getOrgProfile();
    const promo = orgProfile.promoMessage?.trim() || null;
    const images = await getInvoicePdfImages();
    const html = buildInvoiceHtml(invoice, { images, promoMessage: promo });
    const { uri } = await Print.printToFileAsync({ html, base64: false });

    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert(
        "Sharing not available",
        "This device doesn't support file sharing. PDF saved to: " + uri
      );
      return;
    }

    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: `Invoice ${invoice.invoiceNumber}`,
      UTI: "com.adobe.pdf",
    });
  } catch (e) {
    Alert.alert(
      "Share failed",
      e instanceof Error ? e.message : String(e)
    );
  }
}
