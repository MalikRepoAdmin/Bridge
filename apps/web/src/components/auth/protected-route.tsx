import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore, type AuthenticatedRole } from "@/stores/auth-store";

interface ProtectedRouteProps {
  allowedRoles?: AuthenticatedRole[];
  children?: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const role = useAuthStore((s) => s.role);
  const location = useLocation();

  if (role === "guest") {
    return <Navigate to="/401" replace state={{ from: location.pathname }} />;
  }

  if (allowedRoles && !allowedRoles.includes(role)) {
    return <Navigate to="/403" replace state={{ from: location.pathname }} />;
  }

  return children ? <>{children}</> : <Outlet />;
}
