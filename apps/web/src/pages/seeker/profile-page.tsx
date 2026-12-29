import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  Download,
  FilePenLine,
  FileText,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Switch,
} from "@bridge/ui";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { updateProfileVisibility } from "@/lib/api/cv-api";
import {
  deleteMyAccount,
  deleteMyCv,
  exportMyPersonalData,
  updateMyProfile,
} from "@/lib/api/seeker-api";
import { useMockStore, type JobType } from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const profileSchema = z.object({
  name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter."),
  location: z.string().trim().min(2, "Lokasi wajib diisi."),
  headline: z.string().trim().min(4, "Headline profesional minimal 4 karakter."),
  preferredJobType: z.enum(["full_time", "internship", "contract", "part_time", "freelance"]),
  expectedSalary: z.string().trim(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

function formatSalaryInput(num: number | null): string {
  if (!num || num <= 0) return "";
  return `Rp${new Intl.NumberFormat("id-ID").format(num)} / bulan`;
}

function parseSalaryDigits(raw: string): number | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function SeekerProfilePage() {
  const navigate = useNavigate();
  const clearSession = useAuthStore((s) => s.clearSession);

  const candidate = useMockStore((s) => s.candidate);
  const cvDocuments = useMockStore((s) => s.cvDocuments);
  const applications = useMockStore((s) => s.applications);
  const isDiscoverable = useMockStore((s) => s.isDiscoverable);

  const [cvToDeleteId, setCvToDeleteId] = useState<string | null>(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: candidate.name,
      location: candidate.location,
      headline: candidate.headline,
      preferredJobType: candidate.preferredJobType,
      expectedSalary: formatSalaryInput(candidate.expectedSalary),
    },
  });

  const watchedValues = useWatch({ control });
  const completenessPct = useMemo(() => {
    const checks = [
      Boolean(watchedValues.name?.trim()),
      Boolean(watchedValues.location?.trim()),
      Boolean(watchedValues.headline?.trim()),
      Boolean(watchedValues.preferredJobType),
      Boolean(parseSalaryDigits(watchedValues.expectedSalary ?? "")),
      cvDocuments.length > 0,
    ];
    const filled = checks.filter(Boolean).length;
    // Skala realistis (85% saat seluruh bidang dasar + CV aktif terisi)
    return Math.min(100, Math.round((filled / 7) * 100));
  }, [watchedValues, cvDocuments.length]);

  const saveProfileMutation = useMutation({
    mutationFn: updateMyProfile,
    onSuccess: () => {
      toast.success("Perubahan profil berhasil disimpan", {
        description: "Data profil dan pratinjau CV telah disinkronkan.",
      });
    },
    onError: () => {
      toast.error("Gagal menyimpan perubahan profil");
    },
  });

  const visibilityMutation = useMutation({
    mutationFn: updateProfileVisibility,
    onSuccess: (_data, checked) => {
      toast.success(
        checked ? "Profil aktif di pencarian HR" : "Profil disembunyikan dari pencarian HR",
      );
    },
    onError: () => {
      toast.error("Gagal memperbarui pengaturan visibilitas");
    },
  });

  const deleteCvMutation = useMutation({
    mutationFn: deleteMyCv,
    onSuccess: () => {
      setCvToDeleteId(null);
      toast.success("Berkas CV draft dihapus");
    },
    onError: () => {
      toast.error("Gagal menghapus berkas CV");
    },
  });

  const exportDataMutation = useMutation({
    mutationFn: exportMyPersonalData,
    onSuccess: (payload) => {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "bridge-data-deco-akbar.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Salinan data pribadi (JSON) diunduh", {
        description: "File bridge-data-deco-akbar.json telah tersimpan di perangkat Anda.",
      });
    },
    onError: () => {
      toast.error("Gagal mengunduh salinan data pribadi");
    },
  });

  const deleteAccountMutation = useMutation({
    mutationFn: deleteMyAccount,
    onSuccess: () => {
      setDeleteAccountOpen(false);
      setDeleteConfirmText("");
      toast.success("Permintaan penghapusan akun diproses", {
        description: "Data pribadi dan file CV akan dihapus/dianonimkan maksimal 30 hari.",
      });
      clearSession();
      navigate("/login", { replace: true });
    },
    onError: () => {
      toast.error("Gagal memproses penghapusan akun");
    },
  });

  const headerConfig = useMemo(
    () => ({
      title: "Profil & Privasi",
      customCanvas: true,
      rightSlot: (
        <Button
          type="submit"
          form="seeker-profile-form"
          variant="default"
          size="sm"
          className="h-9 px-4 text-xs"
          disabled={saveProfileMutation.isPending}
        >
          {saveProfileMutation.isPending ? "Menyimpan…" : "Simpan Perubahan"}
        </Button>
      ),
    }),
    [saveProfileMutation.isPending],
  );

  useAppShellHeader(headerConfig);

  function onSubmitProfile(values: ProfileFormValues) {
    saveProfileMutation.mutate({
      name: values.name,
      location: values.location,
      headline: values.headline,
      preferredJobType: values.preferredJobType as JobType,
      expectedSalary: parseSalaryDigits(values.expectedSalary),
    });
  }

  const activeCvUsageCount = applications.filter((a) => a.cvId === "cv_deco_01").length;
  const targetCvDoc = cvDocuments.find((d) => d.id === cvToDeleteId) ?? null;

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(380px,0.75fr)]">
        {/* KOLOM KIRI — Informasi Profil + Daftar CV Saya */}
        <section
          aria-label="Informasi profil dan daftar CV"
          className="flex min-w-0 flex-col gap-5 rounded-2xl bg-[#F4F6F9] px-6 pt-5 pb-8"
        >
          {/* Kartu 1: Informasi Profil */}
          <div className="flex flex-col gap-5 rounded-xl border border-slate-200/80 bg-white p-6">
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">Informasi Profil</h2>
                <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                  Kelengkapan Profil: {completenessPct}%
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
                <div
                  className="h-full w-full rounded-full bg-emerald-600 transition-transform duration-300 ease-out"
                  style={{ transform: `translateX(-${100 - completenessPct}%)` }}
                />
              </div>
            </div>

            <form
              id="seeker-profile-form"
              onSubmit={handleSubmit(onSubmitProfile)}
              noValidate
              className="grid grid-cols-1 gap-4 sm:grid-cols-2"
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="prof-name">Nama Lengkap</Label>
                <Input
                  id="prof-name"
                  aria-invalid={Boolean(errors.name)}
                  {...register("name")}
                />
                {errors.name ? (
                  <p className="text-xs text-destructive-text">{errors.name.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="prof-location">Lokasi</Label>
                <Input
                  id="prof-location"
                  aria-invalid={Boolean(errors.location)}
                  {...register("location")}
                />
                {errors.location ? (
                  <p className="text-xs text-destructive-text">{errors.location.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="prof-headline">Headline Profesional</Label>
                <Input
                  id="prof-headline"
                  aria-invalid={Boolean(errors.headline)}
                  {...register("headline")}
                />
                {errors.headline ? (
                  <p className="text-xs text-destructive-text">{errors.headline.message}</p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Jenis Pekerjaan</Label>
                <Controller
                  control={control}
                  name="preferredJobType"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Pilih jenis pekerjaan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="full_time">Full-time</SelectItem>
                          <SelectItem value="internship">Internship</SelectItem>
                          <SelectItem value="contract">Kontrak</SelectItem>
                          <SelectItem value="part_time">Part-time</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="prof-salary">Ekspektasi Gaji</Label>
                <Input
                  id="prof-salary"
                  placeholder="Rp16.000.000 / bulan"
                  className="font-mono text-sm tabular-nums"
                  {...register("expectedSalary")}
                />
              </div>
            </form>

            <p className="text-xs text-muted-foreground">
              Bridge hanya menyimpan data profesional relevan—tidak meminta foto, agama, suku, atau
              tanggal lahir.
            </p>
          </div>

          {/* Kartu 2: Daftar CV Saya */}
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200/80 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-foreground">Daftar CV Saya</h2>
              <div className="flex items-center gap-2">
                <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
                  <Link to="/seeker/cv">
                    <FilePenLine data-icon="inline-start" strokeWidth={1.5} />
                    CV Builder
                  </Link>
                </Button>
                <Button asChild variant="ai" size="sm" className="h-8 text-xs">
                  <Link to="/seeker/cv">
                    <Plus data-icon="inline-start" strokeWidth={1.5} />
                    Unggah CV
                  </Link>
                </Button>
              </div>
            </div>

            <div className="divide-y divide-border">
              {cvDocuments.map((doc) => {
                const isVerified = doc.status === "verified";
                return (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <FileText
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        strokeWidth={1.5}
                        aria-hidden
                      />
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="truncate font-mono text-sm font-semibold text-foreground">
                          {doc.fileName}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {isVerified ? (
                            <Badge variant="success" size="sm">
                              <BadgeCheck /> Terverifikasi
                            </Badge>
                          ) : (
                            <Badge variant="neutral" size="sm">
                              <Archive /> Draft
                            </Badge>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {doc.protectedByActiveApps
                              ? `Dipakai di ${activeCvUsageCount} lamaran`
                              : doc.updatedLabel}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1">
                      <div className="flex items-center gap-2">
                        {!doc.protectedByActiveApps ? (
                          <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
                            <Link to="/seeker/cv">Edit</Link>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={doc.protectedByActiveApps}
                          className={
                            doc.protectedByActiveApps
                              ? "h-8 text-xs"
                              : "h-8 text-xs text-destructive-text hover:border-destructive-border hover:bg-destructive-bg"
                          }
                          onClick={() => setCvToDeleteId(doc.id)}
                        >
                          Hapus
                        </Button>
                      </div>
                      {doc.protectedByActiveApps ? (
                        <span className="text-[11px] text-muted-foreground">
                          Dilindungi selama lamaran aktif
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* KOLOM KANAN — Visibilitas UU PDP & Hak Data Pribadi */}
        <aside className="flex flex-col gap-5 xl:sticky xl:top-[76px]">
          {/* Kartu 1: Visibilitas & Persetujuan UU PDP */}
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-6">
            <h2 className="text-base font-semibold text-foreground">
              Visibilitas &amp; Persetujuan UU PDP
            </h2>

            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor="profile-discoverable"
                  className="cursor-pointer text-sm font-semibold text-foreground"
                >
                  Izinkan profil muncul di pencarian HR
                </Label>
                <p className="text-xs text-text-secondary">
                  Bawaan nonaktif; Anda dapat menarik persetujuan kapan saja.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  id="profile-discoverable"
                  checked={isDiscoverable}
                  disabled={visibilityMutation.isPending}
                  onCheckedChange={(checked) => visibilityMutation.mutate(checked)}
                />
                {isDiscoverable ? (
                  <Badge variant="success" size="sm">
                    <BadgeCheck /> Aktif
                  </Badge>
                ) : (
                  <Badge variant="neutral" size="sm">
                    <Lock /> Nonaktif
                  </Badge>
                )}
              </div>
            </div>

            <Separator />

            <div className="flex flex-col gap-1.5">
              <div>
                <Badge variant="success" size="sm">
                  <ShieldCheck /> Persetujuan pemrosesan data tercatat: {candidate.consentRecordedAt}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Sesuai UU PDP No. 27 Tahun 2022 • Data tidak dibagikan tanpa izin.
              </p>
            </div>
          </div>

          {/* Kartu 2: Hak Data Pribadi */}
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-6">
            <div className="flex flex-col gap-0.5">
              <h2 className="text-base font-semibold text-foreground">Hak Data Pribadi</h2>
              <p className="text-xs text-text-secondary">
                Kelola salinan atau penghapusan data akun Anda.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={exportDataMutation.isPending}
                onClick={() => exportDataMutation.mutate()}
              >
                <Download data-icon="inline-start" strokeWidth={1.5} />
                {exportDataMutation.isPending
                  ? "Menyiapkan salinan…"
                  : "Unduh Salinan Data (JSON)"}
              </Button>
              <p className="text-xs text-muted-foreground">
                Mencakup data profil, riwayat lamaran, dan catatan persetujuan Anda.
              </p>
            </div>

            <Separator />

            <div className="flex flex-col gap-1.5">
              <Button
                type="button"
                variant="secondary"
                className="w-full border-destructive-border text-destructive-text hover:bg-destructive-bg"
                onClick={() => setDeleteAccountOpen(true)}
              >
                <Trash2 data-icon="inline-start" strokeWidth={1.5} />
                Hapus Akun &amp; Data
              </Button>
              <p className="text-xs text-muted-foreground">
                Data pribadi dan file CV dihapus/dianonimkan maksimal 30 hari.
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* Dialog Konfirmasi Hapus CV Draft */}
      <ConfirmDialog
        open={Boolean(targetCvDoc)}
        onOpenChange={(open) => {
          if (!open) setCvToDeleteId(null);
        }}
        tone="destructive"
        title={`Hapus ${targetCvDoc?.fileName ?? "berkas CV"}?`}
        description="Berkas CV draft ini akan dihapus permanen dan tidak dapat dipulihkan."
        confirmLabel="Ya, Hapus CV"
        cancelLabel="Batal"
        loading={deleteCvMutation.isPending}
        onConfirm={() => {
          if (targetCvDoc) deleteCvMutation.mutate(targetCvDoc.id);
        }}
      />

      {/* Dialog Konfirmasi Bertahap Hapus Akun & Data (UU PDP) */}
      <Dialog
        open={deleteAccountOpen}
        onOpenChange={(open) => {
          setDeleteAccountOpen(open);
          if (!open) setDeleteConfirmText("");
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Akun &amp; Data Permanen</DialogTitle>
            <DialogDescription>
              Tindakan ini akan menutup akses akun Anda segera. Data pribadi dan file CV akan
              dihapus atau dianonimkan maksimal 30 hari sesuai kebijakan retensi UU PDP.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2 rounded-lg border border-destructive-border bg-destructive-bg px-3.5 py-2.5 text-xs text-destructive-text">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <span>
                Ketik <strong className="font-mono">HAPUS AKUN</strong> di bawah ini untuk
                mengonfirmasi penghapusan akun.
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="delete-account-confirm">Konfirmasi Penghapusan</Label>
              <Input
                id="delete-account-confirm"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="Ketik HAPUS AKUN"
                className="font-mono text-sm"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={deleteAccountMutation.isPending}
              onClick={() => setDeleteAccountOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteConfirmText !== "HAPUS AKUN" || deleteAccountMutation.isPending}
              onClick={() => deleteAccountMutation.mutate()}
            >
              {deleteAccountMutation.isPending ? "Memproses…" : "Hapus Akun Permanen"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
