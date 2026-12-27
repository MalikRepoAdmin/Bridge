import { useNavigate } from "react-router-dom";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@bridge/ui";
import { IS_MOCK_MODE } from "@/lib/env";
import { ROLE_DEFAULT_HOME, useAuthStore, type AuthenticatedRole } from "@/stores/auth-store";

export function LoginPage() {
  const navigate = useNavigate();
  const switchDemoRole = useAuthStore((s) => s.switchDemoRole);

  function enterAs(role: AuthenticatedRole) {
    switchDemoRole(role);
    navigate(ROLE_DEFAULT_HOME[role], { replace: true });
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex items-center gap-2.5">
            <img src="/bridge-logo-mark.png" alt="Logo Bridge" className="size-8 rounded-md" />
            <span className="text-base font-semibold text-foreground">Bridge</span>
          </div>
          <CardTitle>Masuk ke Bridge</CardTitle>
          <CardDescription>
            Halaman autentikasi penuh (`01_Auth_Register_Consent`) akan dibangun di tahap berikutnya.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {IS_MOCK_MODE ? (
            <>
              <p className="text-xs text-muted-foreground">
                Mode Mock aktif (`VITE_USE_MOCK=true`). Pilih peran demo untuk masuk cepat:
              </p>
              <div className="flex flex-col gap-2">
                <Button variant="ai" onClick={() => enterAs("seeker")}>
                  Masuk sebagai Seeker (Deco Akbar)
                </Button>
                <Button variant="secondary" onClick={() => enterAs("employer")}>
                  Masuk sebagai HR (Google)
                </Button>
                <Button variant="secondary" onClick={() => enterAs("admin")}>
                  Masuk sebagai Admin (Control Tower)
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-text-secondary">
              Autentikasi cookie HttpOnly siap terhubung ke `POST /api/v1/auth/login`.
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
