import { OrgProfileSchema, type OrgProfile } from "@laundry/shared";

/**
 * Platform's own GST identity — used as the "Seller / From" party on every
 * GST invoice (Module 4 / BLUEPRINT_v2 §19).
 *
 * TODO(Phase 13.1): Move to a Firestore singleton at /orgProfile/main so
 * admin can edit address, signature image, etc. without a code release.
 * For MVP it's hard-coded — change the values below to match the actual
 * legal entity before shipping any real GST invoice.
 *
 * `stateCode` controls whether tax breakup is CGST+SGST (same-state) or
 * IGST (inter-state). Common codes: 07=DL, 27=MH, 29=KA, 33=TN, 36=TG.
 */
const RAW: OrgProfile = {
  legalName: "Daninath Laundry Pvt Ltd",
  address:
    "Plot 12, Industrial Area Phase II, New Delhi 110020, India",
  gstin: "07AAAAA0000A1Z5",
  stateCode: "07",
  hsnDefault: "999719", // SAC: dry-cleaning / laundering services
};

/** Validated at module load — typo in GSTIN/state code = build-time crash. */
export const ORG_PROFILE: OrgProfile = OrgProfileSchema.parse(RAW);
