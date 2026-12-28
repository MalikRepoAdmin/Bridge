import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button, Input, Label, Separator } from "@bridge/ui";
import { AuthLayout } from "@/components/auth/auth-layout";
import { PasswordInput } from "@/components/auth/password-input";
import { ApiError, apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";
import { ROLE_DEFAULT_HOME, useAuthStore, type AuthenticatedRole } from "@/stores/auth-store";

const loginSchema = z.object({
  email: z.string().trim().email("Masukkan alamat email yang valid."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface AuthApiResponse {
  user: {
    id: string;
    email: string;
    role: AuthenticatedRole;
  };
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);
  const switchDemoRole = useAuthStore((s) => s.switchDemoRole);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  function enterDemo(role: AuthenticatedRole) {
    switchDemoRole(role);
    toast.success("Masuk dengan akun demo");
    navigate(ROLE_DEFAULT_HOME[role], { replace: true });
  }

  async function onSubmit(values: LoginFormValues) {
    try {
      if (IS_MOCK_MODE) {
        const lowerEmail = values.email.toLowerCase();
        const roleParam = searchParams.get("role");
        const resolvedRole: AuthenticatedRole = lowerEmail.includes("admin")
          ? "admin"
          : lowerEmail.includes("hr") || lowerEmail.includes("google") || roleParam === "employer"
            ? "employer"
            : "seeker";

        switchDemoRole(resolvedRole);
        toast.success("Berhasil masuk ke Bridge");
        navigate(ROLE_DEFAULT_HOME[resolvedRole], { replace: true });
        return;
      }

      const res = await apiClient.post<AuthApiResponse>("/auth/login", {
        email: values.email.toLowerCase(),
        password: values.password,
      });

      setSession({
        id: res.user.id,
        name: res.user.email.split("@")[0] ?? "Pengguna",
        email: res.user.email,
        role: res.user.role,
        subtitle:
          res.user.role === "seeker"
            ? "Pencari Kerja"
            : res.user.role === "employer"
              ? "Perusahaan / HR"
              : "Admin",
      });
      toast.success("Berhasil masuk ke Bridge");
      navigate(ROLE_DEFAULT_HOME[res.user.role], { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401 || err.code === "UNAUTHORIZED") {
          setError("password", {
            message: err.message || "Email atau kata sandi tidak sesuai.",
          });
        } else {
          toast.error("Gagal masuk", { description: err.message });
        }
      } else {
        toast.error("Gagal masuk", {
          description: "Terjadi kendala jaringan. Silakan coba kembali.",
        });
      }
    }
  }

  return (
    <AuthLayout activeTab="login" transitionKey="login">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl leading-7 font-semibold text-foreground">Masuk ke akun Anda</h2>
          <p className="text-sm text-text-secondary">
            Lanjutkan pelacakan lamaran, audit lowongan, atau evaluasi kandidat.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="login-email">Email</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="deco.akbar@ui.ac.id"
              aria-invalid={Boolean(errors.email)}
              {...register("email")}
            />
            {errors.email ? (
              <p className="text-xs text-destructive-text">{errors.email.message}</p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="login-password">Kata Sandi</Label>
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-primary hover:underline"
              >
                Lupa kata sandi?
              </Link>
            </div>
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              placeholder="Masukkan kata sandi"
              aria-invalid={Boolean(errors.password)}
              {...register("password")}
            />
            {errors.password ? (
              <p className="text-xs text-destructive-text">{errors.password.message}</p>
            ) : null}
          </div>

          <Button type="submit" className="mt-1 w-full" disabled={isSubmitting}>
            {isSubmitting ? "Memverifikasi…" : "Masuk"}
          </Button>
        </form>

        {IS_MOCK_MODE ? (
          <div className="flex flex-col gap-3 pt-1">
            <div className="flex items-center gap-3">
              <Separator className="flex-1" />
              <span className="text-[11px] font-medium text-muted-foreground">
                Akses Cepat Demo
              </span>
              <Separator className="flex-1" />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => enterDemo("seeker")}>
                Pelamar (Deco)
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => enterDemo("employer")}>
                HR Perusahaan
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => enterDemo("admin")}>
                Admin
              </Button>
            </div>
          </div>
        ) : null}

        <p className="text-center text-xs text-text-secondary">
          Belum punya akun?{" "}
          <Link to="/register" className="font-medium text-primary hover:underline">
            Daftar akun baru
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
