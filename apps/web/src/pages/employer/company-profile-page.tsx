import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Archive, BadgeCheck, Building2, Clock, ShieldCheck, Upload } from "lucide-react";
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
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import {
  fetchCompanyProfile,
  submitCompanyVerificationApi,
  updateCompanyProfileApi,
} from "@/lib/api/employer-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

const companySchema = z.object({
  name: z.string().trim().min(2, "Nama perusahaan minimal 2 karakter."),
  industry: z.string().trim().min(2, "Bidang industri wajib diisi."),
  location: z.string().trim().min(2, "Lokasi perusahaan wajib diisi."),
  description: z.string().trim().min(20, "Deskripsi perusahaan minimal 20 karakter."),
});

type CompanyFormValues = z.infer<typeof companySchema>;


const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const ALLOWED_LOGO_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
]);


export function EmployerCompanyProfilePage() {
  const mockCompany = useMockStore((s) => s.companyProfile);
  const updateCompanyProfile = useMockStore((s) => s.updateCompanyProfile);


  const { data: remoteCompany } = useQuery({
    queryKey: ["employer-company-profile"],
    queryFn: fetchCompanyProfile,
    enabled: !IS_MOCK_MODE,
  });

  const company = IS_MOCK_MODE ? mockCompany : (remoteCompany ?? {
    id: "",
    name: "",
    domain: "",
    industry: "",
    location: "",
    description: "",
    logoDataUrl: null,
    verificationStatus: "unverified" as const,
    verifiedAtLabel: "",
    activeJobsCount: null,
  });

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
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
    if (!remoteCompany) return;
    reset({
      name: remoteCompany.name,
      industry: remoteCompany.industry,
      location: remoteCompany.location,
      description: remoteCompany.description,
    });
  }, [remoteCompany, reset]);


  const saveCompanyMutation = useMutation({
    mutationFn: updateCompanyProfileApi,
    onSuccess: () => {
      toast.success("Profil perusahaan berhasil disimpan", {
        description: "Perubahan organisasi langsung tampil pada halaman lowongan dan evaluasi.",
      });
    },
    onError: (error) => {
      toast.error("Gagal menyimpan profil perusahaan", { description: error instanceof Error ? error.message : "Kesalahan tidak diketahui." });
    },
  });

  const submitVerificationMutation = useMutation({
    mutationFn: submitCompanyVerificationApi,
    onSuccess: () => {
      setVerifyDialogOpen(false);

      toast.success("Pengajuan verifikasi perusahaan dikirim", {
        description: "Status diperbarui menjadi Menunggu Verifikasi di antrean Admin Bridge.",
      });
    },
    onError: (error) => {
      toast.error("Gagal mengirim pengajuan verifikasi", { description: error instanceof Error ? error.message : "Kesalahan tidak diketahui." });
    },
  });

  const headerConfig = useMemo(
    () => ({
      title: "Profil Perusahaan",
      customCanvas: true,
      rightSlot: (
        <Button
          type="submit"
          form="employer-company-form"
          variant="ai"
          size="sm"
          className="h-9 px-4 text-xs"
          disabled={saveCompanyMutation.isPending}
        >
          {saveCompanyMutation.isPending ? "Menyimpan…" : "Simpan Perubahan"}
        </Button>
      ),
    }),
    [saveCompanyMutation.isPending],
  );

  useAppShellHeader(headerConfig);

  function handleLogoFileChange(file: File | undefined) {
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

  function onSubmitVerification() {
    submitVerificationMutation.mutate();
  }

  const isVerified = company.verificationStatus === "verified";
  const isPending = company.verificationStatus === "pending";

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
          {/* KARTU KIRI — Detail Organisasi */}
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
                      alt={`Logo ${company.name}`}
                      className="size-full object-cover"
                    />
                  ) : (
                    <Building2 className="size-6 text-slate-400" strokeWidth={1.5} aria-hidden />
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-base font-semibold text-foreground">
                    {company.name}
                  </span>
                  <span className="truncate text-xs text-text-secondary">
                    {isVerified
                      ? "Identitas organisasi terverifikasi"
                      : isPending
                        ? "Verifikasi organisasi sedang ditinjau"
                        : "Identitas organisasi belum terverifikasi"}
                  </span>
                </div>
              </div>

              {IS_MOCK_MODE ? (
                <div>
                  <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => handleLogoFileChange(e.target.files?.[0])} />
                  <Button type="button" variant="secondary" size="sm" className="h-8 text-xs" onClick={() => logoInputRef.current?.click()}>
                    <Upload data-icon="inline-start" strokeWidth={1.5} />
                    Ganti Logo
                  </Button>
                </div>
              ) : null}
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
          </section>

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
                  ? company.verifiedAtLabel || "Waktu verifikasi tidak tersedia"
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
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {company.activeJobsCount ?? "—"}
                </span>
                <span className="text-xs text-text-secondary">Lowongan Aktif</span>
              </div>
              <div className="flex flex-col gap-0.5 border-l border-border pl-4">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {company.totalApplicantsCount}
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


          </aside>
        </motion.div>
      </div>

      {/* Dialog Ajukan Verifikasi Perusahaan (T-UI-08) */}
      <Dialog open={verifyDialogOpen} onOpenChange={setVerifyDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Ajukan Verifikasi Perusahaan</DialogTitle>
            <DialogDescription>
              Admin Bridge akan meninjau data profil perusahaan yang sudah Anda simpan.
            </DialogDescription>
          </DialogHeader>

          <p className="text-sm text-muted-foreground">
            Pastikan nama, industri, lokasi, dan deskripsi perusahaan sudah benar sebelum mengirim pengajuan.
          </p>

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
              type="button"
              variant="ai"
              disabled={submitVerificationMutation.isPending}
              onClick={onSubmitVerification}
            >
              {submitVerificationMutation.isPending ? "Mengirim…" : "Kirim Pengajuan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
