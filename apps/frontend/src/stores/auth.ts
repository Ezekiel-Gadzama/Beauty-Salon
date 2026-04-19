import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Role = "ADMIN" | "STAFF" | "CUSTOMER";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  tenantSlug: string | null;
  tenantName: string | null;
  email: string | null;
  role: Role | null;
  userId: string | null;
  setSession: (data: {
    accessToken: string;
    refreshToken: string;
    tenant: { name: string; slug: string };
    user: { id: string; email: string; role: Role };
  }) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  clear: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      tenantSlug: null,
      tenantName: null,
      email: null,
      role: null,
      userId: null,
      setSession: (data) =>
        set({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          tenantName: data.tenant.name,
          tenantSlug: data.tenant.slug,
          email: data.user.email,
          role: data.user.role,
          userId: data.user.id,
        }),
      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      clear: () =>
        set({
          accessToken: null,
          refreshToken: null,
          tenantSlug: null,
          tenantName: null,
          email: null,
          role: null,
          userId: null,
        }),
    }),
    { name: "salon-auth" }
  )
);
