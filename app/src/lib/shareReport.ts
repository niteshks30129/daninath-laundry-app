import { Alert } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { getOrgProfile } from "@/store/orgProfile";
import { getInvoicePdfImages, type InvoicePdfImages } from "./invoiceAssets";
import { formatINR } from "./money";
import type { ReportRow, Rollup } from "./reports";
import type { ShopBalanceRow } from "./shopBalanceReport";
import type { ShopBalance } from "@laundry/shared";

/**
 * Admin report → printable PDF (shared via the native share sheet, same
 * pipeline as the invoice/quotation PDFs).
 *
 * Two report types:
 *   - Invoice report      (Admin → Reports): filtered invoice list + totals.
 *   - Shop-balance report  (Admin → Shop balances): per-shop dues table.
 *
 * Both share the branded shell: Lush-Linen header, Nayra watermark, org
 * profile footer, generated-on stamp.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function watermarkCss(images: InvoicePdfImages): string {
  if (!images.nayraWatermark) return "";
  return `
    .watermark {
      position: fixed;
      top: 50%;
      left: 50%;
      width: 420px;
      height: 420px;
      background-image: url('${images.nayraWatermark}');
      background-size: contain;
      background-repeat: no-repeat;
      background-position: center;
      opacity: 0.05;
      transform: translate(-50%, -50%) rotate(-22deg);
      pointer-events: none;
      z-index: 0;
    }`;
}

function logoFragment(images: InvoicePdfImages): string {
  if (images.lushLinenLogo) {
    return `<img class="logo" src="${images.lushLinenLogo}" alt="Lush-Linen" />`;
  }
  return `<div class="brand">LUSH-LINEN</div>`;
}

const BASE_CSS = `
  * { box-sizing: border-box; }
  @page { margin: 18px; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #1a1a1a; margin: 0; padding: 24px;
    font-size: 11px; line-height: 1.45; position: relative;
  }
  .content { position: relative; z-index: 1; }
  .logo { height: 78px; max-width: 150px; object-fit: contain; }
  .brand { font-size: 22px; font-weight: 800; color: #B23A78; }
  .header {
    display: flex; justify-content: space-between; align-items: flex-start;
    border-bottom: 3px solid #0d7d4e; padding-bottom: 12px; margin-bottom: 16px;
    gap: 16px;
  }
  .head-meta { text-align: right; }
  .head-meta .title { font-size: 16px; font-weight: 800; color: #0d7d4e; }
  .muted { color: #777; font-size: 10px; }
  .summary {
    display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px;
  }
  .kpi {
    flex: 1; min-width: 120px;
    border: 1px solid #e3e3e3; border-radius: 6px;
    padding: 8px 10px; background: #fafafa;
  }
  .kpi .k-label {
    text-transform: uppercase; letter-spacing: 0.5px;
    font-size: 8px; color: #888; margin-bottom: 2px;
  }
  .kpi .k-value { font-size: 14px; font-weight: 700; color: #1a1a1a; }
  .kpi.accent .k-value { color: #0d7d4e; }
  .kpi.warn .k-value { color: #b45309; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  th {
    background: #f4f7f5; color: #0d7d4e;
    text-transform: uppercase; letter-spacing: 0.3px;
    font-size: 8.5px; padding: 6px 6px;
    border-bottom: 2px solid #0d7d4e; text-align: left;
  }
  th.num, td.num { text-align: right; }
  td {
    padding: 6px 6px; border-bottom: 1px solid #eee;
    vertical-align: top; font-size: 9.5px;
  }
  tr:nth-child(even) td { background: #fbfcfb; }
  tfoot td {
    font-weight: 800; border-top: 2px solid #0d7d4e;
    border-bottom: none; background: #f4f7f5; color: #0d7d4e;
  }
  .footer {
    margin-top: 20px; padding-top: 12px; border-top: 1px solid #ddd;
    color: #555; font-size: 9px; display: flex; justify-content: space-between;
  }
`;

function reportShell(opts: {
  images: InvoicePdfImages;
  title: string;
  subtitle: string;
  extraCss?: string;
  body: string;
}): string {
  const org = getOrgProfile();
  const generatedAt = new Date().toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(opts.title)}</title>
<style>${BASE_CSS}${watermarkCss(opts.images)}${opts.extraCss ?? ""}</style>
</head>
<body>
  ${opts.images.nayraWatermark ? '<div class="watermark"></div>' : ""}
  <div class="content">
    <div class="header">
      <div>
        ${logoFragment(opts.images)}
        <div class="muted" style="margin-top:6px">${escapeHtml(org.legalName)}</div>
        <div class="muted">${escapeHtml(org.address)}</div>
        <div class="muted">GSTIN: ${escapeHtml(org.gstin)}</div>
      </div>
      <div class="head-meta">
        <div class="title">${escapeHtml(opts.title)}</div>
        <div class="muted">${escapeHtml(opts.subtitle)}</div>
        <div class="muted">Generated: ${escapeHtml(generatedAt)}</div>
      </div>
    </div>
    ${opts.body}
    <div class="footer">
      <div>This is a system-generated report.</div>
      <div>${escapeHtml(org.legalName)}</div>
    </div>
  </div>
</body>
</html>`;
}

async function printAndShare(html: string, fileLabel: string): Promise<void> {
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
    dialogTitle: fileLabel,
    UTI: "com.adobe.pdf",
  });
}

// ---------------------------------------------------------------------------
// Invoice report
// ---------------------------------------------------------------------------

export interface InvoiceReportArgs {
  rows: ReportRow[];
  rollup: Rollup;
  /** e.g. "Invoice Report" or "Cancelled Invoices Report". */
  title: string;
  /** Date-range label, e.g. "Last 30 days". */
  rangeLabel: string;
}

export async function shareInvoiceReportPdf(args: InvoiceReportArgs): Promise<void> {
  try {
    const images = await getInvoicePdfImages();
    const { rows, rollup } = args;

    const bodyRows = rows
      .map((r) => {
        const i = r.invoice;
        // Customer-facing outstanding under Option A: measured against
        // the gross totalAmount they were billed, not the platform-payable
        // net. See reports.ts Rollup for the rationale.
        const outstanding = Math.max(0, i.totalAmount - i.amountPaid);
        const date = new Date(i.createdAt).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "2-digit",
        });
        return `<tr>
          <td>${escapeHtml(i.invoiceNumber)}</td>
          <td>${escapeHtml(date)}</td>
          <td>${escapeHtml(i.shopName)}</td>
          <td>${escapeHtml(i.customerName)}</td>
          <td>${escapeHtml(i.status)}</td>
          <td>${escapeHtml(i.paymentStatus)}</td>
          <td class="num">${formatINR(i.totalAmount)}</td>
          <td class="num">${formatINR(i.commissionAmount)}</td>
          <td class="num">${formatINR(i.netPayable)}</td>
          <td class="num">${formatINR(i.amountPaid)}</td>
          <td class="num">${formatINR(outstanding)}</td>
        </tr>`;
      })
      .join("");

    const body = `
      <div class="summary">
        <div class="kpi"><div class="k-label">Invoices</div><div class="k-value">${rollup.count}</div></div>
        <div class="kpi"><div class="k-label">Total billed</div><div class="k-value">${formatINR(rollup.totalAmount)}</div></div>
        <div class="kpi"><div class="k-label">Commission</div><div class="k-value">${formatINR(rollup.commissionAmount)}</div></div>
        <div class="kpi accent"><div class="k-label">Platform payable</div><div class="k-value">${formatINR(rollup.netPayable)}</div></div>
        <div class="kpi"><div class="k-label">Amount paid</div><div class="k-value">${formatINR(rollup.amountPaid)}</div></div>
        <div class="kpi warn"><div class="k-label">Outstanding</div><div class="k-value">${formatINR(rollup.outstanding)}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Invoice #</th>
            <th>Date</th>
            <th>Shop</th>
            <th>Customer</th>
            <th>Status</th>
            <th>Payment</th>
            <th class="num">Total</th>
            <th class="num">Comm.</th>
            <th class="num">Platform</th>
            <th class="num">Paid</th>
            <th class="num">Due</th>
          </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
        <tfoot>
          <tr>
            <td colspan="6">Totals (${rollup.count})</td>
            <td class="num">${formatINR(rollup.totalAmount)}</td>
            <td class="num">${formatINR(rollup.commissionAmount)}</td>
            <td class="num">${formatINR(rollup.netPayable)}</td>
            <td class="num">${formatINR(rollup.amountPaid)}</td>
            <td class="num">${formatINR(rollup.outstanding)}</td>
          </tr>
        </tfoot>
      </table>`;

    const html = reportShell({
      images,
      title: args.title,
      subtitle: args.rangeLabel,
      // Many columns — landscape keeps the table readable.
      extraCss: "@page { size: A4 landscape; }",
      body,
    });
    await printAndShare(html, args.title);
  } catch (e) {
    Alert.alert("Share failed", e instanceof Error ? e.message : String(e));
  }
}

// ---------------------------------------------------------------------------
// Shop-balance report
// ---------------------------------------------------------------------------

export interface ShopBalanceReportArgs {
  rows: ShopBalanceRow[];
  totals: ShopBalance;
  rangeLabel: string;
}

export async function shareShopBalanceReportPdf(
  args: ShopBalanceReportArgs
): Promise<void> {
  try {
    const images = await getInvoicePdfImages();
    const { rows, totals } = args;

    const bodyRows = rows
      .map((r) => {
        const b = r.balance;
        return `<tr>
          <td>${escapeHtml(r.shopLabel)}</td>
          <td class="num">${r.invoiceCount}</td>
          <td class="num">${formatINR(b.totalAmount)}</td>
          <td class="num">${formatINR(b.shopCommission)}</td>
          <td class="num">${formatINR(b.platformPayable)}</td>
          <td class="num">${formatINR(b.receivedByPlatform)}</td>
          <td class="num">${formatINR(b.pendingBalance)}</td>
        </tr>`;
      })
      .join("");

    const body = `
      <div class="summary">
        <div class="kpi"><div class="k-label">Shops</div><div class="k-value">${rows.length}</div></div>
        <div class="kpi"><div class="k-label">Total bill</div><div class="k-value">${formatINR(totals.totalAmount)}</div></div>
        <div class="kpi"><div class="k-label">Commission</div><div class="k-value">${formatINR(totals.shopCommission)}</div></div>
        <div class="kpi accent"><div class="k-label">Platform payable</div><div class="k-value">${formatINR(totals.platformPayable)}</div></div>
        <div class="kpi"><div class="k-label">Received</div><div class="k-value">${formatINR(totals.receivedByPlatform)}</div></div>
        <div class="kpi warn"><div class="k-label">Pending</div><div class="k-value">${formatINR(totals.pendingBalance)}</div></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>Shop</th>
            <th class="num">Invoices</th>
            <th class="num">Total bill</th>
            <th class="num">Commission</th>
            <th class="num">Platform payable</th>
            <th class="num">Received</th>
            <th class="num">Pending</th>
          </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
        <tfoot>
          <tr>
            <td>Grand totals</td>
            <td class="num">${rows.reduce((s, r) => s + r.invoiceCount, 0)}</td>
            <td class="num">${formatINR(totals.totalAmount)}</td>
            <td class="num">${formatINR(totals.shopCommission)}</td>
            <td class="num">${formatINR(totals.platformPayable)}</td>
            <td class="num">${formatINR(totals.receivedByPlatform)}</td>
            <td class="num">${formatINR(totals.pendingBalance)}</td>
          </tr>
        </tfoot>
      </table>`;

    const html = reportShell({
      images,
      title: "Shop Balances Report",
      subtitle: args.rangeLabel,
      body,
    });
    await printAndShare(html, "Shop Balances Report");
  } catch (e) {
    Alert.alert("Share failed", e instanceof Error ? e.message : String(e));
  }
}
