import { z } from "zod";

/**
 * Service catalogue for the Corporate Invoice & Quotation module
 * (Nyara Solutions umbrella). Six categories — each acts as a "brand"
 * for header / colour / numbering purposes, but they all sit under
 * Nyara Solutions as the legal entity on the signature block.
 *
 *   laundry          — Lush-Linen B2B / bulk laundry contracts
 *   pest-control     — annual pest treatment plans
 *   housekeeping     — manpower-on-site housekeeping
 *   gardening        — Nature Craft garden maintenance
 *   manpower         — security / office boy / supervisor staffing
 *   miscellaneous    — anything not in the above five (custom services)
 */
export const ServiceCategorySchema = z.enum([
  "laundry",
  "pest-control",
  "housekeeping",
  "gardening",
  "manpower",
  "miscellaneous",
]);
export type ServiceCategory = z.infer<typeof ServiceCategorySchema>;

export const ALL_SERVICE_CATEGORIES: ReadonlyArray<ServiceCategory> = [
  "laundry",
  "pest-control",
  "housekeeping",
  "gardening",
  "manpower",
  "miscellaneous",
];

/** Short label for chips / lists — readable than the full displayName. */
export const SERVICE_SHORT_LABEL: Record<ServiceCategory, string> = {
  laundry: "Laundry",
  "pest-control": "Pest Control",
  housekeeping: "Housekeeping",
  gardening: "Gardening",
  manpower: "Manpower",
  miscellaneous: "Misc",
};

export interface ServicePreset {
  category: ServiceCategory;
  displayName: string;
  tagline: string;
  /** Invoice-number prefix, e.g. "LL", "PC". */
  numberPrefix: string;
  /** Brand accent colour (hex) used in the PDF header strip + totals. */
  color: string;
  /** Default GST rate that admins usually quote for this service. */
  defaultGstRate: 0 | 5 | 12 | 18 | 28;
  /** Default HSN/SAC code printed on the bill rows. */
  defaultHsn: string;
  /**
   * Default terms — quotations are forward-looking (pricing validity,
   * scope, what's NOT included, advance terms). Invoices are after the
   * fact (payment due, late fee, delivery scope confirmation, jurisdiction).
   * Admin can edit either textbox per doc on the create form.
   */
  defaultQuotationTerms: string;
  defaultInvoiceTerms: string;
  /** Headline pricing rows admin can quickly pick at create time. */
  sampleItems: ReadonlyArray<{
    description: string;
    rate: number;
    qty?: number;
    discount?: number;
  }>;
}

const LEGAL_ENTITY = "Nyara Solutions";
const ADDRESS = "Plot 12, Industrial Area Phase II, New Delhi 110020, India";

export const SERVICE_PRESETS: Record<ServiceCategory, ServicePreset> = {
  laundry: {
    category: "laundry",
    displayName: "Lush-Linen Laundry Services",
    tagline: "Free pickup, on-time delivery — bulk & regular",
    numberPrefix: "LL",
    color: "#b23a78",
    defaultGstRate: 18,
    defaultHsn: "999719",
    defaultQuotationTerms: [
      "* Quoted rates are valid for 30 days from the date of this quotation.",
      "* Free pickup and delivery within agreed service area.",
      "* Bulk and regular contracts are available; volumes affect per-kg/per-piece rate.",
      "* Lost or damaged items will be compensated as per company policy.",
      "* GST as applicable will be charged extra on each invoice.",
      "* 50% advance / on quotation acceptance; balance as per agreed billing cycle.",
    ].join("\n"),
    defaultInvoiceTerms: [
      "* Payment due NET 15 from invoice date for corporate clients (unless agreed otherwise).",
      "* Late payments attract interest at 2% per month on the outstanding amount.",
      "* Free pickup & delivery within the agreed service area is included in this invoice.",
      "* Goods once delivered will be checked at handover; later claims subject to verification.",
      "* GST has been charged as applicable per service line.",
      "* All disputes subject to local jurisdiction.",
    ].join("\n"),
    sampleItems: [
      { description: "Monthly Laundry Package — Office", rate: 5000, qty: 1 },
      { description: "Bulk Laundry — per kg (above 10 kg)", rate: 60, qty: 10 },
      { description: "Per-piece — Shirt (Washing & Ironing)", rate: 20, qty: 1 },
      { description: "Per-piece — Trouser (Dry Cleaning)", rate: 60, qty: 1 },
      { description: "Pickup & Delivery Charges (one-time)", rate: 250, qty: 1 },
    ],
  },
  "pest-control": {
    category: "pest-control",
    displayName: "Nyara Pest Control",
    tagline: "Surakshit Ghar, Swasth Parivar",
    numberPrefix: "PC",
    color: "#1d4ed8",
    defaultGstRate: 18,
    defaultHsn: "998533",
    defaultQuotationTerms: [
      "* Quoted rates are valid for 30 days from the date of this quotation.",
      "* Treatment covers cockroach, rats, ants, mosquitoes and termites.",
      "* Monthly visit plan; customer to inform 24 hours in advance for scheduled visit.",
      "* Chemicals safe for children and pets when used per instructions.",
      "* Chemical / equipment charges (if separately quoted) will be billed at actuals.",
      "* GST as applicable will be charged extra on the invoice.",
      "* Payment terms: 50% advance, 50% on first treatment.",
    ].join("\n"),
    defaultInvoiceTerms: [
      "* Payment due as per agreed terms; default NET 15 from invoice date.",
      "* Monthly visit by trained technician for one calendar year from start of treatment.",
      "* Re-treatment within 7 days if pest activity resumes — free of cost.",
      "* Customer to vacate kitchen for 2 hours after treatment as advised.",
      "* GST has been charged as applicable.",
      "* Late payments attract 2% interest per month on outstanding amount.",
      "* All disputes subject to local jurisdiction.",
    ].join("\n"),
    sampleItems: [
      { description: "1 BHK — Up to 1000 sq.ft. (Annual Plan)", rate: 6000, qty: 1 },
      { description: "2 BHK — 1000 to 2000 sq.ft. (Annual Plan)", rate: 7000, qty: 1 },
      { description: "3 BHK — Above 2000 sq.ft. (Annual Plan)", rate: 8000, qty: 1 },
      { description: "Commercial / Office — per visit", rate: 2500, qty: 1 },
      { description: "Quarterly Plan (4 visits / year)", rate: 5500, qty: 1 },
    ],
  },
  housekeeping: {
    category: "housekeeping",
    displayName: "Nyara Housekeeping",
    tagline: "Trained staff, hygienic premises, daily upkeep",
    numberPrefix: "HK",
    color: "#0ea5e9",
    defaultGstRate: 18,
    defaultHsn: "998533",
    defaultQuotationTerms: [
      "* Quoted rates are valid for 30 days from the date of this quotation.",
      "* Manpower deployment as per agreed roster and duty hours.",
      "* Cleaning materials & equipment: included / excluded as specified per line.",
      "* Replacement staff in case of leave / absence — within 24 hours.",
      "* Statutory ESI / PF compliance handled by Nyara Solutions; cost loaded in rate.",
      "* GST as applicable will be charged extra on the invoice.",
      "* Service start subject to contract signing + advance payment.",
    ].join("\n"),
    defaultInvoiceTerms: [
      "* Payment due NET 15 from invoice date (monthly billing cycle).",
      "* Manpower hours and material consumption have been billed as per the deployment roster.",
      "* Late payments attract 2% interest per month on outstanding amount.",
      "* Any extra hours / additional staff during the period have been quoted separately.",
      "* Statutory ESI / PF compliance handled by Nyara Solutions.",
      "* GST has been charged as applicable.",
      "* All disputes subject to local jurisdiction.",
    ].join("\n"),
    sampleItems: [
      { description: "Full-time Housekeeping (8 hrs/day, 26 days/month)", rate: 18000, qty: 1 },
      { description: "Half-time Housekeeping (4 hrs/day, 26 days/month)", rate: 10000, qty: 1 },
      { description: "Deep cleaning service — one-time", rate: 4500, qty: 1 },
      { description: "Cleaning materials (monthly)", rate: 1500, qty: 1 },
      { description: "Supervisor (visit twice a week)", rate: 4000, qty: 1 },
    ],
  },
  gardening: {
    category: "gardening",
    displayName: "Nature Craft — Gardening",
    tagline: "One Stop Solution for Gardening Services",
    numberPrefix: "GD",
    color: "#5b8c3e",
    defaultGstRate: 18,
    defaultHsn: "998881",
    defaultQuotationTerms: [
      "* Quoted rates are valid for 30 days from the date of this quotation.",
      "* Annual garden maintenance charges as agreed in this quotation.",
      "* Our gardener will visit the site on a weekly basis for regular garden maintenance.",
      "* Maintenance services include watering, cleaning, trimming, pruning, and general upkeep of plants.",
      "* This package does not include major landscaping work, new plantation, or replacement of dead plants, unless mutually agreed.",
      "* Damage from natural reasons (weather, pests, water shortage) is not our responsibility.",
      "* GST as applicable will be charged extra on the invoice.",
      "* Service starts on receipt of advance payment / signed contract.",
    ].join("\n"),
    defaultInvoiceTerms: [
      "* The annual garden maintenance charges are as billed in this invoice.",
      "* Our gardener will visit the site on a weekly basis for regular garden maintenance.",
      "* Maintenance services include watering, cleaning, trimming, pruning, and general upkeep of plants.",
      "* After completion of 6 months of service, manure, urea, pesticides, and plants available in our nursery will be provided free of cost.",
      "* Free materials will be provided as per seasonal availability and suitability of the garden.",
      "* This package does not include major landscaping work, new plantation, or replacement of dead plants, unless mutually agreed.",
      "* Any damage caused due to natural reasons, weather conditions, pests, or lack of water supply will not be our responsibility.",
      "* Payment is to be made in advance / as per agreed terms.",
      "* The service period is valid for one year from the invoice date.",
    ].join("\n"),
    sampleItems: [
      { description: "Annual Garden Maintenance (valid till one year)", rate: 24000, qty: 1, discount: 12000 },
      { description: "Lawn Mowing — per visit", rate: 800, qty: 1 },
      { description: "Tree Pruning — per tree", rate: 400, qty: 1 },
      { description: "Hedge / Shrub trimming — per visit", rate: 600, qty: 1 },
      { description: "Seasonal Plantation (small / medium plants)", rate: 1500, qty: 1 },
    ],
  },
  manpower: {
    category: "manpower",
    displayName: "Nyara Manpower Services",
    tagline: "Reliable security, support, and helper staff",
    numberPrefix: "MP",
    color: "#7c3aed",
    defaultGstRate: 18,
    defaultHsn: "998513",
    defaultQuotationTerms: [
      "* Quoted rates are valid for 30 days from the date of this quotation.",
      "* Deployment of staff subject to background verification + medical fitness.",
      "* Standard shift = 8 hours; 12-hour shifts billed at 1.5x.",
      "* Sundays / National holidays billed at 1.5x unless agreed otherwise.",
      "* Replacement provided in case of absence within 24 hours.",
      "* Salary, ESI / PF, and statutory compliance handled by Nyara Solutions.",
      "* Service charge of 10% applicable on payable salary.",
      "* GST as applicable will be charged extra on the invoice.",
    ].join("\n"),
    defaultInvoiceTerms: [
      "* Payment due NET 15 from invoice date (monthly billing cycle).",
      "* Manpower hours and shift differentials have been billed as per attendance.",
      "* Salary, ESI / PF, and statutory compliance handled by Nyara Solutions for the deployed staff.",
      "* Late payments attract 2% interest per month on the outstanding amount.",
      "* Replacement staff has been provided in case of any absence during the billing period.",
      "* GST has been charged as applicable.",
      "* All disputes subject to local jurisdiction.",
    ].join("\n"),
    sampleItems: [
      { description: "Security Guard — 12 hr shift (monthly)", rate: 18000, qty: 1 },
      { description: "Security Guard — 8 hr shift (monthly)", rate: 14000, qty: 1 },
      { description: "Housekeeping Staff (monthly)", rate: 12000, qty: 1 },
      { description: "Office Boy (monthly)", rate: 11000, qty: 1 },
      { description: "Supervisor (monthly)", rate: 22000, qty: 1 },
      { description: "Helper / Loader (per day)", rate: 600, qty: 1 },
    ],
  },
  miscellaneous: {
    category: "miscellaneous",
    displayName: "Nyara Solutions — Other Services",
    tagline: "Custom service, custom pricing",
    numberPrefix: "MS",
    color: "#475569",
    defaultGstRate: 18,
    defaultHsn: "998599",
    defaultQuotationTerms: [
      "* Quoted rates are valid for 30 days from the date of this quotation.",
      "* The quoted rate covers the specific scope agreed in writing.",
      "* Any additional work outside the quoted scope will be billed separately.",
      "* Payment terms: as agreed in the quotation acceptance.",
      "* GST as applicable will be charged extra on the invoice.",
    ].join("\n"),
    defaultInvoiceTerms: [
      "* Payment due as per the terms agreed at the time of quotation acceptance.",
      "* The work / services billed in this invoice correspond to the scope agreed in writing.",
      "* Any additional work outside the agreed scope has been billed separately (if applicable).",
      "* Late payments attract 2% interest per month on outstanding amount.",
      "* GST has been charged as applicable.",
      "* All disputes subject to local jurisdiction.",
    ].join("\n"),
    sampleItems: [
      { description: "Custom service — one-time", rate: 0, qty: 1 },
      { description: "Custom service — monthly recurring", rate: 0, qty: 1 },
    ],
  },
};

/**
 * Common legal block printed on every PDF (signatory + address).
 * Kept here so a single change applies across all six service templates.
 */
export const NYARA_LEGAL = {
  entity: LEGAL_ENTITY,
  address: ADDRESS,
};
