import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "motion/react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button, Checkbox, Input, Label, cn } from "@bridge/ui";
import { AuthLayout } from "@/components/auth/auth-layout";
import { PasswordCriteria, PasswordInput } from "@/components/auth/password-input";
import { ApiError, apiClient } from "@/lib/api/client";
import { IS_MOCK_MODE } from "@/lib/env";
import { ROLE_DEFAULT_HOME, useAuthStore, type AuthenticatedRole } from "@/stores/auth-store";

const registerSchema = z.object({
  role: z.enum(["seeker", "employer"]),
  fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter."),
  email: z.string().trim().email("Masukkan alamat email yang valid."),
  password: z
    .string()
    .min(8, "Kata sandi minimal 8 karakter.")
    .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/, "Kata sandi harus mengandung huruf dan angka."),
  consent: z.boolean().refine((val) => val === true, {
    message: "Anda wajib menyetujui kebijakan pemrosesan data untuk mendaftar.",
  }),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

interface AuthApiResponse {
  user: {
    id: string;
    email: string;
    role: AuthenticatedRole;
  };
}

const ROLE_OPTIONS: { value: "seeker" | "employer"; label: string }[] = [
  { value: "seeker", label: "Pencari Kerja" },
  { value: "employer", label: "Perusahaan / HR" },
];

export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);

  const initialRole = searchParams.get("role") === "employer" ? "employer" : "seeker";

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      role: initialRole,
      fullName: "",
      email: "",
      password: "",
      consent: false,
    },
  });

  const selectedRole = useWatch({ control, name: "role" });
  const passwordValue = useWatch({ control, name: "password" });

  function handleRoleChange(nextRole: "seeker" | "employer") {
    setValue("role", nextRole, { shouldValidate: true });
    setSearchParams({ role: nextRole }, { replace: true });
  }

  async function onSubmit(values: RegisterFormValues) {
    try {
      if (IS_MOCK_MODE) {
        setSession({
          id: values.role === "seeker" ? "usr_deco_01" : "usr_hr_new_01",
          name: values.fullName,
          email: values.email.toLowerCase(),
          role: values.role,
          subtitle: values.role === "seeker" ? "Pencari Kerja" : "Perusahaan / HR",
        });
        toast.success("Akun Bridge berhasil dibuat", {
          description: `Selamat datang, ${values.fullName}.`,
        });
        navigate(ROLE_DEFAULT_HOME[values.role], { replace: true });
        return;
      }

      const res = await apiClient.post<AuthApiResponse>("/auth/register", {
        email: values.email.toLowerCase(),
        password: values.password,
        role: values.role,
        consent: true,
      });

      setSession({
        id: res.user.id,
        name: values.fullName,
        email: res.user.email,
        role: res.user.role,
        subtitle: res.user.role === "seeker" ? "Pencari Kerja" : "Perusahaan / HR",
      });
      toast.success("Akun Bridge berhasil dibuat");
      navigate(ROLE_DEFAULT_HOME[res.user.role], { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "CONFLICT") {
          setError("email", { message: err.message || "Email ini sudah terdaftar." });
        } else {
          toast.error("Gagal membuat akun", { description: err.message });
        }
      } else {
        toast.error("Gagal membuat akun", {
          description: "Terjadi kendala jaringan. Silakan coba kembali.",
        });
      }
    }
  }

  return (
    <AuthLayout activeTab="register" transitionKey="register">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl leading-7 font-semibold text-foreground">Buat akun baru</h2>
          <p className="text-sm text-text-secondary">
            Mulai hanya dengan data dasar yang diperlukan.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
          {/* Segmented Role Toggle */}
          <div
            role="radiogroup"
            aria-label="Pilih peran akun"
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          >
            {ROLE_OPTIONS.map((option) => {
              const isSelected = selectedRole === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleRoleChange(option.value)}
                  className={cn(
                    "relative h-9 rounded-md text-sm font-medium transition-colors",
                    isSelected
                      ? "text-foreground"
                      : "text-text-secondary hover:text-foreground",
                  )}
                >
                  {isSelected ? (
                    <motion.span
                      layoutId="register-role-pill"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 rounded-md bg-card shadow-card"
                    />
                  ) : null}
                  <span className="relative z-10">{option.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="register-name">
              {selectedRole === "employer" ? "Nama Lengkap PIC / HR" : "Nama Lengkap"}
            </Label>
            <Input
              id="register-name"
              autoComplete="name"
              placeholder={selectedRole === "employer" ? "Rina Wijaya" : "Deco Akbar"}
              aria-invalid={Boolean(errors.fullName)}
              {...register("fullName")}
            />
            {errors.fullName ? (
              <p className="text-xs text-destructive-text">{errors.fullName.message}</p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="register-email">Email</Label>
            <Input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder={
                selectedRole === "employer" ? "rina.wijaya@perusahaan.co.id" : "deco.akbar@ui.ac.id"
              }
              aria-invalid={Boolean(errors.email)}
              {...register("email")}
            />
            {errors.email ? (
              <p className="text-xs text-destructive-text">{errors.email.message}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Digunakan untuk login dan notifikasi lamaran.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="register-password">Kata Sandi</Label>
            <PasswordInput
              id="register-password"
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

          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex items-start gap-2.5">
              <Controller
                control={control}
                name="consent"
                render={({ field }) => (
                  <Checkbox
                    id="register-consent"
                    className="mt-0.5"
                    checked={field.value}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                    aria-invalid={Boolean(errors.consent)}
                  />
                )}
              />
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor="register-consent"
                  className="cursor-pointer text-xs leading-5 font-medium text-foreground"
                >
                  {selectedRole === "employer"
                    ? "Saya menyetujui pemrosesan data akun dan informasi perusahaan oleh Bridge sesuai Kebijakan Privasi & UU PDP."
                    : "Saya menyetujui pemrosesan data pribadi dan CV oleh Bridge sesuai Kebijakan Privasi & UU PDP."}
                </Label>
                <p className="text-xs leading-4 text-muted-foreground">
                  {selectedRole === "employer"
                    ? "Setelah mendaftar, lengkapi profil organisasi dan ajukan verifikasi perusahaan sebelum mempublikasikan lowongan."
                    : "Profil Anda secara bawaan tidak tampil di pencarian HR hingga Anda mengaktifkannya sendiri."}
                </p>
              </div>
            </div>
            {errors.consent ? (
              <p className="text-xs text-destructive-text">{errors.consent.message}</p>
            ) : null}
          </div>

          <Button type="submit" className="mt-1 w-full" disabled={isSubmitting}>
            {isSubmitting ? "Membuat akun…" : "Buat Akun Bridge"}
          </Button>
        </form>

        <p className="text-center text-xs text-text-secondary">
          Sudah punya akun?{" "}
          <Link to="/login" className="font-medium text-primary hover:underline">
            Masuk di sini
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
