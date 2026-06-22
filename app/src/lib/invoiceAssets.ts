import {
  BRAND_LOGO_DATA_URIS,
  LUSH_LINEN_LOGO_DATA_URI,
  NAYRA_WATERMARK_DATA_URI,
} from "./invoiceAssetsData";
import type { ServiceCategory } from "@laundry/shared";

/**
 * Logo / watermark loader for the invoice + corporate PDF.
 *
 * Pre-baked at build time via `scripts/embed-invoice-assets.mjs` so the
 * release bundle ships base64 data URIs ready to drop into the HTML
 * template — no runtime asset I/O, no R8 surprises.
 *
 * Watermark is the same on every PDF (the Nayra Solutions blue swirl).
 * Brand logo is per `ServiceCategory`; falls back to the watermark icon
 * if a dedicated brand PNG isn't present yet.
 */

export interface InvoicePdfImages {
  /** Laundry-flow legacy field — Lush-Linen brand. */
  lushLinenLogo: string | null;
  /** Page watermark — same image for every PDF. */
  nayraWatermark: string | null;
}

export async function getInvoicePdfImages(): Promise<InvoicePdfImages> {
  return {
    lushLinenLogo: LUSH_LINEN_LOGO_DATA_URI,
    nayraWatermark: NAYRA_WATERMARK_DATA_URI,
  };
}

/**
 * Brand logo for the corporate quotation/invoice PDF. Falls back to the
 * Nayra watermark icon when a dedicated brand PNG isn't in the assets
 * folder yet — so the PDF still has an image header instead of bare
 * text.
 */
export function getBrandLogoForCategory(
  category: ServiceCategory,
): string | null {
  return BRAND_LOGO_DATA_URIS[category] ?? NAYRA_WATERMARK_DATA_URI;
}
