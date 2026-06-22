import { Alert } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import type {
  EmployeeDoc,
  MonthlySalaryComputation,
  SalaryConfig,
} from "@laundry/shared";
import { formatINR } from "./money";
import { getOrgProfile } from "@/store/orgProfile";
import { getInvoicePdfImages, type InvoicePdfImages } from "./invoiceAssets";

/**
 * Generates an A4 monthly payslip PDF for an employee and opens the
 * native share sheet (WhatsApp / email / Drive…). Mirrors the
 * shareInvoice.ts pattern — single HTML doc + watermark + base64 images
 * + Print.printToFileAsync → Sharing.shareAsync.
 *
 * The payslip is read-only — no actions / signatures. It captures:
 *   - Company header (Lush-Linen logo, Nayra address, watermark)
 *   - Employee block (name, role, plant, join date)
 *   - Salary policy (which day-types count as paid)
 *   - Attendance breakdown table (present/half/leave/weekoff/holiday/absent/unmarked)
 *   - Earnings: base × paidDays / daysInMonth = earned
 *   - Payment history for this month
 *   - Balance due = earned − paid this month
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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

function roleLabel(role: EmployeeDoc["role"]): string {
  return role.replace(/_/g, " ");
}

function monthDisplay(monthKey: string): string {
  const [y, m] = monthKey.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleString("en-IN", { month: "long", year: "numeric" });
}

interface BuildArgs {
  employee: EmployeeDoc;
  monthly: MonthlySalaryComputation;
  paidThisMonth: number;
  config: SalaryConfig;
  images: InvoicePdfImages;
  orgName: string;
  orgAddress: string;
  promoMessage: string | null;
}

function buildPayslipHtml(args: BuildArgs): string {
  const {
    employee,
    monthly,
    paidThisMonth,
    config,
    images,
    orgName,
    orgAddress,
    promoMessage,
  } = args;

  const balance = Math.max(
    0,
    Math.round((monthly.earnedSalary - paidThisMonth) * 100) / 100,
  );
  const monthLabel = monthDisplay(monthly.monthKey);
  const generatedOn = new Date().toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const wb = monthly.breakdown;
  // Rows show counts only; the formula at the bottom of the totals area
  // makes the per-day weighting explicit.
  const breakdownRows = [
    { label: "Present", count: wb.present, weight: "1.0" },
    { label: "Half-day", count: wb.halfDay, weight: "0.5" },
    {
      label: "Leave",
      count: wb.leave,
      weight: config.paidLeaves ? "1.0" : "0.0",
    },
    {
      label: "Weekoff",
      count: wb.weekoff,
      weight: config.paidWeekoffs ? "1.0" : "0.0",
    },
    {
      label: "Holiday",
      count: wb.holiday,
      weight: config.paidHolidays ? "1.0" : "0.0",
    },
    { label: "Absent", count: wb.absent, weight: "0.0" },
    { label: "Unmarked", count: wb.unmarked, weight: "0.0 (treated as absent)" },
  ]
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(r.label)}</td>
        <td class="num">${r.count}</td>
        <td class="num">${r.weight}</td>
      </tr>`,
    )
    .join("");

  const policyLines = [
    `Weekoffs: ${config.paidWeekoffs ? "PAID" : "Unpaid"}`,
    `Holidays: ${config.paidHolidays ? "PAID" : "Unpaid"}`,
    `Leaves  : ${config.paidLeaves ? "PAID" : "Unpaid"}`,
    `Weekoff weekdays: ${config.weekoffWeekdays
      .map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d])
      .join(", ")}`,
  ];

  const promoFragment = promoMessage
    ? `<div class="promo">
        <span class="promo-badge">NOTICE</span>
        <span class="promo-text">${escapeHtml(promoMessage)}</span>
      </div>`
    : "";

  return `
<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<style>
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
  .logo { height: 100px; max-width: 160px; object-fit: contain; }
  .logo-fallback .brand {
    font-size: 26px; font-weight: 800; color: #B23A78; letter-spacing: 1px;
  }
  .logo-fallback .tagline { font-size: 10px; color: #2350A0; font-style: italic; }
  .header {
    border-bottom: 3px solid #0d7d4e;
    padding-bottom: 16px;
    margin-bottom: 24px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
  }
  .header-right { text-align: right; }
  .title { font-size: 28px; font-weight: 800; color: #0d7d4e; margin: 0 0 4px; }
  .subtitle { color: #555; font-size: 13px; }
  .org-block { color: #444; font-size: 11px; line-height: 1.4; }
  h2 { font-size: 13px; color: #0d7d4e; margin: 18px 0 6px; letter-spacing: 0.5px; text-transform: uppercase; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .kv { display: flex; }
  .kv .label { width: 110px; color: #666; }
  .kv .val { flex: 1; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #e5e7eb; text-align: left; }
  th { background: #f3f4f6; color: #374151; font-weight: 700; letter-spacing: 0.3px; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .totals {
    margin-top: 12px;
    background: #f0fdf4;
    border-radius: 8px;
    padding: 12px 14px;
    border: 1px solid #bbf7d0;
  }
  .totals .row { display: flex; justify-content: space-between; padding: 3px 0; }
  .totals .row.grand { border-top: 1px solid #16a34a; padding-top: 8px; margin-top: 6px; font-weight: 800; font-size: 14px; color: #065f46; }
  .totals .row.balance { color: #b91c1c; font-weight: 800; }
  .policy {
    margin-top: 8px;
    background: #fffbeb;
    border: 1px solid #fde68a;
    padding: 10px 12px;
    border-radius: 6px;
    font-size: 11px;
    color: #92400e;
  }
  .policy ul { margin: 4px 0 0; padding-left: 18px; }
  .promo {
    margin-top: 18px;
    padding: 10px 12px;
    background: #fff7ed;
    border-left: 4px solid #fb923c;
    border-radius: 4px;
    font-size: 11px;
    color: #7c2d12;
  }
  .promo-badge {
    display: inline-block;
    background: #fb923c;
    color: white;
    font-size: 9px;
    font-weight: 800;
    padding: 2px 6px;
    border-radius: 3px;
    margin-right: 6px;
    letter-spacing: 0.5px;
  }
  .footer {
    margin-top: 28px;
    padding-top: 12px;
    border-top: 1px solid #e5e7eb;
    color: #6b7280;
    font-size: 10px;
    display: flex;
    justify-content: space-between;
  }
  ${watermarkCss(images)}
</style>
</head>
<body>
  <div class="watermark"></div>
  <div class="content">
    <div class="header">
      <div>
        ${lushLogoFragment(images)}
        <div class="org-block">
          ${escapeHtml(orgName)}<br/>
          ${escapeHtml(orgAddress)}
        </div>
      </div>
      <div class="header-right">
        <div class="title">PAYSLIP</div>
        <div class="subtitle">${escapeHtml(monthLabel)}</div>
        <div class="subtitle" style="font-size:11px;color:#888;">Generated ${escapeHtml(generatedOn)}</div>
      </div>
    </div>

    <h2>Employee</h2>
    <div class="grid-2">
      <div class="kv"><span class="label">Name</span><span class="val">${escapeHtml(employee.name)}</span></div>
      <div class="kv"><span class="label">Role</span><span class="val">${escapeHtml(roleLabel(employee.role))}</span></div>
      <div class="kv"><span class="label">Employee ID</span><span class="val">${escapeHtml(employee.employeeId)}</span></div>
      <div class="kv"><span class="label">Joined</span><span class="val">${new Date(employee.joinedAt).toLocaleDateString("en-IN")}</span></div>
      ${employee.plantId ? `<div class="kv"><span class="label">Plant</span><span class="val">${escapeHtml(employee.plantId)}</span></div>` : ""}
      <div class="kv"><span class="label">Base salary</span><span class="val">${formatINR(employee.baseSalary)}</span></div>
    </div>

    <h2>Attendance breakdown</h2>
    <table>
      <thead>
        <tr>
          <th>Status</th>
          <th class="num">Days</th>
          <th class="num">Pay weight</th>
        </tr>
      </thead>
      <tbody>${breakdownRows}</tbody>
    </table>

    <div class="totals">
      <div class="row"><span>Paid days</span><span>${monthly.paidDays} of ${monthly.daysInMonth}</span></div>
      <div class="row"><span>Per-day pay</span><span>${formatINR(employee.baseSalary / monthly.daysInMonth)}</span></div>
      <div class="row grand"><span>Earned this month</span><span>${formatINR(monthly.earnedSalary)}</span></div>
      <div class="row"><span>Already paid</span><span>${formatINR(paidThisMonth)}</span></div>
      <div class="row balance"><span>Balance due</span><span>${formatINR(balance)}</span></div>
    </div>

    <div class="policy">
      <strong>Salary policy applied:</strong>
      <ul>
        ${policyLines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}
      </ul>
    </div>

    ${promoFragment}

    <div class="footer">
      <div>This is a system-generated payslip. Subject to monthly attendance verification.</div>
      <div>${escapeHtml(orgName)}</div>
    </div>
  </div>
</body></html>`;
}

export interface SharePayslipArgs {
  employee: EmployeeDoc;
  monthly: MonthlySalaryComputation;
  paidThisMonth: number;
  config: SalaryConfig;
}

export async function sharePayslipPdf(args: SharePayslipArgs): Promise<void> {
  try {
    const orgProfile = getOrgProfile();
    const promo = orgProfile.promoMessage?.trim() || null;
    const images = await getInvoicePdfImages();
    const html = buildPayslipHtml({
      ...args,
      images,
      orgName: orgProfile.legalName || "Nayra Solutions",
      orgAddress: orgProfile.address || "",
      promoMessage: promo,
    });
    const { uri } = await Print.printToFileAsync({ html, base64: false });
    if (!(await Sharing.isAvailableAsync())) {
      Alert.alert(
        "Sharing not available",
        "PDF saved to: " + uri,
      );
      return;
    }
    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      dialogTitle: `Payslip · ${args.employee.name} · ${args.monthly.monthKey}`,
      UTI: "com.adobe.pdf",
    });
  } catch (e) {
    Alert.alert("Payslip share failed", e instanceof Error ? e.message : String(e));
  }
}
