import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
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
  Save,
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
import { CurrencyInput } from "@/components/ui/formatted-inputs";
import { updateProfileVisibility } from "@/lib/api/cv-api";
import {
  deleteMyAccount,
  deleteMyCv,
  exportMyPersonalData,
  fetchMyCvs,
  fetchMyProfile,
  fetchMyProfileCompleteness,
  updateMyProfile,
} from "@/lib/api/seeker-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type JobType } from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const profileSchema = z.object({
  name: z.string().trim().min(2, "Nama lengkap minimal 2 karakter."),
  location: z.string().trim().min(2, "Lokasi wajib diisi."),
  headline: z.string().trim().min(4, "Headline profesional minimal 4 karakter."),
  preferredJobType: z.enum(["full_time", "internship", "contract", "part_time", "freelance"]),
  expectedSalary: z.number().nullable(),
});

type ProfileFormValues = z.infer<typeof profileSchema>;

export function SeekerProfilePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authUser = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);

  const candidate = useMockStore((s) => s.candidate);
  const mockCvDocuments = useMockStore((s) => s.cvDocuments);
  const mockApplications = useMockStore((s) => s.applications);
  const mockIsDiscoverable = useMockStore((s) => s.isDiscoverable);

  const { data: remoteProfile } = useQuery({
    queryKey: ["me", "profile"],
    queryFn: fetchMyProfile,
    enabled: !IS_MOCK_MODE,
  });

  const { data: remoteCompleteness } = useQuery({
    queryKey: ["me", "profile", "completeness"],
    queryFn: fetchMyProfileCompleteness,
    enabled: !IS_MOCK_MODE,
  });

  const { data: remoteCvs } = useQuery({
    queryKey: ["me", "cvs"],
    queryFn: fetchMyCvs,
    enabled: !IS_MOCK_MODE,
  });

  const cvDocuments = IS_MOCK_MODE ? mockCvDocuments : (remoteCvs ?? []);
  const isDiscoverable = IS_MOCK_MODE
    ? mockIsDiscoverable
    : (remoteProfile?.isSearchable ?? false);

  const consentDateLabel = useMemo(() => {
    if (IS_MOCK_MODE) return candidate.consentRecordedAt;
    if (!authUser?.consentAt) return "—";
    const parsed = new Date(authUser.consentAt);
    if (Number.isNaN(parsed.getTime())) return "—";
    return parsed.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }, [authUser?.consentAt, candidate.consentRecordedAt]);

  const [cvToDeleteId, setCvToDeleteId] = useState<string | null>(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: IS_MOCK_MODE ? candidate.name : "",
      location: IS_MOCK_MODE ? candidate.location : "",
      headline: IS_MOCK_MODE ? candidate.headline : "",
      preferredJobType: IS_MOCK_MODE ? candidate.preferredJobType : "full_time",
      expectedSalary: IS_MOCK_MODE ? candidate.expectedSalary : null,
    },
  });

  useEffect(() => {
    if (!IS_MOCK_MODE && remoteProfile) {
      reset({
        name: remoteProfile.name,
        location: remoteProfile.location,
        headline: remoteProfile.headline,
        preferredJobType: remoteProfile.preferredJobType,
        expectedSalary: remoteProfile.expectedSalary,
      });
    }
  }, [remoteProfile, reset]);

  const watchedValues = useWatch({ control });
  const completenessPct = useMemo(() => {
    if (!IS_MOCK_MODE) {
      return remoteCompleteness?.percentage ?? 0;
    }
    const checks = [
      Boolean(watchedValues.name?.trim()),
      Boolean(watchedValues.location?.trim()),
      Boolean(watchedValues.headline?.trim()),
      Boolean(watchedValues.preferredJobType),
      watchedValues.expectedSalary !== null && watchedValues.expectedSalary !== undefined,
      cvDocuments.length > 0,
    ];
    const filled = checks.filter(Boolean).length;
    return Math.min(100, Math.round((filled / 7) * 100));
  }, [remoteCompleteness?.percentage, watchedValues, cvDocuments.length]);

  const saveProfileMutation = useMutation({
    mutationFn: updateMyProfile,
    onSuccess: () => {
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["me", "profile"] });
        void queryClient.invalidateQueries({ queryKey: ["me", "profile", "completeness"] });
      }
      toast.success("Perubahan profil berhasil disimpan", {
        description: "Data profil dan kelengkapan profil telah diperbarui.",
      });
    },
    onError: () => {
      toast.error("Gagal menyimpan perubahan profil");
    },
  });

  const visibilityMutation = useMutation({
    mutationFn: updateProfileVisibility,
    onSuccess: (_data, checked) => {
      if (!IS_MOCK_MODE) {
        queryClient.setQueryData(
          ["me", "profile"],
          (prev: Awaited<ReturnType<typeof fetchMyProfile>> | undefined) =>
            prev ? { ...prev, isSearchable: checked } : prev,
        );
        void queryClient.invalidateQueries({ queryKey: ["me", "profile"] });
      }
      toast.success(
        checked
          ? "Profil Anda kini dapat dicari HR"
          : "Profil Anda kini tidak dapat dicari HR",
      );
    },
    onError: () => {
      toast.error("Gagal memperbarui pengaturan visibilitas profil");
    },
  });

  const deleteCvMutation = useMutation({
    mutationFn: deleteMyCv,
    onSuccess: () => {
      setCvToDeleteId(null);
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["me", "cvs"] });
        void queryClient.invalidateQueries({ queryKey: ["me", "profile", "completeness"] });
      }
      toast.success("Berkas CV dihapus");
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
    }),
    [],
  );

  useAppShellHeader(headerConfig);

  function onSubmitProfile(values: ProfileFormValues) {
    saveProfileMutation.mutate({
      name: values.name,
      location: values.location,
      headline: values.headline,
      preferredJobType: values.preferredJobType as JobType,
      expectedSalary: values.expectedSalary,
    });
  }

  const activeCvUsageCount = IS_MOCK_MODE
    ? mockApplications.filter((a) => a.cvId === "cv_deco_01").length
    : 0;
  const targetCvDoc = cvDocuments.find((d) => d.id === cvToDeleteId) ?? null;

  return (
    <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
      <div className="flex w-full flex-col overflow-hidden rounded-2xl bg-[#F4F6F9] lg:h-[calc(100vh-96px)]">
        <div className="min-h-0 flex-1 overflow-y-auto p-6 xl:p-8 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* KOLOM KIRI — Informasi Profil + Daftar CV Saya */}
            <section
              aria-label="Informasi profil dan daftar CV"
              className="flex min-w-0 flex-col gap-5 lg:col-span-8"
            >
              {/* Kartu 1: Informasi Profil */}
              <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">Informasi Profil</h2>
                    <span className="font-sans text-xs font-semibold text-emerald-700 tabular-nums">
                      Kelengkapan Profil: {completenessPct}%
                    </span>
                  </div>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
                    role="progressbar"
                    aria-valuenow={completenessPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Kelengkapan profil"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all duration-500"
                      style={{ width: `${completenessPct}%` }}
                    />
                  </div>
                </div>

                <form
                  id="seeker-profile-form"
                  onSubmit={handleSubmit(onSubmitProfile)}
                  noValidate
                  className="grid grid-cols-1 gap-3.5 sm:grid-cols-2"
                >
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="prof-name" className="text-xs font-medium text-slate-700">
                      Nama Lengkap
                    </Label>
                    <Input
                      id="prof-name"
                      className="h-9 text-sm"
                      aria-invalid={Boolean(errors.name)}
                      {...register("name")}
                    />
                    {errors.name ? (
                      <p className="text-xs text-destructive-text">{errors.name.message}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="prof-location" className="text-xs font-medium text-slate-700">
                      Lokasi
                    </Label>
                    <Input
                      id="prof-location"
                      className="h-9 text-sm"
                      aria-invalid={Boolean(errors.location)}
                      {...register("location")}
                    />
                    {errors.location ? (
                      <p className="text-xs text-destructive-text">{errors.location.message}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label htmlFor="prof-headline" className="text-xs font-medium text-slate-700">
                      Headline Profesional
                    </Label>
                    <Input
                      id="prof-headline"
                      className="h-9 text-sm"
                      aria-invalid={Boolean(errors.headline)}
                      {...register("headline")}
                    />
                    {errors.headline ? (
                      <p className="text-xs text-destructive-text">{errors.headline.message}</p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label className="text-xs font-medium text-slate-700">Jenis Pekerjaan</Label>
                    <Controller
                      control={control}
                      name="preferredJobType"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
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
                    <Label htmlFor="prof-salary" className="text-xs font-medium text-slate-700">
                      Ekspektasi Gaji
                    </Label>
                    <Controller
                      control={control}
                      name="expectedSalary"
                      render={({ field }) => (
                        <CurrencyInput
                          id="prof-salary"
                          ref={field.ref}
                          value={field.value}
                          onChange={field.onChange}
                          onBlur={field.onBlur}
                          placeholder="16.000.000"
                          suffix="/ bulan"
                        />
                      )}
                    />
                  </div>
                </form>

                <p className="text-xs text-slate-600">
                  Bridge hanya menyimpan data profesional relevan—tidak meminta foto, agama, suku,
                  atau tanggal lahir.
                </p>

                <div className="mt-2 flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
                  <Button
                    type="submit"
                    form="seeker-profile-form"
                    variant="default"
                    size="sm"
                    className="h-9 px-4 text-xs font-medium"
                    disabled={saveProfileMutation.isPending}
                  >
                    <Save data-icon="inline-start" className="size-3.5" strokeWidth={1.5} />
                    {saveProfileMutation.isPending ? "Menyimpan…" : "Simpan Perubahan"}
                  </Button>
                </div>
              </div>

              {/* Kartu 2: Daftar CV Saya */}
              <div className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-slate-900">Daftar CV Saya</h2>
                  <div className="flex items-center gap-2">
                    <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
                      <Link to="/seeker/cv">
                        <FilePenLine data-icon="inline-start" strokeWidth={1.5} />
                        Buat CV Manual
                      </Link>
                    </Button>
                    <Button asChild variant="default" size="sm" className="h-8 text-xs">
                      <Link to="/seeker/cv">
                        <Plus data-icon="inline-start" strokeWidth={1.5} />
                        Unggah CV
                      </Link>
                    </Button>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {cvDocuments.map((doc) => {
                    const isVerified = doc.status === "verified";
                    return (
                      <div
                        key={doc.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <FileText
                            className="mt-0.5 size-4 shrink-0 text-slate-500"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="truncate font-sans text-sm font-semibold text-slate-900 tabular-nums">
                              {doc.fileName}
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              {isVerified ? (
                                <Badge variant="success" size="sm">
                                  <BadgeCheck strokeWidth={1.5} /> Terverifikasi
                                </Badge>
                              ) : (
                                <Badge variant="neutral" size="sm">
                                  <Archive strokeWidth={1.5} /> Draf
                                </Badge>
                              )}
                              <span className="text-xs text-slate-600 tabular-nums">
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
                                  : "h-8 border-red-200 text-xs text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                              }
                              onClick={() => setCvToDeleteId(doc.id)}
                            >
                              Hapus
                            </Button>
                          </div>
                          {doc.protectedByActiveApps ? (
                            <span className="text-[11px] text-slate-500">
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
            <aside className="flex flex-col gap-5 lg:col-span-4">
              {/* Kartu 3: Visibilitas & Persetujuan UU PDP */}
              <div className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <h2 className="text-sm font-semibold text-slate-900">
                  Visibilitas &amp; Persetujuan UU PDP
                </h2>

                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <Label
                      htmlFor="profile-discoverable"
                      className="cursor-pointer text-xs font-semibold text-slate-900"
                    >
                      Izinkan profil muncul di pencarian HR
                    </Label>
                    <p className="text-xs text-slate-600">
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
                        <BadgeCheck strokeWidth={1.5} /> Aktif
                      </Badge>
                    ) : (
                      <Badge variant="neutral" size="sm">
                        <Lock strokeWidth={1.5} /> Nonaktif
                      </Badge>
                    )}
                  </div>
                </div>

                <Separator />

                <div className="flex flex-col gap-1.5">
                  <div>
                    <Badge variant="success" size="sm">
                      <ShieldCheck strokeWidth={1.5} /> Persetujuan pemrosesan data tercatat:{" "}
                      {consentDateLabel}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">
                    Sesuai UU PDP No. 27 Tahun 2022 • Data tidak dibagikan tanpa izin.
                  </p>
                </div>
              </div>

              {/* Kartu 4: Hak Data Pribadi */}
              <div className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-sm font-semibold text-slate-900">Hak Data Pribadi</h2>
                  <p className="text-xs text-slate-600">
                    Kelola salinan atau penghapusan data akun Anda.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 w-full text-xs font-medium"
                    disabled={exportDataMutation.isPending}
                    onClick={() => exportDataMutation.mutate()}
                  >
                    <Download data-icon="inline-start" strokeWidth={1.5} />
                    {exportDataMutation.isPending
                      ? "Menyiapkan salinan…"
                      : "Unduh Salinan Data (JSON)"}
                  </Button>
                  <p className="text-xs text-slate-600">
                    Mencakup data profil, riwayat lamaran, dan catatan persetujuan Anda.
                  </p>
                </div>

                <Separator />

                <div className="flex flex-col gap-1.5">
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9 w-full border-red-200 text-xs font-medium text-red-600 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    onClick={() => setDeleteAccountOpen(true)}
                  >
                    <Trash2 data-icon="inline-start" strokeWidth={1.5} />
                    Hapus Akun &amp; Data
                  </Button>
                  <p className="text-xs text-slate-600">
                    Data pribadi dan file CV dihapus/dianonimkan maksimal 30 hari.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        </div>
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
