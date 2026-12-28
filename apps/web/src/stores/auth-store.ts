import { create } from "zustand";
import { registerUnauthorizedHandler } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";

export type UserRole = "seeker" | "employer" | "admin" | "guest";
export type AuthenticatedRole = Exclude<UserRole, "guest">;

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: AuthenticatedRole;
  subtitle: string;
}

const DEMO_USERS: Record<AuthenticatedRole, AuthUser> = {
  seeker: {
    id: "usr_deco_01",
    name: "Deco Akbar",
    email: "deco.akbar@gmail.com",
    role: "seeker",
    subtitle: "Pencari Kerja",
  },
  employer: {
    id: "usr_hr_google_01",
    name: "Rina Wijaya",
    email: "rina.wijaya@google.com",
    role: "employer",
    subtitle: "HR · Google",
  },
  admin: {
    id: "usr_admin_01",
    name: "Operator Bridge",
    email: "ops@bridge.id",
    role: "admin",
    subtitle: "Admin & HITL",
  },
};

export const ROLE_DEFAULT_HOME: Record<UserRole, string> = {
  seeker: "/seeker/jobs",
  employer: "/hr/candidates",
  admin: "/admin/console",
  guest: "/login",
};

interface AuthState {
  role: UserRole;
  user: AuthUser | null;
  setSession: (user: AuthUser) => void;
  clearSession: () => void;
  switchDemoRole: (role: AuthenticatedRole) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  role: IS_MOCK_MODE ? "seeker" : "guest",
  user: IS_MOCK_MODE ? DEMO_USERS.seeker : null,

  setSession: (user) => set({ role: user.role, user }),

  clearSession: () => set({ role: "guest", user: null }),

  switchDemoRole: (role) => set({ role, user: DEMO_USERS[role] }),
}));

registerUnauthorizedHandler(() => {
  useAuthStore.getState().clearSession();
});
