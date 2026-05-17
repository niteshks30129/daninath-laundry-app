import { create } from "zustand";
import { RATE_CARD, type RateCardItem } from "@laundry/shared";

/**
 * Live rate-card cache. Subscribed to /system/rateCard by RateCardListener
 * once the user signs in. Until that snapshot lands (or if the doc hasn't
 * been seeded yet) we serve the bundled defaults from @laundry/shared so
 * the app is never broken by a missing doc.
 */
interface RateCardState {
  items: ReadonlyArray<RateCardItem>;
  source: "bundled" | "firestore";
  updatedAt: number | null;
  setItems: (items: RateCardItem[], updatedAt: number) => void;
  resetToBundled: () => void;
}

export const useRateCard = create<RateCardState>((set) => ({
  items: RATE_CARD,
  source: "bundled",
  updatedAt: null,
  setItems: (items, updatedAt) =>
    set({ items, source: "firestore", updatedAt }),
  resetToBundled: () =>
    set({ items: RATE_CARD, source: "bundled", updatedAt: null }),
}));
