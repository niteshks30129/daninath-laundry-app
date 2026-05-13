import { create } from "zustand";
import type { Role } from "@laundry/shared";

export type AuthStatus =
  | "loading"      // initial; waiting on Firebase Auth + profile snapshot
  | "signed_out"   // no Firebase user
  | "no_profile"   // Firebase user exists but /users/{uid} doc missing
  | "inactive"     // profile exists but isActive == false
  | "ready";       // profile loaded and active

export interface AuthProfile {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  role: Role;
  shopId?: string;
  plantId?: string;
  isActive: boolean;
}

export interface SessionState {
  status: AuthStatus;
  uid: string | null;
  email: string | null;
  profile: AuthProfile | null;
  setAuthUser: (u: { uid: string; email: string | null } | null) => void;
  setProfile: (p: AuthProfile | null) => void;
  setStatus: (s: AuthStatus) => void;
  clear: () => void;
}

export const useSession = create<SessionState>((set) => ({
  status: "loading",
  uid: null,
  email: null,
  profile: null,
  setAuthUser: (u) =>
    set(
      u
        ? { uid: u.uid, email: u.email, status: "loading" }
        : { uid: null, email: null, profile: null, status: "signed_out" }
    ),
  setProfile: (p) => set({ profile: p }),
  setStatus: (s) => set({ status: s }),
  clear: () =>
    set({ uid: null, email: null, profile: null, status: "signed_out" }),
}));
