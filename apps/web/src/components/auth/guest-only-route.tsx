import { Navigate, Outlet } from "react-router-dom";
import { ROLE_DEFAULT_HOME, useAuthStore } from "@/stores/auth-store";

export function GuestOnlyRoute() {
  const role = useAuthStore((s) => s.role);
  const isHydrating = useAuthStore((s) => s.isHydrating);

  if (isHydrating) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-white px-4">
        <div className="flex items-center gap-2.5 text-xs font-medium text-slate-500">
          <span className="size-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
          <span>Memuat…</span>
        </div>
      </div>
    );
  }

  if (role !== "guest") {
    return <Navigate to={ROLE_DEFAULT_HOME[role]} replace />;
  }

  return <Outlet />;
}
