import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  Clock,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Separator,
  Textarea,
} from "@bridge/ui";
import { HrCompanyIdentityChip } from "@/components/employer/hr-company-identity-chip";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import {
  fetchCompanyProfile,
  fetchMyJobsApi,
  fetchRecruitmentAnalyticsApi,
  submitCompanyVerificationApi,
  updateCompanyProfileApi,
  uploadCompanyLogoApi,
} from "@/lib/api/employer-api";
import { deleteMyAccount } from "@/lib/api/seeker-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const companySchema = z.object({
  name: z.string().trim().min(2, "Nama perusahaan minimal 2 karakter."),
  industry: z.string().trim().min(2, "Bidang industri wajib diisi."),
  location: z.string().trim().min(2, "Lokasi perusahaan wajib diisi."),
  description: z.string().trim().min(20, "Deskripsi perusahaan minimal 20 karakter."),
});

type CompanyFormValues = z.infer<typeof companySchema>;

const verificationSchema = z.object({
  domain: z
    .string()
    .trim()
    .min(3, "Masukkan domain resmi perusahaan (contoh: google.com).")
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Format domain tidak valid (contoh: perusahaan.co.id)."),
  nib: z
    .string()
    .trim()
    .min(8, "Masukkan nomor NIB atau NPWP perusahaan minimal 8 karakter."),
  note: z.string().trim().optional(),
});

type VerificationFormValues = z.infer<typeof verificationSchema>;

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const ALLOWED_LOGO_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
]);

function GoogleLogoSvg() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function getCompanyInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const EMPTY_LIVE_COMPANY = {
  id: "",
  name: "",
  domain: "",
  industry: "",
  location: "",
  description: "",
  logoDataUrl: null as string | null,
  verificationStatus: "unverified" as const,
  verifiedAtLabel: "",
  activeJobsCount: 0,
  totalApplicantsCount: 0,
};

export function EmployerCompanyProfilePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const clearSession = useAuthStore((s) => s.clearSession);
  const mockCompany = useMockStore((s) => s.companyProfile);
  const updateCompanyProfile = useMockStore((s) => s.updateCompanyProfile);
  const setCompanyVerificationStatus = useMockStore((s) => s.setCompanyVerificationStatus);

  const { data: remoteCompany } = useQuery({
    queryKey: ["employer-company-profile"],
    queryFn: fetchCompanyProfile,
    enabled: !IS_MOCK_MODE,
  });

  const { data: liveJobs } = useQuery({
    queryKey: ["employer-jobs"],
    queryFn: fetchMyJobsApi,
    enabled: !IS_MOCK_MODE,
  });

  const { data: liveAnalytics } = useQuery({
    queryKey: ["employer", "analytics", "recruitment", "all", "all"],
    queryFn: () => fetchRecruitmentAnalyticsApi({ range: "all", status: "all" }),
    enabled: !IS_MOCK_MODE,
  });

  const company = IS_MOCK_MODE
    ? mockCompany
    : (remoteCompany ?? EMPTY_LIVE_COMPANY);

  const activeJobsCount = IS_MOCK_MODE
    ? company.activeJobsCount
    : (liveJobs?.filter((j) => j.status === "open").length ??
        liveAnalytics?.jobsByStatus.open ??
        0);

  const totalApplicantsCount = IS_MOCK_MODE
    ? company.totalApplicantsCount
    : (liveAnalytics?.totalApplicants ?? 0);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CompanyFormValues>({
    resolver: zodResolver(companySchema),
    defaultValues: {
      name: company.name,
      industry: company.industry,
      location: company.location,
      description: company.description,
    },
  });

  useEffect(() => {
    if (!IS_MOCK_MODE && remoteCompany) {
      reset({
        name: remoteCompany.name,
        industry: remoteCompany.industry,
        location: remoteCompany.location,
        description: remoteCompany.description,
      });
    }
  }, [remoteCompany, reset]);

  const verificationForm = useForm<VerificationFormValues>({
    resolver: zodResolver(verificationSchema),
    defaultValues: {
      domain: company.domain,
      nib: "",
      note: "",
    },
  });

  const saveCompanyMutation = useMutation({
    mutationFn: updateCompanyProfileApi,
    onSuccess: () => {
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["employer-company-profile"] });
      }
      toast.success("Profil perusahaan berhasil disimpan", {
        description: "Perubahan organisasi langsung tampil pada halaman lowongan dan evaluasi.",
      });
    },
    onError: () => {
      toast.error("Gagal menyimpan profil perusahaan");
    },
  });

  const submitVerificationMutation = useMutation({
    mutationFn: submitCompanyVerificationApi,
    onSuccess: () => {
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["employer-company-profile"] });
      }
      setVerifyDialogOpen(false);
      verificationForm.reset({ domain: company.domain, nib: "", note: "" });
      toast.success("Pengajuan verifikasi perusahaan dikirim", {
        description: "Status diperbarui menjadi Menunggu Verifikasi di antrean Admin Bridge.",
      });
    },
    onError: () => {
      toast.error("Gagal mengirim pengajuan verifikasi");
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: deleteMyAccount,
    onSuccess: () => {
      setDeleteDialogOpen(false);
      setDeleteConfirmText("");
      toast.success("Akun perusahaan dinonaktifkan (masa pemulihan 30 hari)", {
        description:
          "Akses akun telah dinonaktifkan. Seluruh data akan dihapus atau dianonimkan permanen setelah 30 hari.",
      });
      clearSession();
      navigate("/login", { replace: true });
    },
    onError: () => {
      toast.error("Gagal memproses penghapusan akun perusahaan");
    },
  });

  const isVerified = company.verificationStatus === "verified";
  const isPending = company.verificationStatus === "pending";

  const headerConfig = useMemo(
    () => ({
      title: "Profil Perusahaan",
      customCanvas: true,
      rightSlot: <HrCompanyIdentityChip />,
    }),
    [],
  );

  useAppShellHeader(headerConfig);

  async function handleLogoFileChange(file: File | undefined) {
    if (!file) return;
    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      toast.error("Format logo tidak didukung", {
        description: "Gunakan gambar PNG, JPG, WEBP, atau SVG.",
      });
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error("Ukuran logo terlalu besar", {
        description: "Maksimal ukuran berkas logo adalah 2 MB.",
      });
      return;
    }
    if (!IS_MOCK_MODE) {
      try {
        await uploadCompanyLogoApi(file);
        void queryClient.invalidateQueries({ queryKey: ["employer-company-profile"] });
        toast.success("Logo perusahaan berhasil diunggah");
      } catch {
        toast.error("Gagal mengunggah logo perusahaan");
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateCompanyProfile({ logoDataUrl: reader.result });
        toast.success("Logo perusahaan diperbarui");
      }
    };
    reader.readAsDataURL(file);
  }

  function onSubmitCompany(values: CompanyFormValues) {
    saveCompanyMutation.mutate(values);
  }

  function onSubmitVerification(values: VerificationFormValues) {
    submitVerificationMutation.mutate({
      domain: values.domain.toLowerCase(),
      nib: values.nib,
      note: values.note,
    });
  }

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      {/* Satu Kanvas Abu-Abu Penuh Berisi Kedua Kartu Putih */}
      <div className="min-h-[calc(100vh-96px)] w-full rounded-2xl bg-[#F4F6F9] p-6 xl:p-8">
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,0.85fr)]"
        >
          {/* KOLOM KIRI — Detail Organisasi + Penghapusan Akun */}
          <div className="flex min-w-0 flex-col gap-6">
          {/* KARTU KIRI 1 — Detail Organisasi */}
          <section
            aria-label="Detail organisasi"
            className="flex flex-col gap-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-foreground">Detail Organisasi</h2>
              <span className="text-xs text-muted-foreground">
                Tampil pada halaman lowongan &amp; evaluasi kandidat
              </span>
            </div>

            {/* Baris Identitas & Ganti Logo */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {company.logoDataUrl ? (
                    <img
                      src={company.logoDataUrl}
                      alt={`Logo ${company.name || "Perusahaan"}`}
                      className="size-full object-cover"
                    />
                  ) : IS_MOCK_MODE && company.name.trim().toLowerCase() === "google" ? (
                    <GoogleLogoSvg />
                  ) : (
                    <span className="font-sans text-sm font-bold text-slate-700">
                      {getCompanyInitials(company.name)}
                    </span>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-base font-semibold text-foreground">
                    {company.name || "Profil Perusahaan"}
                  </span>
                  <span className="truncate text-xs text-text-secondary">
                    {company.domain ? `${company.domain} • ` : ""}
                    {isVerified
                      ? "Identitas organisasi terverifikasi"
                      : isPending
                        ? "Verifikasi organisasi sedang ditinjau"
                        : "Identitas organisasi belum terverifikasi"}
                  </span>
                </div>
              </div>

              <div>
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  className="hidden"
                  onChange={(e) => handleLogoFileChange(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => logoInputRef.current?.click()}
                >
                  <Upload data-icon="inline-start" strokeWidth={1.5} />
                  Ganti Logo
                </Button>
              </div>
            </div>

            {/* Form Profil Perusahaan */}
            <form
              id="employer-company-form"
              onSubmit={handleSubmit(onSubmitCompany)}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cmp-name">Nama Perusahaan</Label>
                <Input
                  id="cmp-name"
                  aria-invalid={Boolean(errors.name)}
                  {...register("name")}
                />
                {errors.name ? (
                  <p className="text-xs text-destructive-text">{errors.name.message}</p>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cmp-industry">Bidang Industri</Label>
                  <Input
                    id="cmp-industry"
                    aria-invalid={Boolean(errors.industry)}
                    {...register("industry")}
                  />
                  {errors.industry ? (
                    <p className="text-xs text-destructive-text">{errors.industry.message}</p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="cmp-location">Lokasi</Label>
                  <Input
                    id="cmp-location"
                    aria-invalid={Boolean(errors.location)}
                    {...register("location")}
                  />
                  {errors.location ? (
                    <p className="text-xs text-destructive-text">{errors.location.message}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cmp-description">Deskripsi Perusahaan</Label>
                <Textarea
                  id="cmp-description"
                  rows={4}
                  aria-invalid={Boolean(errors.description)}
                  className="leading-relaxed"
                  {...register("description")}
                />
                {errors.description ? (
                  <p className="text-xs text-destructive-text">{errors.description.message}</p>
                ) : null}
              </div>
            </form>

            <p className="text-xs text-muted-foreground">
              Satu akun perusahaan mengelola satu profil organisasi.
            </p>

            {/* Tombol Simpan Perubahan di Pojok Kanan Bawah Form (Slate #0F172A) */}
            <div className="mt-2 flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
              <Button
                type="submit"
                form="employer-company-form"
                variant="default"
                size="sm"
                className="h-9 px-4 text-xs font-medium"
                disabled={saveCompanyMutation.isPending}
              >
                <Save data-icon="inline-start" className="size-3.5" strokeWidth={1.5} />
                {saveCompanyMutation.isPending ? "Menyimpan…" : "Simpan Perubahan"}
              </Button>
            </div>
          </section>

          {/* KARTU KIRI 2 — Penghapusan Akun Perusahaan (FR-AUT-15, UC-24, NFR-PRV-04) */}
          <section
            aria-label="Penghapusan akun perusahaan"
            className="flex flex-col gap-4 rounded-2xl border border-rose-200/80 bg-white p-6 shadow-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold text-slate-900">Penghapusan Akun</h2>
                <p className="text-xs leading-relaxed text-slate-600">
                  Anda dapat menghapus akun perusahaan secara langsung tanpa memerlukan persetujuan
                  admin. Setelah dikonfirmasi, akses akun langsung dinonaktifkan dan tersedia{" "}
                  <strong className="font-semibold text-slate-900">
                    masa pemulihan selama 30 hari
                  </strong>{" "}
                  sebelum seluruh data akun dan perusahaan dihapus atau dianonimkan secara permanen.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <AlertTriangle className="size-3.5 shrink-0 text-rose-600" strokeWidth={1.5} aria-hidden />
                Lowongan aktif akan otomatis ditutup saat akun dinonaktifkan.
              </span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-9 px-4 text-xs font-medium"
                onClick={() => {
                  setDeleteConfirmText("");
                  setDeleteDialogOpen(true);
                }}
              >
                <Trash2 data-icon="inline-start" className="size-3.5" strokeWidth={1.5} />
                Hapus Akun Perusahaan
              </Button>
            </div>
          </section>
          </div>

          {/* KARTU KANAN — Status Verifikasi Perusahaan */}
          <aside
            aria-label="Status verifikasi perusahaan"
            className="flex flex-col gap-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
          >
            <h2 className="text-base font-semibold text-foreground">
              Status Verifikasi Perusahaan
            </h2>

            <div className="flex flex-col gap-2">
              <div>
                {isVerified ? (
                  <Badge variant="success">
                    <BadgeCheck /> Terverifikasi
                  </Badge>
                ) : isPending ? (
                  <Badge variant="warning">
                    <Clock /> Menunggu Verifikasi
                  </Badge>
                ) : (
                  <Badge variant="neutral">
                    <Archive /> Belum Terverifikasi
                  </Badge>
                )}
              </div>

              <p className="text-xs font-medium text-foreground">
                {isVerified
                  ? company.verifiedAtLabel
                  : isPending
                    ? "Pengajuan sedang ditinjau oleh Admin Bridge"
                    : "Verifikasi organisasi diperlukan sebelum publikasi lowongan"}
              </p>

              <p className="text-xs leading-relaxed text-text-secondary">
                {isVerified
                  ? "Perusahaan Anda sudah memenuhi syarat untuk mempublikasikan lowongan terbuka dan mengelola bobot seleksi."
                  : isPending
                    ? "Tim Admin Bridge sedang memeriksa kesesuaian domain resmi dan legalitas usaha yang Anda kirimkan."
                    : "Ajukan verifikasi dengan domain resmi perusahaan dan NIB/NPWP agar lowongan Anda mendapatkan label Terverifikasi."}
              </p>
            </div>

            {company.verificationStatus === "unverified" ? (
              <Button
                type="button"
                variant="ai"
                className="w-full"
                onClick={() => setVerifyDialogOpen(true)}
              >
                <ShieldCheck data-icon="inline-start" strokeWidth={1.5} />
                Ajukan Verifikasi
              </Button>
            ) : null}

            <Separator />

            {/* KPI 2 Kolom */}
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-0.5">
                <span className="font-sans text-2xl font-bold text-slate-900 tabular-nums">
                  {activeJobsCount}
                </span>
                <span className="text-xs text-text-secondary">Lowongan Aktif</span>
              </div>
              <div className="flex flex-col gap-0.5 border-l border-border pl-4">
                <span className="font-sans text-2xl font-bold text-slate-900 tabular-nums">
                  {totalApplicantsCount}
                </span>
                <span className="text-xs text-text-secondary">Total Pelamar</span>
              </div>
            </div>

            <Separator />

            <p className="text-xs leading-relaxed text-muted-foreground">
              {isVerified
                ? "Legalitas dan domain resmi perusahaan terkonfirmasi untuk publikasi lowongan."
                : isPending
                  ? "Status verifikasi akan diperbarui otomatis melalui notifikasi setelah tinjauan selesai."
                  : "Lowongan dari perusahaan belum terverifikasi akan ditandai secara transparan pada audit risiko pelamar."}
            </p>

            {/* Tombol simulasi khusus mode mock (disembunyikan saat VITE_USE_MOCK=false) */}
            {IS_MOCK_MODE ? (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isVerified || isPending) {
                      setCompanyVerificationStatus("unverified");
                      toast("Simulasi: status diubah ke Belum Terverifikasi");
                    } else {
                      setCompanyVerificationStatus("verified");
                      toast.success("Simulasi: status dikembalikan ke Terverifikasi");
                    }
                  }}
                  className="text-[11px] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                >
                  {isVerified || isPending
                    ? "Simulasi status belum terverifikasi"
                    : "Kembalikan Terverifikasi"}
                </button>
              </div>
            ) : null}
          </aside>
        </motion.div>
      </div>

      {/* Dialog Ajukan Verifikasi Perusahaan (T-UI-08) */}
      <Dialog open={verifyDialogOpen} onOpenChange={setVerifyDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ajukan Verifikasi Perusahaan</DialogTitle>
            <DialogDescription>
              Lengkapi domain resmi dan nomor legalitas usaha untuk verifikasi oleh Admin Bridge.
            </DialogDescription>
          </DialogHeader>

          <form
            id="company-verification-form"
            onSubmit={verificationForm.handleSubmit(onSubmitVerification)}
            noValidate
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ver-domain">Domain Resmi Perusahaan</Label>
              <Input
                id="ver-domain"
                placeholder="perusahaan.co.id"
                className="font-mono text-sm"
                aria-invalid={Boolean(verificationForm.formState.errors.domain)}
                {...verificationForm.register("domain")}
              />
              {verificationForm.formState.errors.domain ? (
                <p className="text-xs text-destructive-text">
                  {verificationForm.formState.errors.domain.message}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ver-nib">
                Nomor NIB / NPWP{IS_MOCK_MODE ? " (Simulasi)" : ""}
              </Label>
              <Input
                id="ver-nib"
                placeholder="Contoh: 1234567890123"
                className="font-sans text-sm tabular-nums"
                aria-invalid={Boolean(verificationForm.formState.errors.nib)}
                {...verificationForm.register("nib")}
              />
              {verificationForm.formState.errors.nib ? (
                <p className="text-xs text-destructive-text">
                  {verificationForm.formState.errors.nib.message}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="ver-note">Catatan Verifikasi (Opsional)</Label>
              <Textarea
                id="ver-note"
                rows={3}
                placeholder="Tautan profil resmi atau keterangan tambahan untuk Admin Bridge…"
                {...verificationForm.register("note")}
              />
            </div>
          </form>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={submitVerificationMutation.isPending}
              onClick={() => setVerifyDialogOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="company-verification-form"
              variant="ai"
              disabled={submitVerificationMutation.isPending}
            >
              {submitVerificationMutation.isPending ? "Mengirim…" : "Kirim Pengajuan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Penghapusan Akun Perusahaan (FR-AUT-15, UC-24, NFR-PRV-04) */}
      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setDeleteConfirmText("");
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-700">
              <AlertTriangle className="size-5 shrink-0" strokeWidth={1.5} aria-hidden />
              Konfirmasi Hapus Akun Perusahaan
            </DialogTitle>
            <DialogDescription>
              Akses akun <strong>{company.name}</strong> akan langsung dinonaktifkan dan lowongan
              aktif akan ditutup. Anda memiliki <strong>masa pemulihan selama 30 hari</strong>{" "}
              sebelum seluruh data akun dan perusahaan dihapus atau dianonimkan secara permanen.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 py-1">
            <Label htmlFor="confirm-delete-company" className="text-xs font-medium text-slate-700">
              Ketik <strong className="font-bold text-slate-900">HAPUS</strong> untuk melanjutkan
            </Label>
            <Input
              id="confirm-delete-company"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="HAPUS"
              autoComplete="off"
              className="h-9 text-sm"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={deleteAccountMutation.isPending}
              onClick={() => {
                setDeleteDialogOpen(false);
                setDeleteConfirmText("");
              }}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteConfirmText.trim() !== "HAPUS" || deleteAccountMutation.isPending}
              onClick={() => deleteAccountMutation.mutate()}
            >
              {deleteAccountMutation.isPending ? "Memproses…" : "Ya, Hapus Akun"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
