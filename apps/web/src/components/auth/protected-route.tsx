import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore, type AuthenticatedRole } from "@/stores/auth-store";

interface ProtectedRouteProps {
  allowedRoles?: AuthenticatedRole[];
  children?: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const role = useAuthStore((s) => s.role);
  const isHydrating = useAuthStore((s) => s.isHydrating);
  const isLoggingOut = useAuthStore((s) => s.isLoggingOut);
  const location = useLocation();

  if (isHydrating) {
    return (
      <div className="flex min-h-svh w-full items-center justify-center bg-[#F4F6F9] px-4">
        <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-xs">
          <span className="size-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" />
          <span>Memeriksa sesi…</span>
        </div>
      </div>
    );
  }

  if (role === "guest") {
    if (isLoggingOut) {
      return <Navigate to="/login" replace />;
    }
    return <Navigate to="/401" replace state={{ from: location.pathname }} />;
  }

  if (allowedRoles && !allowedRoles.includes(role)) {
    return <Navigate to="/403" replace state={{ from: location.pathname }} />;
  }

  return children ? <>{children}</> : <Outlet />;
}
