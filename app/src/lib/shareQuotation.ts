import { Alert } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {
  NYARA_LEGAL,
  QUOTE_UNIT_LABELS,
  SERVICE_PRESETS,
  amountToWordsIN,
  type QuotationDoc,
  type QuoteLine,
} from "@laundry/shared";
import { formatINR } from "./money";
import { getOrgProfile } from "@/store/orgProfile";
import { getBrandLogoForCategory, getInvoicePdfImages } from "./invoiceAssets";

/**
 * Corporate Quotation / Invoice → printable PDF.
 *
 * Two distinct templates:
 *   - Quotation:  pricing-pitch layout (Per Unit column, optional GST).
 *   - Invoice:    myBillBook-style layout (no Qty col, in-table Subtotal,
 *                 right-side totals box, "amount in words", BILL OF
 *                 SUPPLY / TAX INVOICE / ORIGINAL FOR RECIPIENT badges).
 *
 * Both share watermark + brand logo + role-aware T&C presets.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function nlToBr(s: string): string {
  return escapeHtml(s).replace(/\n/g, "<br/>");
}

function docTypeBadge(doc: QuotationDoc): string {
  if (doc.docType === "invoice") {
    return doc.gst?.enabled ? "TAX INVOICE" : "BILL OF SUPPLY";
  }
  return "QUOTATION";
}

/** "10 kg" / "1 pcs" — used in description / qty column. */
function unitDisplay(line: QuoteLine): string {
  const u = line.unit ?? "pcs";
  return `${line.qty} ${QUOTE_UNIT_LABELS[u]}`;
}

function watermarkCss(uri: string | null): string {
  if (!uri) return "";
  // Real element (not body::before) so expo-print's WebView renderer
  // reliably renders the watermark on every page of the PDF.
  return `
    .watermark {
      position: fixed;
      top: 50%; left: 50%;
      width: 460px; height: 460px;
      background-image: url('${uri}');
      background-size: contain;
      background-repeat: no-repeat;
      background-position: center;
      opacity: 0.05;
      transform: translate(-50%, -50%) rotate(-22deg);
      pointer-events: none;
      z-index: 0;
    }`;
}

const COMMON_CSS = `
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #1a1a1a; margin: 0; padding: 28px;
    font-size: 12px; line-height: 1.5; position: relative;
  }
  .content { position: relative; z-index: 1; }
  .muted { color: #777; font-size: 10px; }
  .label {
    text-transform: uppercase; letter-spacing: 0.8px;
    font-size: 9px; color: #888; margin-bottom: 3px;
  }
  .brand-block { display: flex; gap: 14px; align-items: flex-start; flex: 1; }
  .brand-logo {
    height: 96px; max-width: 160px; object-fit: contain; flex-shrink: 0;
    background: #fff; padding: 4px; border-radius: 4px;
  }
  .comp-gen {
    font-size: 10px; color: #555; font-style: italic; line-height: 1.5;
    padding: 8px 0; border-top: 1px dashed #bbb; border-bottom: 1px dashed #bbb;
    text-align: center;
  }
  .terms-box {
    background: #fffbe8; border-left: 3px solid #d4a017;
    padding: 10px 12px; font-size: 10px; line-height: 1.6;
    color: #4d4030; white-space: pre-line;
  }
  .terms-title {
    font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px;
    color: #7a5d00; margin-bottom: 4px; font-size: 10px;
  }
`;

/* ===================== QUOTATION TEMPLATE ===================== */

function buildQuotationHtmlInner(
  doc: QuotationDoc,
  watermark: string | null,
  logo: string | null,
): string {
  const preset = SERVICE_PRESETS[doc.category];
  const orgProfile = getOrgProfile();
  const date = new Date(doc.createdAt).toLocaleString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
  });

  const itemRows = doc.items.map((it, idx) => {
    const disc = it.discount ?? 0;
    return `<tr>
      <td class="num">${idx + 1}</td>
      <td>
        <div>${escapeHtml(it.description)}</div>
        ${it.hsn ? `<div class="muted">HSN: ${escapeHtml(it.hsn)}</div>` : ""}
      </td>
      <td class="num">${escapeHtml(unitDisplay(it))}</td>
      <td class="num">${formatINR(it.rate)}</td>
      <td class="num">${disc > 0 ? "− " + formatINR(disc) : "—"}</td>
      <td class="num">${formatINR(it.amount)}</td>
    </tr>`;
  }).join("");

  const gst = doc.gst;
  const taxRows = gst
    ? gst.intraState
      ? `<div class="t-row"><span>CGST @ ${gst.rate / 2}%</span><span>${formatINR(gst.cgst)}</span></div>
         <div class="t-row"><span>SGST @ ${gst.rate / 2}%</span><span>${formatINR(gst.sgst)}</span></div>`
      : `<div class="t-row"><span>IGST @ ${gst.rate}%</span><span>${formatINR(gst.igst)}</span></div>`
    : "";

  const termsText = doc.terms ?? preset.defaultQuotationTerms;

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<title>QUOTATION ${escapeHtml(doc.quotationNumber)}</title>
<style>
  ${COMMON_CSS}${watermarkCss(watermark)}
  .header {
    border-top: 6px solid ${preset.color}; background: ${preset.color}0F;
    padding: 14px 18px; margin-bottom: 16px;
    display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;
    border-radius: 6px;
  }
  .brand { color: ${preset.color}; font-size: 22px; font-weight: 800; letter-spacing: 0.3px; }
  .tagline { font-size: 11px; color: #555; }
  .seller { margin-top: 6px; font-size: 11px; color: #444; }
  .badge {
    display: inline-block; background: ${preset.color}; color: #fff;
    padding: 5px 12px; border-radius: 4px; font-size: 11px;
    font-weight: 700; letter-spacing: 1px; margin-bottom: 6px;
  }
  .meta { text-align: right; font-size: 11px; color: #333; }
  .meta strong { font-size: 13px; color: #111; }
  .sect { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; padding: 0 6px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th {
    background: ${preset.color}15; color: ${preset.color};
    text-transform: uppercase; letter-spacing: 0.5px;
    font-size: 10px; padding: 8px 10px;
    border-bottom: 2px solid ${preset.color}; text-align: left;
  }
  td { padding: 9px 10px; border-bottom: 1px solid #eee; vertical-align: top; }
  th.num, td.num { text-align: right; }
  .totals { margin-left: auto; width: 300px; padding: 0 6px; }
  .t-row { display: flex; justify-content: space-between; padding: 5px 0; font-size: 12px; }
  .t-row.grand {
    border-top: 2px solid ${preset.color}; margin-top: 6px; padding-top: 10px;
    font-weight: 800; color: ${preset.color}; font-size: 14px;
  }
  .t-row.balance { border-top: 1px dashed #aaa; margin-top: 6px; padding-top: 10px; font-weight: 700; }
  .footer-row { display: grid; grid-template-columns: 1.4fr 1fr; gap: 18px; margin-top: 24px; padding: 0 6px; }
  .sig { text-align: center; padding-top: 28px; }
  .sig-entity { font-size: 10px; color: #555; font-weight: 600; }
  .pay-status {
    display: inline-block; padding: 3px 10px; border-radius: 999px;
    font-size: 10px; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase;
  }
  .pay-unpaid { background: #fef3c7; color: #92400e; }
  .pay-partial { background: #dbeafe; color: #1e40af; }
  .pay-paid { background: #d1fae5; color: #065f46; }
</style></head>
<body>
  ${watermark ? '<div class="watermark"></div>' : ""}
  <div class="content">
    <div class="header">
      <div class="brand-block">
        ${logo ? `<img class="brand-logo" src="${logo}" alt="logo" />` : ""}
        <div>
          <div class="brand">${escapeHtml(preset.displayName)}</div>
          <div class="tagline">${escapeHtml(preset.tagline)}</div>
          <div class="seller">${escapeHtml(NYARA_LEGAL.entity)} · ${escapeHtml(NYARA_LEGAL.address)}</div>
        </div>
      </div>
      <div class="meta">
        <div class="badge">${escapeHtml(docTypeBadge(doc))}</div>
        <div><strong>${escapeHtml(doc.quotationNumber)}</strong></div>
        <div>Date: ${escapeHtml(date)}</div>
        ${doc.dueDate ? `<div>Valid till: ${escapeHtml(doc.dueDate)}</div>` : ""}
      </div>
    </div>

    <div class="sect">
      <div>
        <div class="label">Bill To</div>
        <div><strong>${escapeHtml(doc.customer.name)}</strong></div>
        ${doc.customer.companyName ? `<div>${escapeHtml(doc.customer.companyName)}</div>` : ""}
        ${doc.customer.address ? `<div class="muted">${nlToBr(doc.customer.address)}</div>` : ""}
        ${doc.customer.mobile ? `<div class="muted">${escapeHtml(doc.customer.mobile)}</div>` : ""}
        ${doc.customer.email ? `<div class="muted">${escapeHtml(doc.customer.email)}</div>` : ""}
        ${doc.customer.gstin ? `<div class="muted">GSTIN: ${escapeHtml(doc.customer.gstin)}</div>` : ""}
      </div>
      <div>
        <div class="label">Service Category</div>
        <div><strong>${escapeHtml(preset.displayName)}</strong></div>
        ${doc.gst?.enabled ? `<div class="muted">${doc.gst.intraState ? "Intra-state (CGST + SGST)" : "Inter-state (IGST)"}</div>` : ""}
      </div>
    </div>

    <table>
      <thead><tr>
        <th class="num">#</th>
        <th>Description</th>
        <th class="num">Per Unit</th>
        <th class="num">Rate</th>
        <th class="num">Disc.</th>
        <th class="num">Amount</th>
      </tr></thead>
      <tbody>${itemRows}</tbody>
    </table>

    <div class="totals">
      <div class="t-row"><span>Subtotal</span><span>${formatINR(doc.subTotal)}</span></div>
      ${doc.totalDiscount > 0 ? `<div class="t-row"><span>Total discount</span><span>− ${formatINR(doc.totalDiscount)}</span></div>` : ""}
      ${doc.gst ? `<div class="t-row"><span>Taxable value</span><span>${formatINR(doc.total)}</span></div>` : ""}
      ${taxRows}
      <div class="t-row grand"><span>Quotation total</span><span>${formatINR(doc.grandTotal)}</span></div>
    </div>

    <div class="footer-row">
      <div>
        <div class="terms-box">
          <div class="terms-title">Terms &amp; Conditions</div>
          ${escapeHtml(termsText)}
        </div>
        ${doc.notes ? `<div class="muted" style="margin-top:10px;"><strong>Notes:</strong> ${nlToBr(doc.notes)}</div>` : ""}
      </div>
      <div class="sig">
        <div class="comp-gen">
          This quotation is computer generated.<br/>
          Signature not required.
        </div>
        <div class="sig-entity" style="margin-top: 8px;">
          ${escapeHtml(NYARA_LEGAL.entity)}
        </div>
      </div>
    </div>
  </div>
</body></html>`;
}

/* ===================== INVOICE TEMPLATE (myBillBook-style) ===================== */

function buildInvoiceHtmlInner(
  doc: QuotationDoc,
  watermark: string | null,
  logo: string | null,
): string {
  const preset = SERVICE_PRESETS[doc.category];
  const orgProfile = getOrgProfile();
  const date = new Date(doc.createdAt).toLocaleString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });

  // Service description includes qty + unit inline (e.g. "Annual Garden
  // Maintenance — 1 yr"). For multi-qty/non-default unit, append details.
  const itemRows = doc.items.map((it) => {
    const u = it.unit ?? "pcs";
    const disc = it.discount ?? 0;
    const gross = it.qty * it.rate;
    const discPct =
      disc > 0 && gross > 0
        ? `<div class="disc-pct">(${Math.round((disc / gross) * 100)}%)</div>`
        : "";
    const qtyLine =
      it.qty !== 1 || u !== "pcs"
        ? `<div class="muted">${it.qty} ${QUOTE_UNIT_LABELS[u]}${it.hsn ? ` · HSN: ${escapeHtml(it.hsn)}` : ""}</div>`
        : it.hsn
          ? `<div class="muted">HSN: ${escapeHtml(it.hsn)}</div>`
          : "";
    return `<tr>
      <td>
        <div><strong>${escapeHtml(it.description)}</strong></div>
        ${qtyLine}
      </td>
      <td class="num">${formatINR(it.rate)}</td>
      <td class="num">${disc > 0 ? formatINR(disc) : "—"}${discPct}</td>
      <td class="num"><strong>${formatINR(it.amount)}</strong></td>
    </tr>`;
  }).join("");

  const gst = doc.gst;
  const taxRows = gst
    ? gst.intraState
      ? `<div class="t-line"><span>CGST @ ${gst.rate / 2}%</span><span>${formatINR(gst.cgst)}</span></div>
         <div class="t-line"><span>SGST @ ${gst.rate / 2}%</span><span>${formatINR(gst.sgst)}</span></div>`
      : `<div class="t-line"><span>IGST @ ${gst.rate}%</span><span>${formatINR(gst.igst)}</span></div>`
    : "";

  const termsText = doc.terms ?? preset.defaultInvoiceTerms;
  const amountWords = amountToWordsIN(doc.grandTotal);

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<title>${escapeHtml(docTypeBadge(doc))} ${escapeHtml(doc.quotationNumber)}</title>
<style>
  ${COMMON_CSS}${watermarkCss(watermark)}

  /* Header — left side has badge + brand block; right side has the
     ORIGINAL FOR RECIPIENT pill (myBillBook-style). */
  .top-row {
    display: flex; justify-content: space-between; align-items: flex-start;
    padding-bottom: 12px; border-bottom: 4px solid ${preset.color};
    margin-bottom: 0;
  }
  .badge-stack { display: flex; flex-direction: column; gap: 4px; }
  .badge {
    display: inline-block; background: ${preset.color}; color: #fff;
    padding: 5px 14px; border-radius: 4px; font-size: 11px;
    font-weight: 800; letter-spacing: 1.2px;
  }
  .orig-tag {
    display: inline-block; border: 1px solid #888; color: #555;
    padding: 4px 10px; border-radius: 4px; font-size: 9px;
    text-transform: uppercase; letter-spacing: 1.2px; font-weight: 700;
  }
  .brand { color: ${preset.color}; font-size: 22px; font-weight: 800; }
  .tagline { font-size: 11px; color: #555; }
  .seller { margin-top: 6px; font-size: 11px; color: #444; }

  /* Yellow strip: Invoice No. + Date */
  .info-bar {
    background: ${preset.color}1A;
    padding: 10px 14px; margin: 0;
    display: flex; justify-content: space-between;
    font-size: 12px; color: #1a1a1a;
  }
  .info-bar strong { color: ${preset.color}; margin-right: 4px; }

  .billto {
    padding: 14px 6px 18px; border-bottom: 1px solid #ddd; margin-bottom: 12px;
  }
  .billto-title {
    color: ${preset.color}; font-weight: 700; font-size: 11px;
    text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 4px;
  }

  table.items { width: 100%; border-collapse: collapse; margin-bottom: 0; }
  table.items th {
    background: ${preset.color}10; color: ${preset.color};
    text-transform: uppercase; letter-spacing: 0.6px;
    font-size: 10px; font-weight: 800;
    padding: 10px 12px; border-bottom: 2px solid ${preset.color}; text-align: left;
  }
  table.items th.num, table.items td.num { text-align: right; }
  table.items td { padding: 12px; border-bottom: 1px solid #eee; vertical-align: top; }
  .disc-pct { font-size: 9px; color: #888; }
  .subtotal-row td {
    padding: 10px 12px;
    border-top: 2px solid ${preset.color};
    border-bottom: none;
    font-weight: 800; color: ${preset.color};
    text-transform: uppercase; letter-spacing: 0.6px; font-size: 11px;
  }

  /* Body grid below table: terms on left, totals box on right */
  .body-grid {
    display: grid; grid-template-columns: 1.35fr 1fr;
    gap: 16px; padding: 16px 6px 0;
  }

  .totals-card {
    border: 1px solid #ddd; border-radius: 6px;
    background: #fafafa;
  }
  .t-line {
    display: flex; justify-content: space-between;
    padding: 10px 14px; font-size: 12px;
    border-bottom: 1px solid #e5e5e5;
  }
  .t-line:last-child { border-bottom: none; }
  .t-line.head {
    background: #fff; font-weight: 800; color: ${preset.color};
  }
  .t-line.grand {
    background: ${preset.color}; color: #fff;
    font-weight: 800; font-size: 14px;
  }
  .t-line.balance {
    font-weight: 800; color: #b91c1c; background: #fff;
  }
  .words {
    margin-top: 10px; padding: 8px 4px; font-size: 11px;
    color: #444; font-style: italic;
  }
  .words .label { display: block; margin-bottom: 2px; }

  /* Footer disclaimer */
  .footer-disclaimer {
    margin-top: 18px; padding: 6px 8px 0;
    display: flex; justify-content: space-between; align-items: flex-end; gap: 16px;
  }
  .sig-entity { font-size: 10px; color: #555; font-weight: 700; }
</style></head>
<body>
  ${watermark ? '<div class="watermark"></div>' : ""}
  <div class="content">
    <div class="top-row">
      <div class="brand-block">
        ${logo ? `<img class="brand-logo" src="${logo}" alt="logo" />` : ""}
        <div>
          <div class="brand">${escapeHtml(preset.displayName)}</div>
          <div class="tagline">${escapeHtml(preset.tagline)}</div>
          <div class="seller">${escapeHtml(NYARA_LEGAL.entity)} · ${escapeHtml(NYARA_LEGAL.address)}</div>
          ${doc.gst?.enabled ? `<div class="seller">GSTIN: ${escapeHtml(orgProfile.gstin)} · State: ${escapeHtml(orgProfile.stateCode)}</div>` : ""}
        </div>
      </div>
      <div class="badge-stack">
        <span class="badge">${escapeHtml(docTypeBadge(doc))}</span>
        <span class="orig-tag">Original for Recipient</span>
      </div>
    </div>

    <div class="info-bar">
      <div><strong>Invoice No.:</strong> ${escapeHtml(doc.quotationNumber)}</div>
      <div><strong>Invoice Date:</strong> ${escapeHtml(date)}</div>
      ${doc.dueDate ? `<div><strong>Due:</strong> ${escapeHtml(doc.dueDate)}</div>` : ""}
    </div>

    <div class="billto">
      <div class="billto-title">Bill To</div>
      <div><strong>${escapeHtml(doc.customer.name)}</strong></div>
      ${doc.customer.companyName ? `<div>${escapeHtml(doc.customer.companyName)}</div>` : ""}
      ${doc.customer.address ? `<div class="muted">${nlToBr(doc.customer.address)}</div>` : ""}
      ${doc.customer.mobile ? `<div class="muted">Mobile: ${escapeHtml(doc.customer.mobile)}</div>` : ""}
      ${doc.customer.email ? `<div class="muted">Email: ${escapeHtml(doc.customer.email)}</div>` : ""}
      ${doc.customer.gstin ? `<div class="muted">GSTIN: ${escapeHtml(doc.customer.gstin)}</div>` : ""}
    </div>

    <table class="items">
      <thead>
        <tr>
          <th>Services</th>
          <th class="num">Rate</th>
          <th class="num">Disc.</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
        <tr class="subtotal-row">
          <td colspan="3" class="num">Subtotal</td>
          <td class="num">${formatINR(doc.subTotal)}</td>
        </tr>
      </tbody>
    </table>

    <div class="body-grid">
      <div>
        <div class="terms-box">
          <div class="terms-title">Terms &amp; Conditions</div>
          ${escapeHtml(termsText)}
        </div>
        ${doc.notes ? `<div class="muted" style="margin-top:10px;"><strong>Notes:</strong> ${nlToBr(doc.notes)}</div>` : ""}
      </div>
      <div>
        <div class="totals-card">
          ${doc.totalDiscount > 0 ? `<div class="t-line"><span>Total discount</span><span>− ${formatINR(doc.totalDiscount)}</span></div>` : ""}
          ${gst ? `<div class="t-line"><span>Taxable value</span><span>${formatINR(doc.total)}</span></div>${taxRows}` : ""}
          <div class="t-line grand">
            <span>Total Amount</span>
            <span>${formatINR(doc.grandTotal)}</span>
          </div>
          <div class="t-line">
            <span>Received Amount</span>
            <span>${formatINR(doc.receivedAmount)}</span>
          </div>
          <div class="t-line">
            <span>Previous Balance</span>
            <span>${formatINR(0)}</span>
          </div>
          <div class="t-line balance">
            <span>Current Balance</span>
            <span>${formatINR(doc.balance)}</span>
          </div>
        </div>
        ${amountWords
          ? `<div class="words">
               <span class="label">Total Amount (in words)</span>
               ${escapeHtml(amountWords)} only
             </div>`
          : ""}
      </div>
    </div>

    <div class="footer-disclaimer">
      <div></div>
      <div style="text-align: center; max-width: 320px;">
        <div class="comp-gen">
          This invoice is computer generated.<br/>
          Signature not required.
        </div>
        <div class="sig-entity" style="margin-top: 8px;">
          ${escapeHtml(NYARA_LEGAL.entity)}
        </div>
      </div>
    </div>
  </div>
</body></html>`;
}

/* ===================== Public API ===================== */

/** Pick the right template based on docType. */
export function buildQuotationHtml(
  doc: QuotationDoc,
  watermarkDataUri: string | null,
  logoDataUri: string | null = null,
): string {
  if (doc.docType === "invoice") {
    return buildInvoiceHtmlInner(doc, watermarkDataUri, logoDataUri);
  }
  return buildQuotationHtmlInner(doc, watermarkDataUri, logoDataUri);
}

/** Generate + share PDF (WhatsApp / email / Drive — native share sheet). */
export async function shareQuotationPdf(doc: QuotationDoc): Promise<void> {
  try {
    const { nayraWatermark } = await getInvoicePdfImages();
    // Per-category brand logo (Lush-Linen / Nature Craft / SPOT-LESS /
    // ONE-STEP / Nayra circular). Watermark stays Nayra icon for all.
    const logo = getBrandLogoForCategory(doc.category);
    const html = buildQuotationHtml(doc, nayraWatermark, logo);
    const { uri } = await Print.printToFileAsync({ html, base64: false });

    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert(
        "Sharing not available",
        "This device doesn't support file sharing. PDF saved to: " + uri,
      );
      return;
    }

    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: `${doc.docType === "invoice" ? "Invoice" : "Quotation"} ${doc.quotationNumber}`,
      UTI: "com.adobe.pdf",
    });
  } catch (e) {
    Alert.alert(
      "Share failed",
      e instanceof Error ? e.message : String(e),
    );
  }
}
