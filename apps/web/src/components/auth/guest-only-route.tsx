import { Navigate, Outlet } from "react-router-dom";
import { ROLE_DEFAULT_HOME, useAuthStore } from "@/stores/auth-store";

export function GuestOnlyRoute() {
  const role = useAuthStore((s) => s.role);

  if (role !== "guest") {
    return <Navigate to={ROLE_DEFAULT_HOME[role]} replace />;
  }

  return <Outlet />;
}
