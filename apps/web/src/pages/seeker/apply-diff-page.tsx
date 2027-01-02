import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  Check,
  Clock,
  FilePenLine,
  Link2,
  Send,
  XCircle,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  ConfirmDialog,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  cn,
} from "@bridge/ui";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { CurrencyInput } from "@/components/ui/formatted-inputs";
import {
  createApplicationDraftApi,
  fetchPublicJobForApplyApi,
  patchApplicationDraftApi,
  submitJobApplication,
  type PublicJobSummaryForApply,
} from "@/lib/api/application-api";
import { fetchCvClaimsApi, isValidUuid } from "@/lib/api/cv-api";
import type { components } from "@/lib/api/openapi";
import { fetchMyCvs, fetchMyProfile } from "@/lib/api/seeker-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { formatCurrencyDigits } from "@/lib/number-format";
import { useMockStore, type RiskLevel } from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

type ApplicationDraft = components["schemas"]["ApplicationDraft"];

const salarySchema = z.object({
  expectedSalary: z
    .number()
    .nullable()
    .refine(
      (val) => val !== null && Number.isFinite(val) && val >= 1_000_000,
      "Masukkan nominal gaji bulanan minimal Rp 1.000.000 (contoh: 14.000.000).",
    ),
});

type SalaryFormValues = z.infer<typeof salarySchema>;

function buildDefaultCoverLetter(params: {
  fullName: string;
  jobTitle: string;
  company: string;
  education: string;
  proofLink: string;
  verifiedCheckoutClaim: boolean;
}) {
  const extraVerifiedLine = params.verifiedCheckoutClaim
    ? " Selain itu, kontribusi peningkatan konversi checkout sebesar 40% pada proyek magang e-commerce telah dikonfirmasi secara langsung oleh Tech Lead saya."
    : "";

  return `Yth. Tim Rekrutmen ${params.company},

Perkenalkan, saya ${params.fullName}, lulusan ${params.education} yang berfokus pada pengembangan layanan backend menggunakan Node.js, TypeScript, dan PostgreSQL. Saya tertarik melamar posisi ${params.jobTitle} di ${params.company}.

Saya memiliki sertifikasi Google Cloud Associate dari Bangkit Academy 2026 serta pengalaman membangun layanan REST API dan integrasi pembayaran yang dapat ditinjau melalui repositori publik ${params.proofLink}.${extraVerifiedLine}

Besar harapan saya untuk dapat berdiskusi lebih lanjut mengenai bagaimana latar belakang teknis saya dapat berkontribusi di tim ${params.company}.

Hormat saya,
${params.fullName}`;
}

function RiskBadge({ level }: { level: RiskLevel }) {
  if (level === "high") {
    return (
      <Badge variant="destructive">
        <XCircle /> Risiko Tinggi
      </Badge>
    );
  }
  if (level === "medium") {
    return (
      <Badge variant="warning">
        <AlertTriangle /> Risiko Sedang
      </Badge>
    );
  }
  if (level === "low") {
    return (
      <Badge variant="success">
        <BadgeCheck /> Risiko Rendah
      </Badge>
    );
  }
  return (
    <Badge variant="neutral">
      <Archive /> Data belum cukup
    </Badge>
  );
}

export function SeekerApplyDiffPage() {
  const { jobId = "" } = useParams<{ jobId: string }>();
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);

  const mockJobs = useMockStore((s) => s.jobs);
  const mockCvData = useMockStore((s) => s.cvData);
  const mockCvClaims = useMockStore((s) => s.cvClaims);
  const recordApplicationRejected = useMockStore((s) => s.recordApplicationRejected);

  const { data: liveJob, isLoading: loadingLiveJob } = useQuery({
    queryKey: ["public", "job", jobId],
    queryFn: () => fetchPublicJobForApplyApi(jobId),
    enabled: !IS_MOCK_MODE && Boolean(jobId),
  });

  const { data: liveProfile } = useQuery({
    queryKey: ["me", "profile"],
    queryFn: fetchMyProfile,
    enabled: !IS_MOCK_MODE,
  });

  const { data: liveCvs = [] } = useQuery({
    queryKey: ["me", "cvs"],
    queryFn: fetchMyCvs,
    enabled: !IS_MOCK_MODE,
  });

  const [selectedLiveCvId, setSelectedLiveCvId] = useState<string>("");
  const effectiveLiveCvId = selectedLiveCvId || liveCvs[0]?.id || "";

  const { data: liveClaims = [] } = useQuery({
    queryKey: ["cv", "claims", effectiveLiveCvId],
    queryFn: () => fetchCvClaimsApi(effectiveLiveCvId),
    enabled: !IS_MOCK_MODE && isValidUuid(effectiveLiveCvId),
  });

  const [activeDraft, setActiveDraft] = useState<ApplicationDraft | null>(null);
  const [releasingClaimId, setReleasingClaimId] = useState<string | null>(null);

  useEffect(() => {
    if (IS_MOCK_MODE || !jobId || !isValidUuid(effectiveLiveCvId)) return;
    let cancelled = false;
    createApplicationDraftApi(jobId, effectiveLiveCvId)
      .then((draft) => {
        if (!cancelled) setActiveDraft(draft);
      })
      .catch(() => {
        if (!cancelled) setActiveDraft(null);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, effectiveLiveCvId]);

  const job: PublicJobSummaryForApply | null = useMemo(() => {
    if (IS_MOCK_MODE) {
      const found = mockJobs.find((j) => j.id === jobId) ?? mockJobs[0];
      return found
        ? {
            id: found.id,
            title: found.title,
            company: found.company,
            location: found.location,
            salary_min: found.salary_min,
            salary_max: found.salary_max,
            salaryLabel: found.salaryLabel,
            riskLevel: found.riskLevel,
          }
        : null;
    }
    return liveJob ?? null;
  }, [mockJobs, jobId, liveJob]);

  const cvClaims = IS_MOCK_MODE ? mockCvClaims : liveClaims;
  const activeCvFileName = IS_MOCK_MODE
    ? mockCvData.fileName
    : (liveCvs.find((c) => c.id === effectiveLiveCvId)?.fileName ?? "Belum ada CV");
  const applicantFullName = IS_MOCK_MODE
    ? mockCvData.fullName
    : liveProfile?.name || authUser?.name || "Pelamar Bridge";

  const cvData = IS_MOCK_MODE
    ? mockCvData
    : {
        ...mockCvData,
        id: effectiveLiveCvId,
        fileName: activeCvFileName,
        fullName: applicantFullName,
        projectProofLink:
          cvClaims.find((c) => c.status === "PROOF_LINK" && c.evidenceUrl)?.evidenceUrl ?? "",
        internshipBullet2Claim: "",
      };

  const checkoutClaim = useMemo(
    () => (IS_MOCK_MODE ? cvClaims.find((c) => c.id === "clm_deco_03") : undefined),
    [cvClaims],
  );
  const isCheckoutVerified = checkoutClaim?.status === "VERIFIED_CREDENTIAL";
  const unverifiedClaims = useMemo(
    () => cvClaims.filter((c) => c.status === "UNVERIFIED_CLAIM"),
    [cvClaims],
  );
  const verifiedClaims = useMemo(
    () => cvClaims.filter((c) => c.status !== "UNVERIFIED_CLAIM"),
    [cvClaims],
  );

  const defaultLetter = useMemo(() => {
    if (!job) return "";
    if (!IS_MOCK_MODE) {
      return `Yth. Tim Rekrutmen ${job.company},\n\nPerkenalkan, saya ${applicantFullName}. Saya tertarik melamar posisi ${job.title} di ${job.company}.\n\nBesar harapan saya untuk dapat berdiskusi lebih lanjut mengenai kontribusi yang dapat saya berikan di tim ${job.company}.\n\nHormat saya,\n${applicantFullName}`;
    }
    return buildDefaultCoverLetter({
      fullName: cvData.fullName,
      jobTitle: job.title,
      company: job.company,
      education: "S1 Teknik Informatika UI",
      proofLink: cvData.projectProofLink,
      verifiedCheckoutClaim: isCheckoutVerified,
    });
  }, [
    job,
    applicantFullName,
    cvData.fullName,
    cvData.projectProofLink,
    isCheckoutVerified,
  ]);

  const [coverLetter, setCoverLetter] = useState(defaultLetter);
  useEffect(() => {
    if (!hasEditedLetter && defaultLetter) {
      setCoverLetter(defaultLetter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultLetter]);
  const [editingLetter, setEditingLetter] = useState(false);
  const [hasEditedLetter, setHasEditedLetter] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);

  const salaryInputRef = useRef<HTMLInputElement | null>(null);
  const coverLetterSectionRef = useRef<HTMLDivElement | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<SalaryFormValues>({
    resolver: zodResolver(salarySchema),
    mode: "onChange",
    defaultValues: {
      expectedSalary: null,
    },
  });

  const watchedSalary = useWatch({ control, name: "expectedSalary" }) ?? null;
  // Placeholder mengikuti rentang gaji lowongan (bukan nilai awal)
  const salaryPlaceholder = (() => {
    const min = job?.salary_min ?? 0;
    const max = job?.salary_max ?? 0;
    const mid = min && max ? (min + max) / 2 : min || max || 9_000_000;
    const rounded = Math.round(mid / 1_000_000) * 1_000_000;
    return formatCurrencyDigits(rounded);
  })();
  const isSalaryValid = watchedSalary !== null && watchedSalary >= 1_000_000;
  const formattedSalary = watchedSalary !== null ? formatCurrencyDigits(watchedSalary) : null;

  const headerConfig = useMemo(
    () => ({
      title: "",
      customCanvas: true,
      leftSlot: (
        <ol
          aria-label="Tahap pengiriman lamaran"
          className="flex items-center gap-2"
        >
          <li className="flex items-center gap-1.5">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <Check className="size-3" strokeWidth={2.5} aria-hidden />
            </span>
            <span className="hidden text-xs font-medium text-slate-500 sm:inline">
              Audit Lowongan
            </span>
          </li>
          <li aria-hidden className="h-[1.5px] w-6 shrink-0 bg-emerald-400" />
          <li className="flex items-center gap-1.5">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <Check className="size-3" strokeWidth={2.5} aria-hidden />
            </span>
            <span className="hidden text-xs font-medium text-slate-500 sm:inline">
              Claim Guard
            </span>
          </li>
          <li aria-hidden className="h-[1.5px] w-6 shrink-0 bg-emerald-400" />
          <li className="flex items-center gap-1.5" aria-current={submitted ? undefined : "step"}>
            {submitted ? (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <Check className="size-3" strokeWidth={2.5} aria-hidden />
              </span>
            ) : (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] font-sans text-[11px] font-semibold text-white tabular-nums">
                3
              </span>
            )}
            <span
              className={cn(
                "text-xs",
                submitted ? "font-medium text-slate-500" : "font-semibold text-slate-900",
              )}
            >
              Diff &amp; Persetujuan
            </span>
          </li>
          <li
            aria-hidden
            className={cn("h-[1.5px] w-6 shrink-0", submitted ? "bg-emerald-400" : "bg-slate-200")}
          />
          <li className="flex items-center gap-1.5" aria-current={submitted ? "step" : undefined}>
            {submitted ? (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <Check className="size-3" strokeWidth={2.5} aria-hidden />
              </span>
            ) : (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-slate-100 font-sans text-[11px] font-semibold text-slate-400 tabular-nums">
                4
              </span>
            )}
            <span
              className={cn(
                "hidden text-xs sm:inline",
                submitted ? "font-semibold text-emerald-700" : "font-medium text-slate-400",
              )}
            >
              Terkirim
            </span>
          </li>
        </ol>
      ),
      rightSlot: job ? (
        <div className="flex items-center gap-2">
          <span className="hidden text-xs font-semibold text-foreground sm:inline">
            {job.company}
          </span>
          <RiskBadge level={job.riskLevel} />
        </div>
      ) : null,
    }),
    [job, submitted],
  );

  useAppShellHeader(headerConfig);

  async function handleReleaseHeldClaim(claimId: string) {
    if (!activeDraft || !isValidUuid(claimId)) return;
    setReleasingClaimId(claimId);
    try {
      const updated = await patchApplicationDraftApi(activeDraft.id, {
        release_claim_ids: [claimId],
      });
      setActiveDraft(updated);
      toast.success("Klaim dilepaskan dari daftar ditahan");
    } catch {
      toast.error("Gagal melepaskan klaim yang ditahan");
    } finally {
      setReleasingClaimId(null);
    }
  }

  async function onApproveSubmit(values: SalaryFormValues) {
    if (!job || values.expectedSalary === null) return;
    if (!IS_MOCK_MODE && !isValidUuid(cvData.id)) {
      toast.error("Pilih atau unggah berkas CV terlebih dahulu sebelum mengirim lamaran.");
      return;
    }
    const salaryNum = values.expectedSalary;
    setSubmitting(true);

    const includedClaims = verifiedClaims.map((c) => c.text);
    const heldClaims = unverifiedClaims.map((c) => c.text);
    const approvalMode = hasEditedLetter ? "EDIT_AND_APPROVED" : "APPROVED";

    try {
      await submitJobApplication({
        jobId: job.id,
        cvId: cvData.id,
        draftId: activeDraft?.id ?? null,
        coverLetter: coverLetter.trim(),
        expectedSalary: salaryNum,
        includedClaims,
        heldClaims,
        approvalMode,
      });

      setSubmitted(true);
      toast.success(`Lamaran ke ${job.company} berhasil dikirim`, {
        description: `Posisi ${job.title} berstatus Terkirim dan tercatat di riwayat audit.`,
      });
      window.setTimeout(() => {
        navigate("/seeker/applications");
      }, 650);
    } catch {
      toast.error("Gagal mengirim lamaran", {
        description: "Silakan periksa koneksi Anda lalu coba kembali.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleEditAndApproveClick() {
    setEditingLetter(true);
    setHasEditedLetter(true);
    if (!isSalaryValid && salaryInputRef.current) {
      salaryInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      salaryInputRef.current.focus();
      toast("Lengkapi ekspektasi gaji terlebih dahulu", {
        description: "Anda juga dapat menyunting Draf Cover Letter sebelum klik Setujui & Kirim.",
      });
      return;
    }
    coverLetterSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    toast("Mode sunting Draf Cover Letter aktif", {
      description: "Setelah selesai menyunting, klik Setujui & Kirim Lamaran.",
    });
  }

  async function handleConfirmReject() {
    if (!job) return;
    if (IS_MOCK_MODE) {
      recordApplicationRejected(job.id, job.title, job.company);
    } else if (activeDraft) {
      try {
        await patchApplicationDraftApi(activeDraft.id, { status_action: "discard" });
      } catch {
        // Tetap lanjutkan pembatalan di sisi UI jika draf sudah tidak aktif
      }
    }
    setRejectDialogOpen(false);
    toast("Pengiriman lamaran dibatalkan", {
      description: `Tidak ada data yang dikirim ke ${job.company}. Tercatat di riwayat audit.`,
    });
    navigate("/seeker/jobs");
  }

  const nAuto = 4 + (isSalaryValid ? 1 : 0) + (isCheckoutVerified ? 1 : 0);
  const nManual = isSalaryValid ? 0 : 1;
  const nHeld = isCheckoutVerified ? 0 : 1;

  if (!IS_MOCK_MODE && loadingLiveJob) {
    return (
      <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
        <div className="flex h-[calc(100vh-120px)] items-center justify-center rounded-2xl bg-[#F4F6F9]">
          <span className="text-xs font-medium text-slate-500">Memuat detail lowongan…</span>
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
        <div className="flex h-[calc(100vh-120px)] flex-col items-center justify-center gap-3 rounded-2xl bg-[#F4F6F9] p-6 text-center">
          <p className="text-sm font-semibold text-slate-900">Lowongan tidak ditemukan</p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/seeker/jobs">Kembali ke Daftar Lowongan</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
      {/* 1-Canvas Inset-Scroll #F4F6F9 Identik 1:1 dengan /seeker/applications */}
      <div className="flex w-full flex-col overflow-hidden rounded-2xl bg-[#F4F6F9] lg:h-[calc(100vh-96px)]">
        <div className="min-h-0 flex-1 overflow-y-auto p-6 xl:p-8 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
          <form
            onSubmit={handleSubmit(onApproveSubmit)}
            noValidate
            className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12"
          >
            {/* KOLOM KIRI — Diff Review — Safe Template Autofill */}
            <section
              aria-label="Diff Review Safe Template Autofill"
              className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-7"
            >
              {/* Header Kartu Diff */}
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-base font-semibold text-slate-900">
                    Diff Review — Safe Template Autofill
                  </h2>
                  <p className="font-sans text-xs text-slate-600 tabular-nums">
                    {job.title} — {job.company} · {nAuto} terisi otomatis · {nManual} wajib isi
                    manual · {nHeld} klaim ditahan
                  </p>
                </div>
                {nHeld > 0 ? (
                  <Link
                    to="/seeker/cv"
                    className="shrink-0 text-xs font-semibold text-[#1D4ED8] hover:underline"
                  >
                    Tinjau di Claim Guard →
                  </Link>
                ) : null}
              </div>

              {/* 6 Kartu Diff — Anatomi Gutter Kiri Penuh FigCraft (tanpa border-l-[3px]) */}
              <div className="space-y-3">
                {/* + Nama Lengkap */}
                <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/45">
                  <div
                    aria-hidden
                    className="flex w-9 shrink-0 items-center justify-center bg-emerald-100/75 font-sans text-sm font-semibold text-emerald-700 select-none"
                  >
                    +
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-medium text-emerald-800">Nama Lengkap</span>
                      <span className="text-sm font-semibold text-slate-900">
                        {cvData.fullName}
                      </span>
                      <span className="text-xs text-emerald-700/90">
                        Diambil otomatis dari Profil Terverifikasi
                      </span>
                    </div>
                    <Badge
                      variant="success"
                      size="sm"
                      className="shrink-0 border-emerald-300 bg-white text-emerald-700"
                    >
                      <BadgeCheck strokeWidth={1.5} /> Terisi Otomatis
                    </Badge>
                  </div>
                </div>

                {/* + Dokumen CV Terpilih */}
                <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/45">
                  <div
                    aria-hidden
                    className="flex w-9 shrink-0 items-center justify-center bg-emerald-100/75 font-sans text-sm font-semibold text-emerald-700 select-none"
                  >
                    +
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="text-xs font-medium text-emerald-800">
                        Dokumen CV Terpilih
                      </span>
                      {!IS_MOCK_MODE ? (
                        liveCvs.length === 0 ? (
                          <div className="flex flex-col gap-1">
                            <span className="text-xs font-medium text-amber-800">
                              Belum ada berkas CV tersimpan.
                            </span>
                            <Link
                              to="/seeker/cv"
                              className="w-fit text-xs font-semibold text-[#1D4ED8] hover:underline"
                            >
                              Unggah atau buat CV di CV &amp; Claim Guard →
                            </Link>
                          </div>
                        ) : (
                          <Select value={effectiveLiveCvId} onValueChange={setSelectedLiveCvId}>
                            <SelectTrigger className="h-8 max-w-xs bg-white text-xs">
                              <SelectValue placeholder="Pilih berkas CV" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectGroup>
                                {liveCvs.map((doc) => (
                                  <SelectItem key={doc.id} value={doc.id}>
                                    {doc.fileName}
                                  </SelectItem>
                                ))}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        )
                      ) : (
                        <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
                          {cvData.fileName}
                        </span>
                      )}
                      <span className="text-xs text-emerald-700/90">
                        Berkas CV aktif yang telah ditinjau di Claim Guard
                      </span>
                    </div>
                    <Badge
                      variant={IS_MOCK_MODE || liveCvs.length > 0 ? "success" : "warning"}
                      size="sm"
                      className="shrink-0 border-emerald-300 bg-white text-emerald-700"
                    >
                      <BadgeCheck strokeWidth={1.5} />{" "}
                      {IS_MOCK_MODE || liveCvs.length > 0 ? "Terisi Otomatis" : "CV Diperlukan"}
                    </Badge>
                  </div>
                </div>

                {/* + Kredensial & Pengalaman Relevan */}
                {(IS_MOCK_MODE || verifiedClaims.length > 0) ? (
                  <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/45">
                    <div
                      aria-hidden
                      className="flex w-9 shrink-0 items-center justify-center bg-emerald-100/75 font-sans text-sm font-semibold text-emerald-700 select-none"
                    >
                      +
                    </div>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-xs font-medium text-emerald-800">
                          Kredensial &amp; Pengalaman Relevan
                        </span>
                        <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
                          {IS_MOCK_MODE
                            ? "Google Cloud Associate (Bangkit 2026) • REST API Node.js"
                            : verifiedClaims.map((c) => c.text).join(" • ")}
                        </span>
                        <span className="font-sans text-xs text-emerald-700/90 tabular-nums">
                          {IS_MOCK_MODE
                            ? "ID Kredensial GCP-2026-8841 terverifikasi"
                            : `${verifiedClaims.length} klaim didukung bukti terverifikasi`}
                        </span>
                      </div>
                      <Badge
                        variant="success"
                        size="sm"
                        className="shrink-0 border-emerald-300 bg-white text-emerald-700"
                      >
                        <BadgeCheck strokeWidth={1.5} /> Terisi Otomatis
                      </Badge>
                    </div>
                  </div>
                ) : null}

                {/* + Portofolio / Tautan Bukti */}
                {cvData.projectProofLink ? (
                  <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/45">
                    <div
                      aria-hidden
                      className="flex w-9 shrink-0 items-center justify-center bg-emerald-100/75 font-sans text-sm font-semibold text-emerald-700 select-none"
                    >
                      +
                    </div>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-xs font-medium text-emerald-800">
                          Portofolio / Tautan Bukti
                        </span>
                        <a
                          href={
                            cvData.projectProofLink.startsWith("http")
                              ? cvData.projectProofLink
                              : `https://${cvData.projectProofLink}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="w-fit font-sans text-sm font-semibold text-blue-700 hover:underline"
                        >
                          {cvData.projectProofLink}
                        </a>
                        <span className="text-xs text-emerald-700/90">
                          Repositori publik terlampir sebagai tautan bukti
                        </span>
                      </div>
                      <Badge
                        variant="info"
                        size="sm"
                        className="shrink-0 border-blue-300 bg-white text-blue-700"
                      >
                        <Link2 strokeWidth={1.5} /> Tautan Bukti
                      </Badge>
                    </div>
                  </div>
                ) : null}

                {/* Daftar Held Claims dari Draf Autofill BE (dapat dilepaskan satu per satu) */}
                {!IS_MOCK_MODE && activeDraft && (activeDraft.held_claims ?? []).length > 0 ? (
                  <div className="space-y-2">
                    {(activeDraft.held_claims ?? []).map((heldClaim) => (
                      <div
                        key={heldClaim.id}
                        className="flex items-stretch overflow-hidden rounded-xl border border-rose-200/80 bg-rose-50/45"
                      >
                        <div
                          aria-hidden
                          className="flex w-9 shrink-0 items-center justify-center bg-rose-100/80 font-sans text-sm font-semibold text-rose-700 select-none"
                        >
                          −
                        </div>
                        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 px-4 py-3">
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-xs font-medium text-rose-800">
                              Klaim Ditahan (Claim Guard)
                            </span>
                            <span className="text-sm font-semibold text-slate-900">
                              {heldClaim.claim_text}
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={releasingClaimId === heldClaim.id}
                            onClick={() => void handleReleaseHeldClaim(heldClaim.id)}
                          >
                            {releasingClaimId === heldClaim.id ? "Melepaskan…" : "Lepaskan Klaim"}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {/* ~ / + Ekspektasi Gaji (IDR) — Wajib Diisi Manual */}
                <div
                  className={cn(
                    "flex items-stretch overflow-hidden rounded-xl border transition-colors",
                    isSalaryValid
                      ? "border-emerald-200/80 bg-emerald-50/45"
                      : "border-amber-300/80 bg-amber-50/50",
                  )}
                >
                  <div
                    aria-hidden
                    className={cn(
                      "flex w-9 shrink-0 items-center justify-center font-sans text-sm font-semibold select-none",
                      isSalaryValid
                        ? "bg-emerald-100/75 text-emerald-700"
                        : "bg-amber-100/80 text-amber-800",
                    )}
                  >
                    {isSalaryValid ? "+" : "~"}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="flex flex-col gap-0.5">
                        <Label
                          htmlFor="expected-salary"
                          className={cn(
                            "text-xs font-medium",
                            isSalaryValid ? "text-emerald-800" : "text-amber-900",
                          )}
                        >
                          Ekspektasi Gaji (IDR) — Wajib Diisi Manual
                        </Label>
                        <span
                          className={cn(
                            "font-sans text-xs tabular-nums",
                            isSalaryValid ? "text-emerald-700/90" : "text-amber-800/85",
                          )}
                        >
                          Tidak diisi otomatis oleh AI. Rentang lowongan:{" "}
                          <strong className="font-semibold">{job.salaryLabel}</strong>
                        </span>
                      </div>

                      <Controller
                        control={control}
                        name="expectedSalary"
                        render={({ field }) => (
                          <CurrencyInput
                            id="expected-salary"
                            ref={(el) => {
                              field.ref(el);
                              salaryInputRef.current = el;
                            }}
                            value={field.value}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                            placeholder={`Contoh: ${salaryPlaceholder}`}
                            suffix="/bulan"
                            aria-invalid={Boolean(errors.expectedSalary)}
                            className={cn(
                              "h-10",
                              isSalaryValid
                                ? "border-emerald-300 focus-within:border-emerald-400 focus-within:ring-emerald-400/35"
                                : "border-amber-400/90 focus-within:border-amber-500 focus-within:ring-amber-400/40",
                            )}
                          />
                        )}
                      />

                      {errors.expectedSalary ? (
                        <p className="text-xs font-medium text-destructive-text">
                          {errors.expectedSalary.message}
                        </p>
                      ) : formattedSalary ? (
                        <p className="font-sans text-xs font-medium text-emerald-700 tabular-nums">
                          Rp {formattedSalary} /bulan
                        </p>
                      ) : null}
                    </div>

                    {isSalaryValid ? (
                      <Badge
                        variant="success"
                        size="sm"
                        className="shrink-0 border-emerald-300 bg-white text-emerald-700"
                      >
                        <BadgeCheck strokeWidth={1.5} /> Terisi Valid
                      </Badge>
                    ) : (
                      <Badge
                        variant="warning"
                        size="sm"
                        className="shrink-0 border-amber-300 bg-white text-amber-800"
                      >
                        <AlertTriangle strokeWidth={1.5} /> Butuh Input Manual
                      </Badge>
                    )}
                  </div>
                </div>

                {/* - / + Baris Dinamis Klaim Metrik */}
                {isCheckoutVerified ? (
                  <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/80 bg-emerald-50/45">
                    <div
                      aria-hidden
                      className="flex w-9 shrink-0 items-center justify-center bg-emerald-100/75 font-sans text-sm font-semibold text-emerald-700 select-none"
                    >
                      +
                    </div>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-xs font-medium text-emerald-800">
                          Klaim Metrik Terverifikasi
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {cvData.internshipBullet2Claim}
                        </span>
                        <span className="text-xs text-emerald-700/90">
                          Telah dikonfirmasi referensi — disertakan otomatis dalam lamaran
                        </span>
                      </div>
                      <Badge
                        variant="success"
                        size="sm"
                        className="shrink-0 border-emerald-300 bg-white text-emerald-700"
                      >
                        <BadgeCheck strokeWidth={1.5} /> Terisi Otomatis
                      </Badge>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-stretch overflow-hidden rounded-xl border border-rose-200/90 bg-rose-50/50">
                    <div
                      aria-hidden
                      className="flex w-9 shrink-0 items-center justify-center bg-rose-100/80 font-sans text-sm font-semibold text-rose-700 select-none"
                    >
                      -
                    </div>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-xs font-medium text-rose-900">
                          Klaim Metrik Ditahan — Dikecualikan Otomatis
                        </span>
                        <span className="text-sm font-semibold text-rose-950 line-through decoration-rose-400/80">
                          &ldquo;{cvData.internshipBullet2Claim}&rdquo;
                        </span>
                        <span className="text-xs text-rose-700/90">
                          Menunggu bukti pendukung dari mentor / referensi
                        </span>
                      </div>
                      <Badge
                        variant="destructive"
                        size="sm"
                        className="shrink-0 border-rose-200/80 bg-rose-100/80 text-rose-700"
                      >
                        <XCircle strokeWidth={1.5} /> Klaim Ditahan
                      </Badge>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* KOLOM KANAN — 2 Kartu Putih (Draf Cover Letter & Persetujuan Pengiriman) */}
            <aside className="flex flex-col gap-5 lg:col-span-5">
              {/* Kartu 1: Draf Cover Letter */}
              <div
                ref={coverLetterSectionRef}
                className="flex flex-col gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <h2 className="text-base font-semibold text-slate-900">Draf Cover Letter</h2>
                    <span className="text-xs font-medium text-emerald-700">
                      Disusun hanya dari data terverifikasi
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => {
                      setEditingLetter((v) => !v);
                      if (!editingLetter) setHasEditedLetter(true);
                    }}
                  >
                    <FilePenLine data-icon="inline-start" strokeWidth={1.5} />
                    {editingLetter ? "Selesai Edit" : "Edit Draf"}
                  </Button>
                </div>

                {editingLetter ? (
                  <Textarea
                    rows={12}
                    value={coverLetter}
                    onChange={(e) => {
                      setCoverLetter(e.target.value);
                      setHasEditedLetter(true);
                    }}
                    className="text-sm leading-relaxed"
                    aria-label="Sunting draf surat lamaran"
                  />
                ) : (
                  <div className="text-sm leading-relaxed whitespace-pre-line text-slate-700">
                    {coverLetter}
                  </div>
                )}

                {unverifiedClaims.length > 0 ? (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200/60 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-800">
                    <BadgeCheck className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    <span>Klaim tanpa bukti otomatis dikecualikan agar lamaran tetap akurat.</span>
                  </div>
                ) : null}
              </div>

              {/* Kartu 2: Persetujuan Pengiriman (HITL Gate) */}
              <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900">Persetujuan Pengiriman</h2>
                  {submitted ? (
                    <Badge variant="success" size="sm">
                      <BadgeCheck strokeWidth={1.5} /> Terkirim
                    </Badge>
                  ) : (
                    <Badge variant="warning" size="sm">
                      <Clock strokeWidth={1.5} /> Menunggu Persetujuan
                    </Badge>
                  )}
                </div>

                {/* Blok tonal datar tanpa border (anti nested card) */}
                <div className="flex flex-col gap-0.5 rounded-xl bg-slate-50/80 px-3.5 py-3">
                  <span className="text-sm font-semibold text-slate-900">
                    Kirim lamaran ke {job.company}
                  </span>
                  <span className="text-xs text-slate-600">
                    Posisi: {job.title} • Tercatat otomatis di riwayat audit
                  </span>
                </div>

                <div className="flex flex-col gap-2.5">
                  <Button
                    type="submit"
                    variant="ai"
                    className="h-10 w-full"
                    disabled={submitting || submitted || (!IS_MOCK_MODE && !isValidUuid(cvData.id))}
                  >
                    <Send data-icon="inline-start" strokeWidth={1.5} />
                    {submitting
                      ? "Mengirim lamaran…"
                      : submitted
                        ? "Lamaran Terkirim"
                        : "Setujui & Kirim Lamaran"}
                  </Button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-9"
                      disabled={submitting || submitted}
                      onClick={handleEditAndApproveClick}
                    >
                      Edit &amp; Setujui
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={submitting || submitted}
                      className="h-9 border-rose-200 text-rose-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                      onClick={() => setRejectDialogOpen(true)}
                    >
                      Tolak / Batalkan
                    </Button>
                  </div>
                </div>
              </div>
            </aside>
          </form>
        </div>
      </div>

      {/* Dialog Konfirmasi Pembatalan (HITL Reject) */}
      <ConfirmDialog
        open={rejectDialogOpen}
        onOpenChange={setRejectDialogOpen}
        tone="destructive"
        title={`Batalkan pengiriman ke ${job.company}?`}
        description={`Draf lamaran untuk posisi ${job.title} tidak akan dikirim dan pembatalan akan dicatat di riwayat audit.`}
        confirmLabel="Ya, Batalkan"
        cancelLabel="Kembali Tinjau"
        onConfirm={handleConfirmReject}
      />
    </div>
  );
}
