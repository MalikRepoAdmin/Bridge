import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button, Label } from "@bridge/ui";
import { AuthLayout } from "@/components/auth/auth-layout";
import { PasswordCriteria, PasswordInput } from "@/components/auth/password-input";
import { ApiError, apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";

const resetSchema = z
  .object({
    password: z
      .string()
      .min(8, "Kata sandi minimal 8 karakter.")
      .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/, "Kata sandi harus mengandung huruf dan angka."),
    confirmPassword: z.string().min(1, "Konfirmasi kata sandi wajib diisi."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Konfirmasi kata sandi tidak sama.",
  });

type ResetFormValues = z.infer<typeof resetSchema>;

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetFormValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const passwordValue = useWatch({ control, name: "password" });

  async function onSubmit(values: ResetFormValues) {
    if (!token && !IS_MOCK_MODE) {
      toast.error("Token reset tidak ditemukan", {
        description: "Minta tautan reset baru dari halaman lupa kata sandi.",
      });
      return;
    }

    try {
      if (!IS_MOCK_MODE) {
        await apiClient.post("/auth/password/reset", {
          token,
          new_password: values.password,
        });
      }
      toast.success("Kata sandi berhasil diperbarui", {
        description: "Silakan masuk menggunakan kata sandi baru Anda.",
      });
      navigate("/login", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error("Gagal memperbarui kata sandi", { description: err.message });
      } else {
        toast.error("Gagal memperbarui kata sandi", {
          description: "Terjadi kendala jaringan. Silakan coba kembali.",
        });
      }
    }
  }

  const hasMissingToken = !token.trim() && !IS_MOCK_MODE;

  return (
    <AuthLayout transitionKey="reset-password">
      <div className="flex flex-col gap-5">
        {hasMissingToken ? (
          <div className="flex flex-col items-center gap-3.5 py-4 text-center">
            <div className="flex size-11 items-center justify-center rounded-xl border border-destructive-border bg-destructive-bg text-destructive-text">
              <AlertCircle className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold text-foreground">
                Tautan Atur Ulang Tidak Valid
              </h2>
              <p className="text-sm leading-relaxed text-text-secondary">
                Tautan atur ulang kata sandi tidak valid atau token tidak ditemukan. Silakan ajukan
                permintaan tautan baru melalui halaman lupa kata sandi.
              </p>
            </div>
            <Button asChild className="mt-1 w-full">
              <Link to="/forgot-password">Minta Tautan Reset Baru</Link>
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl leading-7 font-semibold text-foreground">
                Atur kata sandi baru
              </h2>
              <p className="text-sm text-text-secondary">
                Buat kata sandi yang kuat untuk melindungi akun dan dokumen CV Anda.
              </p>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reset-password">Kata Sandi Baru</Label>
                <PasswordInput
                  id="reset-password"
                  autoComplete="new-password"
                  placeholder="Minimal 8 karakter, huruf dan angka"
                  aria-invalid={Boolean(errors.password)}
                  {...register("password")}
                />
                <PasswordCriteria value={passwordValue ?? ""} />
                {errors.password ? (
                  <p className="text-xs text-destructive-text">{errors.password.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reset-confirm">Konfirmasi Kata Sandi</Label>
                <PasswordInput
                  id="reset-confirm"
                  autoComplete="new-password"
                  placeholder="Ulangi kata sandi baru"
                  aria-invalid={Boolean(errors.confirmPassword)}
                  {...register("confirmPassword")}
                />
                {errors.confirmPassword ? (
                  <p className="text-xs text-destructive-text">{errors.confirmPassword.message}</p>
                ) : null}
              </div>

              <Button type="submit" className="mt-1 w-full" disabled={isSubmitting}>
                {isSubmitting ? "Menyimpan…" : "Simpan Kata Sandi Baru"}
              </Button>
            </form>
          </>
        )}

        <Link
          to="/login"
          className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-text-secondary hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.5} aria-hidden />
          Kembali ke halaman masuk
        </Link>
      </div>
    </AuthLayout>
  );
}
