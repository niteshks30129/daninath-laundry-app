import { create } from "zustand";
import { type OrgProfile } from "@laundry/shared";
import { ORG_PROFILE as BUNDLED } from "@/config/orgProfile";

/**
 * Live org-profile cache. Subscribed to /orgProfile/main by
 * OrgProfileListener once the user signs in. Until the snapshot lands
 * (or if admin hasn't seeded the doc yet) we serve the hard-coded
 * defaults from `config/orgProfile.ts` so the GST flow keeps working.
 */
interface OrgProfileState {
  profile: OrgProfile;
  source: "bundled" | "firestore";
  updatedAt: number | null;
  setProfile: (profile: OrgProfile, updatedAt: number) => void;
  resetToBundled: () => void;
}

export const useOrgProfile = create<OrgProfileState>((set) => ({
  profile: BUNDLED,
  source: "bundled",
  updatedAt: null,
  setProfile: (profile, updatedAt) =>
    set({ profile, source: "firestore", updatedAt }),
  resetToBundled: () =>
    set({ profile: BUNDLED, source: "bundled", updatedAt: null }),
}));

/** Sync read for non-React callers (createInvoice transaction, shareInvoice). */
export function getOrgProfile(): OrgProfile {
  return useOrgProfile.getState().profile;
}
