import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button, Input, Label } from "@bridge/ui";
import { AuthLayout } from "@/components/auth/auth-layout";
import { ApiError, apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";

const forgotSchema = z.object({
  email: z.string().trim().email("Masukkan alamat email yang valid."),
});

type ForgotFormValues = z.infer<typeof forgotSchema>;

export function ForgotPasswordPage() {
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });

  async function onSubmit(values: ForgotFormValues) {
    try {
      if (!IS_MOCK_MODE) {
        await apiClient.post("/auth/password/forgot", {
          email: values.email.toLowerCase(),
        });
      }
      setSubmittedEmail(values.email.toLowerCase());
      toast.success("Tautan reset kata sandi telah dikirim");
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error("Gagal mengirim tautan reset", { description: err.message });
      } else {
        toast.error("Gagal mengirim tautan reset", {
          description: "Terjadi kendala jaringan. Silakan coba kembali.",
        });
      }
    }
  }

  return (
    <AuthLayout transitionKey={submittedEmail ? "forgot-sent" : "forgot-form"}>
      {submittedEmail ? (
        <div className="flex flex-col gap-5">
          <div className="flex size-10 items-center justify-center rounded-lg border border-success-border bg-success-bg text-success-text">
            <CheckCircle2 className="size-5" strokeWidth={1.75} aria-hidden />
          </div>

          <div className="flex flex-col gap-1.5">
            <h2 className="text-xl leading-7 font-semibold text-foreground">Periksa email Anda</h2>
            <p className="text-sm text-text-secondary">
              Jika <span className="font-medium text-foreground">{submittedEmail}</span> terdaftar
              di Bridge, kami telah mengirimkan tautan untuk mengatur ulang kata sandi.
            </p>
          </div>

          {IS_MOCK_MODE ? (
            <div className="flex flex-col gap-2 rounded-lg border border-primary-border bg-primary-soft p-3.5 text-xs text-primary">
              <p className="font-medium">Simulasi Mode Demo</p>
              <p className="text-text-secondary">
                Lanjutkan langsung ke halaman pengaturan ulang kata sandi menggunakan token demo:
              </p>
              <div>
                <Button asChild variant="ai" size="sm">
                  <Link to="/reset-password?token=demo_reset_01">Buka Tautan Reset Demo</Link>
                </Button>
              </div>
            </div>
          ) : null}

          <Button asChild variant="secondary" className="w-full">
            <Link to="/login">
              <ArrowLeft data-icon="inline-start" strokeWidth={1.5} />
              Kembali ke halaman masuk
            </Link>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-xl leading-7 font-semibold text-foreground">
              Lupa kata sandi?
            </h2>
            <p className="text-sm text-text-secondary">
              Masukkan email akun Anda untuk menerima tautan pengaturan ulang kata sandi.
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="forgot-email">Email</Label>
              <Input
                id="forgot-email"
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

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Mengirim tautan…" : "Kirim Tautan Reset"}
            </Button>
          </form>

          <Link
            to="/login"
            className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-text-secondary hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" strokeWidth={1.5} aria-hidden />
            Kembali ke halaman masuk
          </Link>
        </div>
      )}
    </AuthLayout>
  );
}
