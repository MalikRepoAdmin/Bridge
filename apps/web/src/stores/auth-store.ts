import { create } from "zustand";
import { apiClient, registerUnauthorizedHandler } from "@/lib/api/client";
import type { components } from "@/lib/api/openapi";
import { IS_MOCK_MODE } from "@/lib/env";

type AuthResponse = components["schemas"]["AuthResponse"];

export type UserRole = "seeker" | "employer" | "admin" | "guest";
export type AuthenticatedRole = Exclude<UserRole, "guest">;

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: AuthenticatedRole;
  subtitle: string;
  consentAt?: string | null;
}

const DEMO_USERS: Record<AuthenticatedRole, AuthUser> = {
  seeker: {
    id: "usr_deco_01",
    name: "Deco Akbar",
    email: "deco.akbar@gmail.com",
    role: "seeker",
    subtitle: "Pencari Kerja",
    consentAt: "2026-12-26T02:00:00Z",
  },
  employer: {
    id: "usr_hr_google_01",
    name: "Rina Wijaya",
    email: "rina.wijaya@google.com",
    role: "employer",
    subtitle: "HR · Google",
    consentAt: "2026-12-20T02:00:00Z",
  },
  admin: {
    id: "usr_admin_01",
    name: "Operator Bridge",
    email: "ops@bridge.id",
    role: "admin",
    subtitle: "Admin & HITL",
    consentAt: "2026-12-01T02:00:00Z",
  },
};

export const ROLE_DEFAULT_HOME: Record<UserRole, string> = {
  seeker: "/seeker/jobs",
  employer: "/hr/candidates",
  admin: "/admin/console",
  guest: "/login",
};

const ROLE_SUBTITLES: Record<AuthenticatedRole, string> = {
  seeker: "Pencari Kerja",
  employer: "HR Perusahaan",
  admin: "Admin & HITL",
};

function deriveNameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "Pengguna";
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

let hydrateInFlight: Promise<void> | null = null;

interface AuthState {
  role: UserRole;
  user: AuthUser | null;
  isHydrating: boolean;
  authInitialized: boolean;
  isLoggingOut: boolean;
  setSession: (user: AuthUser) => void;
  clearSession: (options?: { loggingOut?: boolean }) => void;
  hydrateSession: () => Promise<void>;
  switchDemoRole: (role: AuthenticatedRole) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  role: IS_MOCK_MODE ? "seeker" : "guest",
  user: IS_MOCK_MODE ? DEMO_USERS.seeker : null,
  isHydrating: !IS_MOCK_MODE,
  authInitialized: IS_MOCK_MODE,
  isLoggingOut: false,

  setSession: (user) =>
    set({
      role: user.role,
      user,
      isHydrating: false,
      authInitialized: true,
      isLoggingOut: false,
    }),

  clearSession: (options) =>
    set({
      role: "guest",
      user: null,
      isHydrating: false,
      authInitialized: true,
      isLoggingOut: Boolean(options?.loggingOut),
    }),

  hydrateSession: async () => {
    if (IS_MOCK_MODE) {
      set({ isHydrating: false, authInitialized: true });
      return;
    }
    if (get().authInitialized) return;
    if (hydrateInFlight) return hydrateInFlight;

    set({ isHydrating: true });
    hydrateInFlight = (async () => {
      try {
        const res = await apiClient.get<AuthResponse>("/auth/me", {
          silentErrorToast: true,
          skipUnauthorizedRedirect: true,
        });
        const u = res.user;
        const role = u.role as AuthenticatedRole;
        set({
          role,
          user: {
            id: u.id,
            email: u.email,
            name: deriveNameFromEmail(u.email),
            role,
            subtitle: ROLE_SUBTITLES[role],
            consentAt: u.consent_at ?? null,
          },
          isHydrating: false,
          authInitialized: true,
          isLoggingOut: false,
        });
      } catch {
        set({
          role: "guest",
          user: null,
          isHydrating: false,
          authInitialized: true,
          isLoggingOut: false,
        });
      } finally {
        hydrateInFlight = null;
      }
    })();

    return hydrateInFlight;
  },

  switchDemoRole: (role) =>
    set({
      role,
      user: DEMO_USERS[role],
      isHydrating: false,
      authInitialized: true,
      isLoggingOut: false,
    }),
}));

registerUnauthorizedHandler(() => {
  useAuthStore.getState().clearSession();
});
