import {
  LUSH_LINEN_LOGO_DATA_URI,
  NAYRA_WATERMARK_DATA_URI,
} from "./invoiceAssetsData";

/**
 * Logo / watermark loader for the invoice PDF.
 *
 * Earlier this read the PNGs at runtime via expo-asset + expo-file-system
 * and produced base64 on demand. That worked in dev but proved unreliable
 * in Android release builds (R8/ProGuard + bundled-drawable resolution
 * sometimes silently failed, falling back to the text-only header).
 *
 * Now we pre-bake both images to `data:` URIs at build time —
 * see `scripts/embed-invoice-assets.mjs` and the generated
 * `invoiceAssetsData.ts`. Trade-off: +~280 KB of JS bundle vs guaranteed
 * rendering on every flavour (debug, release, OTA). Re-run the embed
 * script whenever the source PNGs in `app/assets/` change.
 */

export interface InvoicePdfImages {
  lushLinenLogo: string | null;
  nayraWatermark: string | null;
}

export async function getInvoicePdfImages(): Promise<InvoicePdfImages> {
  return {
    lushLinenLogo: LUSH_LINEN_LOGO_DATA_URI,
    nayraWatermark: NAYRA_WATERMARK_DATA_URI,
  };
}
