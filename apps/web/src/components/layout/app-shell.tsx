import type { ComponentType } from "react";
import { motion } from "motion/react";
import {
  Briefcase,
  Building2,
  Check,
  ChevronsUpDown,
  ClipboardList,
  FileCheck2,
  FilePlus2,
  LogOut,
  ShieldCheck,
  Terminal,
  UserCog,
  Users,
} from "lucide-react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Separator,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  Button,
  cn,
  useSidebar,
} from "@bridge/ui";
import { NotificationBell } from "@/components/layout/notification-bell";
import { apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";
import { ROLE_DEFAULT_HOME, useAuthStore, type AuthenticatedRole } from "@/stores/auth-store";

type IconType = ComponentType<{ className?: string; strokeWidth?: number }>;

interface NavItem {
  to: string;
  label: string;
  icon: IconType;
  badgeKey?: "claims" | "applications" | "candidates" | "hitl";
}

const ROLE_NAV: Record<AuthenticatedRole, { group: string; items: NavItem[] }> = {
  seeker: {
    group: "Ruang kerja",
    items: [
      { to: "/seeker/jobs", label: "Lowongan", icon: Briefcase },
      { to: "/seeker/cv", label: "CV & Claim Guard", icon: FileCheck2, badgeKey: "claims" },
      { to: "/seeker/applications", label: "Lamaran Saya", icon: ClipboardList, badgeKey: "applications" },
      { to: "/seeker/profile", label: "Profil & Privasi", icon: UserCog },
    ],
  },
  employer: {
    group: "Rekrutmen",
    items: [
      { to: "/hr/candidates", label: "Skor Kandidat", icon: Users, badgeKey: "candidates" },
      { to: "/hr/jobs/new", label: "Buat Lowongan", icon: FilePlus2 },
      { to: "/hr/company", label: "Profil Perusahaan", icon: Building2 },
    ],
  },
  admin: {
    group: "Operasi",
    items: [
      { to: "/admin/console", label: "Konsol Agen & HITL", icon: Terminal, badgeKey: "hitl" },
      { to: "/admin/verifications", label: "Verifikasi Perusahaan", icon: ShieldCheck },
    ],
  },
};

const ROLE_LABELS: Record<AuthenticatedRole, string> = {
  seeker: "Pelamar",
  employer: "HR Perusahaan",
  admin: "Admin",
};

const PROFILE_LINK: Partial<Record<AuthenticatedRole, { to: string; label: string }>> = {
  seeker: { to: "/seeker/profile", label: "Profil & Privasi" },
  employer: { to: "/hr/company", label: "Profil Perusahaan" },
};

function useNavBadges(): Record<NonNullable<NavItem["badgeKey"]>, number> {
  const claims = useMockStore((s) => s.cvClaims.filter((c) => c.status === "UNVERIFIED_CLAIM").length);
  const applications = useMockStore(
    (s) =>
      s.agentAuditLogs.filter((a) => a.state === "PENDING_APPROVAL" && a.entityId.startsWith("app_")).length,
  );
  const candidates = useMockStore((s) => s.hrPipelineSummary.total);
  const hitl = useMockStore((s) => s.agentAuditLogs.filter((a) => a.state === "PENDING_APPROVAL").length);
  return { claims, applications, candidates, hitl };
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("");
}

function WorkspaceSwitcher({ role }: { role: AuthenticatedRole }) {
  const { isMobile } = useSidebar();
  const navigate = useNavigate();
  const switchDemoRole = useAuthStore((s) => s.switchDemoRole);

  const brand = (
    <>
      <img
        src="/bridge-logo-mark.png"
        alt="Bridge"
        className="size-9 shrink-0 rounded-lg object-cover"
      />
      <div className="grid min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
        <span className="truncate text-[15px] font-semibold text-foreground">Bridge</span>
        <span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[role]}</span>
      </div>
    </>
  );

  if (!IS_MOCK_MODE) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton size="lg" asChild tooltip="Bridge">
            <Link to={ROLE_DEFAULT_HOME[role]}>{brand}</Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip="Ganti peran demo">
              {brand}
              <ChevronsUpDown
                className="ml-auto size-4 text-muted-foreground group-data-[collapsible=icon]:hidden"
                strokeWidth={1.75}
              />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-56"
            align="start"
            side={isMobile ? "bottom" : "right"}
          >
            <DropdownMenuLabel>Demo Role Switcher</DropdownMenuLabel>
            <DropdownMenuGroup>
              {(["seeker", "employer", "admin"] as const).map((r) => (
                <DropdownMenuItem
                  key={r}
                  onSelect={() => {
                    switchDemoRole(r);
                    navigate(ROLE_DEFAULT_HOME[r]);
                  }}
                >
                  <span className="flex-1">{ROLE_LABELS[r]}</span>
                  {r === role ? <Check className="text-primary!" strokeWidth={1.75} /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function NavGroup({ role }: { role: AuthenticatedRole }) {
  const location = useLocation();
  const badges = useNavBadges();
  const { setOpenMobile } = useSidebar();
  const { group, items } = ROLE_NAV[role];

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{group}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname.startsWith(item.to);
            const count = item.badgeKey ? badges[item.badgeKey] : 0;
            return (
              <SidebarMenuItem key={item.to}>
                <SidebarMenuButton asChild isActive={isActive} tooltip={item.label}>
                  <NavLink to={item.to} onClick={() => setOpenMobile(false)}>
                    {isActive ? (
                      <motion.span
                        layoutId="sidebar-active-pill"
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="absolute inset-0 rounded-md border border-primary-border bg-primary-soft"
                      />
                    ) : null}
                    <Icon className="relative z-10" strokeWidth={1.75} />
                    <span className="relative z-10 group-data-[collapsible=icon]:hidden">
                      {item.label}
                    </span>
                  </NavLink>
                </SidebarMenuButton>
                {count > 0 ? (
                  <SidebarMenuBadge className="z-10">{count}</SidebarMenuBadge>
                ) : null}
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function AccountMenu() {
  const { isMobile } = useSidebar();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);

  if (!user) return null;
  const profile = PROFILE_LINK[user.role];

  async function handleLogout() {
    if (!IS_MOCK_MODE) {
      try {
        await apiClient.post("/auth/logout", undefined, { silentErrorToast: true });
      } catch {
        // Sesi lokal tetap dibersihkan walau permintaan logout gagal.
      }
    }
    navigate("/login", { replace: true });
    clearSession();
  }

  const card = (
    <>
      <div className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold text-foreground">
        {initials(user.name)}
      </div>
      <div className="grid min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
        <span className="truncate text-sm font-medium text-foreground">{user.name}</span>
        <span className="truncate text-xs text-muted-foreground">{user.email}</span>
      </div>
      <ChevronsUpDown
        className="ml-auto size-4 text-muted-foreground group-data-[collapsible=icon]:hidden"
        strokeWidth={1.75}
      />
    </>
  );

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={user.name}>
              {card}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60" align="end" side={isMobile ? "top" : "right"}>
            <DropdownMenuLabel>
              {user.subtitle}
            </DropdownMenuLabel>
            <DropdownMenuGroup>
              {profile ? (
                <DropdownMenuItem onSelect={() => navigate(profile.to)}>
                  <UserCog strokeWidth={1.75} /> {profile.label}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
            {profile ? <DropdownMenuSeparator /> : null}
            <DropdownMenuGroup>
              <DropdownMenuItem destructive onSelect={() => void handleLogout()}>
                <LogOut strokeWidth={1.75} /> Keluar
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function AppShell() {
  const role = useAuthStore((s) => s.role);
  const location = useLocation();

  const activeRole: AuthenticatedRole = role === "guest" ? "seeker" : role;
  const activeNav = ROLE_NAV[activeRole].items.find((item) => location.pathname.startsWith(item.to));

  return (
    <SidebarProvider>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <WorkspaceSwitcher role={activeRole} />
        </SidebarHeader>
        <SidebarContent>
          <NavGroup role={activeRole} />
        </SidebarContent>
        <SidebarFooter>
          <AccountMenu />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <SidebarInset>
        <header className="sticky top-0 z-30 flex h-15 shrink-0 items-center justify-between gap-4 border-b border-border/80 bg-card/95 px-6 backdrop-blur-xs md:rounded-t-2xl">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <SidebarTrigger className="-ml-2" />
            <Separator orientation="vertical" className="h-5" />
            <h1 className="truncate text-base font-semibold text-foreground">
              {activeNav?.label ?? "Bridge"}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button asChild variant="ghost" size="sm" className={cn("hidden sm:inline-flex")}>
              <Link to="/design-system">Design System</Link>
            </Button>
            <NotificationBell />
          </div>
        </header>

        <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
