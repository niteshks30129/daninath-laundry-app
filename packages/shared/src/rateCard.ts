/**
 * Rate card — Daninath Laundry default catalog of items and prices.
 *
 * Mirrors the printed Rate Card customers see at the shop counter. It is
 * the authoritative price list: createInvoice looks rates up here, and the
 * shop UI does not let owners enter custom rates. Shop-level overrides do
 * not exist — "whatever the admin fixes once, all shops follow".
 *
 * Prices are in rupees. `null` means the service is not offered for that
 * item (e.g. dry cleaning is not offered on towels).
 *
 * The catalog itself is intentionally NOT stored in Firestore — it ships
 * with the app. Per-shop commission rules (which are stored on the shop
 * doc) remain independent of this catalog.
 */
import { z } from "zod";

export const LaundryServiceSchema = z.enum([
  "ironingOnly",
  "washingIroning",
  "dryCleaning",
]);

export type LaundryService = z.infer<typeof LaundryServiceSchema>;

export const RateCardCategorySchema = z.enum([
  "Male",
  "Female",
  "Male/Female",
  "House Hold Items",
]);
export type RateCardCategory = z.infer<typeof RateCardCategorySchema>;

export const RateCardUnitSchema = z.enum(["Per Pcs.", "Per Set.", "Per pair"]);
export type RateCardUnit = z.infer<typeof RateCardUnitSchema>;

/**
 * One catalog row. `itemType` is the stable key used as InvoiceItem.itemType.
 * Per-service prices are in INR; `null` means the service is not offered for
 * this item (e.g. dry cleaning on towels).
 */
export const RateCardItemSchema = z.object({
  itemType: z.string().trim().min(1).max(60),
  category: RateCardCategorySchema,
  name: z.string().trim().min(1).max(120),
  unit: RateCardUnitSchema,
  ironingOnly: z.number().nonnegative().nullable(),
  washingIroning: z.number().nonnegative().nullable(),
  dryCleaning: z.number().nonnegative().nullable(),
});
export type RateCardItem = z.infer<typeof RateCardItemSchema>;

/**
 * The full rate card stored as a single Firestore doc at /system/rateCard.
 * One doc holds the entire catalog so admin edits are atomic and the
 * app can subscribe once. Falls back to the bundled `RATE_CARD` below if
 * the doc hasn't been seeded yet.
 */
export const RateCardDocSchema = z.object({
  items: z.array(RateCardItemSchema).min(1),
  updatedAt: z.number().int().nonnegative(),
  updatedBy: z.string().min(1).optional(),
});
export type RateCardDoc = z.infer<typeof RateCardDocSchema>;

export const RATE_CARD: ReadonlyArray<RateCardItem> = [
  // ---- Male ----
  { itemType: "male-shirt", category: "Male", name: "Shirt/Paint/Daily wear", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 20, dryCleaning: 40 },
  { itemType: "male-jeans", category: "Male", name: "Jeans", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 30, dryCleaning: 60 },
  { itemType: "male-kurta-payjama-set", category: "Male", name: "Kurta Payjama", unit: "Per Set.", ironingOnly: 25, washingIroning: 60, dryCleaning: 120 },
  { itemType: "male-kurta", category: "Male", name: "Kurta", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 40, dryCleaning: 80 },
  { itemType: "male-payjama", category: "Male", name: "Payjama", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 30, dryCleaning: 60 },
  { itemType: "male-coat-pant-set", category: "Male", name: "Coat Pant", unit: "Per Set.", ironingOnly: 80, washingIroning: 250, dryCleaning: 400 },
  { itemType: "male-coat", category: "Male", name: "Coat", unit: "Per Pcs.", ironingOnly: 50, washingIroning: 150, dryCleaning: 250 },
  { itemType: "male-jacket", category: "Male", name: "Jacket", unit: "Per Pcs.", ironingOnly: 30, washingIroning: 60, dryCleaning: 120 },
  { itemType: "male-sherwani-set", category: "Male", name: "Sherwani (Kurta, payjama & Dupatta)", unit: "Per Set.", ironingOnly: 100, washingIroning: 200, dryCleaning: 400 },
  { itemType: "male-sweater", category: "Male", name: "Sweater", unit: "Per Pcs.", ironingOnly: 30, washingIroning: 60, dryCleaning: 120 },
  { itemType: "male-trak-suit", category: "Male", name: "Trak suit", unit: "Per Set.", ironingOnly: 30, washingIroning: 80, dryCleaning: 160 },
  { itemType: "male-dhoti-lungi", category: "Male", name: "Dhoti/Lungi", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 60, dryCleaning: 120 },

  // ---- Female ----
  { itemType: "female-saari", category: "Female", name: "Saari", unit: "Per Pcs.", ironingOnly: 40, washingIroning: 100, dryCleaning: 200 },
  { itemType: "female-blouse", category: "Female", name: "Blouse", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 40, dryCleaning: 80 },
  { itemType: "female-peticoat", category: "Female", name: "Peti-coat", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 40, dryCleaning: 80 },
  { itemType: "female-salwar-sui-normal", category: "Female", name: "Salwar Sui with Dupatta (Normal)", unit: "Per Set.", ironingOnly: 30, washingIroning: 70, dryCleaning: 140 },
  { itemType: "female-salwar-sui-premium", category: "Female", name: "Salwar Sui with Dupatta (Premium)", unit: "Per Pcs.", ironingOnly: 50, washingIroning: 150, dryCleaning: 300 },
  { itemType: "female-salwar", category: "Female", name: "Salwar", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-kurta", category: "Female", name: "Kurta", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-dupatta", category: "Female", name: "Dupatta", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-top", category: "Female", name: "Top", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-skirt", category: "Female", name: "Skirt", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 50, dryCleaning: 100 },
  { itemType: "female-nighty-1pc", category: "Female", name: "Nighty 1 pcs.", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-nighty-2pc", category: "Female", name: "Nighty 2 pcs.", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 50, dryCleaning: 100 },
  { itemType: "female-nighty-3pc", category: "Female", name: "Nighty (3pcs.)", unit: "Per Pcs.", ironingOnly: 30, washingIroning: 70, dryCleaning: 140 },
  { itemType: "female-jeans", category: "Female", name: "Jeans", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-tshirt", category: "Female", name: "T-shirt", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 20, dryCleaning: 40 },
  { itemType: "female-gagra-3pc", category: "Female", name: "Gagra 3 pcs.", unit: "Per Set.", ironingOnly: 80, washingIroning: 200, dryCleaning: 400 },
  { itemType: "female-leggis", category: "Female", name: "Leggis", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 20, dryCleaning: 40 },
  { itemType: "female-plazzo", category: "Female", name: "Plazzo", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 20, dryCleaning: 40 },
  { itemType: "female-undergarments", category: "Female", name: "Under garments", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: 60 },
  { itemType: "female-kids-daily-wear", category: "Female", name: "Kids Daily wear", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 20, dryCleaning: 40 },
  { itemType: "female-fancy-dress", category: "Female", name: "Fancy Dress", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 50, dryCleaning: 100 },

  // ---- Male/Female (unisex) ----
  { itemType: "unisex-socks", category: "Male/Female", name: "Socks", unit: "Per pair", ironingOnly: null, washingIroning: 15, dryCleaning: null },
  { itemType: "unisex-sports-shoes", category: "Male/Female", name: "Sports Shoes", unit: "Per pair", ironingOnly: null, washingIroning: 100, dryCleaning: null },
  { itemType: "unisex-pt-shoes", category: "Male/Female", name: "PT Shoes", unit: "Per pair", ironingOnly: null, washingIroning: 80, dryCleaning: null },
  { itemType: "unisex-cap", category: "Male/Female", name: "Cap", unit: "Per Pcs.", ironingOnly: null, washingIroning: 20, dryCleaning: null },

  // ---- House Hold Items ----
  { itemType: "household-bath-towel", category: "House Hold Items", name: "Bath Towel", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 30, dryCleaning: null },
  { itemType: "household-hand-towel", category: "House Hold Items", name: "Hand Towel", unit: "Per Pcs.", ironingOnly: 8, washingIroning: 20, dryCleaning: null },
  { itemType: "household-face-towel", category: "House Hold Items", name: "Face Towel", unit: "Per Pcs.", ironingOnly: 5, washingIroning: 10, dryCleaning: null },
  { itemType: "household-blanket-single", category: "House Hold Items", name: "Blanket (Single Bed)", unit: "Per Pcs.", ironingOnly: null, washingIroning: 100, dryCleaning: null },
  { itemType: "household-blanket-double", category: "House Hold Items", name: "Blanket (Double Bed)", unit: "Per Pcs.", ironingOnly: null, washingIroning: 150, dryCleaning: null },
  { itemType: "household-bedsheet-single", category: "House Hold Items", name: "Bedsheet (Single Bed)", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: null },
  { itemType: "household-bedsheet-double", category: "House Hold Items", name: "Bedsheet (Double Bed)", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 40, dryCleaning: null },
  { itemType: "household-pillow-cover", category: "House Hold Items", name: "Pillow Cover (2 pcs.)", unit: "Per Pcs.", ironingOnly: 5, washingIroning: 15, dryCleaning: null },
  { itemType: "household-pillow", category: "House Hold Items", name: "Pillow", unit: "Per Pcs.", ironingOnly: null, washingIroning: 50, dryCleaning: null },
  { itemType: "household-blanket-cover", category: "House Hold Items", name: "Blanket cover", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 40, dryCleaning: null },
  { itemType: "household-curtain-3x5-normal", category: "House Hold Items", name: "Curtain (3/5) Normal", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 20, dryCleaning: null },
  { itemType: "household-curtain-3x5-premium", category: "House Hold Items", name: "Curtain (3/5) Premium", unit: "Per Pcs.", ironingOnly: 10, washingIroning: 30, dryCleaning: null },
  { itemType: "household-curtain-3x7-normal", category: "House Hold Items", name: "Curtain (3/7) Normal", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 30, dryCleaning: null },
  { itemType: "household-curtain-3x7-premium", category: "House Hold Items", name: "Curtain (3/7) Premium", unit: "Per Pcs.", ironingOnly: 15, washingIroning: 40, dryCleaning: null },
  { itemType: "household-curtain-3x9-normal", category: "House Hold Items", name: "Curtain (3/9) Normal", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 40, dryCleaning: null },
  { itemType: "household-curtain-3x9-premium", category: "House Hold Items", name: "Curtain (3/9) Premium", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 50, dryCleaning: null },
  { itemType: "household-sofa-cover", category: "House Hold Items", name: "Sofa Cover", unit: "Per Pcs.", ironingOnly: 20, washingIroning: 50, dryCleaning: null },
  { itemType: "household-metress-cover", category: "House Hold Items", name: "Metress cover", unit: "Per Pcs.", ironingOnly: 40, washingIroning: 100, dryCleaning: null },
  { itemType: "household-door-mat", category: "House Hold Items", name: "Door mat", unit: "Per Pcs.", ironingOnly: null, washingIroning: 20, dryCleaning: null },
  { itemType: "household-door-mat-big", category: "House Hold Items", name: "Door Mat big size", unit: "Per Pcs.", ironingOnly: null, washingIroning: 50, dryCleaning: null },
  { itemType: "household-air-bag", category: "House Hold Items", name: "Air bag", unit: "Per Pcs.", ironingOnly: null, washingIroning: 100, dryCleaning: null },
  { itemType: "household-trolley-bag", category: "House Hold Items", name: "Trolley bag", unit: "Per Pcs.", ironingOnly: null, washingIroning: 250, dryCleaning: null },
];

export const RATE_CARD_CATEGORIES: ReadonlyArray<RateCardCategory> = [
  "Male",
  "Female",
  "Male/Female",
  "House Hold Items",
];

export const LAUNDRY_SERVICE_LABELS: Record<LaundryService, string> = {
  ironingOnly: "Ironing Only",
  washingIroning: "Washing & Ironing",
  dryCleaning: "Dry Cleaning",
};

/**
 * Look up a catalog item by its stable itemType key. Defaults to the
 * bundled `RATE_CARD` but accepts a custom list so the live Firestore
 * catalog can be used at call sites that have it loaded.
 */
export function findRateCardItem(
  itemType: string,
  catalog: ReadonlyArray<RateCardItem> = RATE_CARD
): RateCardItem | undefined {
  return catalog.find((r) => r.itemType === itemType);
}

/** Price for an item + service, or null if the service is not offered. */
export function getRate(item: RateCardItem, service: LaundryService): number | null {
  return item[service];
}

/**
 * Authoritative resolution of an (itemType, service) pair to its catalog
 * price and the human-readable display name. Throws when the item isn't
 * in the catalog or the service isn't offered for that item — both are
 * tamper attempts when they reach the server. Returned `name` includes
 * the service label so customer invoices print "Bath Towel — Washing &
 * Ironing" without further joining.
 */
export function resolveRateCardLine(
  itemType: string,
  service: LaundryService,
  catalog: ReadonlyArray<RateCardItem> = RATE_CARD
): { item: RateCardItem; rate: number; name: string } {
  const item = findRateCardItem(itemType, catalog);
  if (!item) {
    throw new Error(`Unknown item type "${itemType}". Not in rate card.`);
  }
  const rate = item[service];
  if (rate == null) {
    throw new Error(
      `"${item.name}" is not offered with ${LAUNDRY_SERVICE_LABELS[service]}.`
    );
  }
  return {
    item,
    rate,
    name: `${item.name} — ${LAUNDRY_SERVICE_LABELS[service]}`,
  };
}
