import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  Check,
  Clock,
  FilePenLine,
  Link2,
  Send,
  UserCheck,
  XCircle,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
  Label,
  Textarea,
  cn,
} from "@bridge/ui";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { submitJobApplication } from "@/lib/api/application-api";
import { useMockStore, type RiskLevel } from "@/mocks/mockStore";

const salarySchema = z.object({
  expectedSalary: z
    .string()
    .trim()
    .min(1, "Ekspektasi gaji wajib diisi secara manual sebelum mengirim lamaran.")
    .refine((val) => {
      const num = Number(val.replace(/[^\d]/g, ""));
      return Number.isFinite(num) && num >= 1_000_000;
    }, "Masukkan nominal gaji bulanan minimal Rp 1.000.000 (contoh: 14000000)."),
});

type SalaryFormValues = z.infer<typeof salarySchema>;

function formatRupiah(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const num = Number(digits);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Intl.NumberFormat("id-ID").format(num);
}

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

  const jobs = useMockStore((s) => s.jobs);
  const cvData = useMockStore((s) => s.cvData);
  const cvClaims = useMockStore((s) => s.cvClaims);
  const recordApplicationRejected = useMockStore((s) => s.recordApplicationRejected);

  const job = useMemo(
    () => jobs.find((j) => j.id === jobId) ?? jobs[0],
    [jobs, jobId],
  );

  const checkoutClaim = useMemo(
    () => cvClaims.find((c) => c.id === "clm_deco_03"),
    [cvClaims],
  );
  const isCheckoutVerified = checkoutClaim?.status === "VERIFIED_CREDENTIAL";
  const unverifiedClaims = useMemo(
    () => cvClaims.filter((c) => c.status === "UNVERIFIED_CLAIM"),
    [cvClaims],
  );

  const defaultLetter = useMemo(
    () =>
      buildDefaultCoverLetter({
        fullName: cvData.fullName,
        jobTitle: job.title,
        company: job.company,
        education: "S1 Teknik Informatika UI",
        proofLink: cvData.projectProofLink,
        verifiedCheckoutClaim: isCheckoutVerified,
      }),
    [cvData.fullName, cvData.projectProofLink, job.title, job.company, isCheckoutVerified],
  );

  const [coverLetter, setCoverLetter] = useState(defaultLetter);
  const [editingLetter, setEditingLetter] = useState(false);
  const [hasEditedLetter, setHasEditedLetter] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);

  const salaryInputRef = useRef<HTMLInputElement | null>(null);
  const coverLetterSectionRef = useRef<HTMLDivElement | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<SalaryFormValues>({
    resolver: zodResolver(salarySchema),
    mode: "onChange",
    defaultValues: {
      expectedSalary: "",
    },
  });

  const watchedSalary = useWatch({ control, name: "expectedSalary" }) ?? "";
  // Placeholder mengikuti rentang gaji lowongan (bukan nilai awal; null ≠ 0)
  const salaryPlaceholder = (() => {
    const min = job.salary_min ?? 0;
    const max = job.salary_max ?? 0;
    const mid = min && max ? (min + max) / 2 : min || max || 9_000_000;
    return String(Math.round(mid / 1_000_000) * 1_000_000);
  })();
  const numericSalary = Number(watchedSalary.replace(/[^\d]/g, ""));
  const isSalaryValid = Number.isFinite(numericSalary) && numericSalary >= 1_000_000;
  const formattedSalary = formatRupiah(watchedSalary);

  const salaryRegister = register("expectedSalary");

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
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] font-mono text-[11px] font-semibold text-white">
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
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-[11px] font-semibold text-slate-400">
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
      rightSlot: (
        <div className="flex items-center gap-2">
          <span className="hidden text-xs font-semibold text-foreground sm:inline">
            {job.company}
          </span>
          <RiskBadge level={job.riskLevel} />
        </div>
      ),
    }),
    [job.company, job.riskLevel, submitted],
  );

  useAppShellHeader(headerConfig);

  async function onApproveSubmit(values: SalaryFormValues) {
    const salaryNum = Number(values.expectedSalary.replace(/[^\d]/g, ""));
    setSubmitting(true);

    const includedClaims = [
      "Google Cloud Associate (Bangkit 2026)",
      cvData.projectProofLink,
      ...(isCheckoutVerified ? [cvData.internshipBullet2Claim] : []),
    ];
    const heldClaims = unverifiedClaims.map((c) => c.text);
    const approvalMode = hasEditedLetter ? "EDIT_AND_APPROVED" : "APPROVED";

    try {
      await submitJobApplication({
        jobId: job.id,
        cvId: cvData.id,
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
        description: "Anda juga dapat menyunting Draf Cover Letter sebelum klik Approve & Kirim.",
      });
      return;
    }
    coverLetterSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    toast("Mode sunting Draf Cover Letter aktif", {
      description: "Setelah selesai menyunting, klik Approve & Kirim Lamaran.",
    });
  }

  function handleConfirmReject() {
    recordApplicationRejected(job.id, job.title, job.company);
    setRejectDialogOpen(false);
    toast("Pengiriman lamaran dibatalkan", {
      description: `Tidak ada data yang dikirim ke ${job.company}. Tercatat di riwayat audit.`,
    });
    navigate("/seeker/jobs");
  }

  const nAuto = 4 + (isSalaryValid ? 1 : 0) + (isCheckoutVerified ? 1 : 0);
  const nManual = isSalaryValid ? 0 : 1;
  const nHeld = isCheckoutVerified ? 0 : 1;

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      {/* Grid 2 Kolom Seimbang */}
      <form
        onSubmit={handleSubmit(onApproveSubmit)}
        noValidate
        className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(440px,0.75fr)]"
      >
        {/* KOLOM KIRI — Diff Review — Safe Template Autofill (Header Opsi C + Wide Left Gutter) */}
        <section
          aria-label="Diff Review Safe Template Autofill"
          className="min-w-0 rounded-2xl bg-[#F4F6F9] p-5"
        >
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6">
            {/* Header Kartu Diff (Opsi C — tanpa banner kuning terpisah) */}
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-semibold text-slate-900">
                  Diff Review — Safe Template Autofill
                </h2>
                <p className="text-xs text-slate-500">
                  {job.title} — {job.company} ·{" "}
                  <span className="font-mono tabular-nums">{nAuto}</span> terisi otomatis ·{" "}
                  <span className="font-mono tabular-nums">{nManual}</span> wajib isi manual ·{" "}
                  <span className="font-mono tabular-nums">{nHeld}</span> klaim ditahan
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

            {/* 6 Kartu Diff dengan Gutter Kiri Lebar */}
            <div className="space-y-3">
              {/* + Nama Lengkap */}
              <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/90">
                <div
                  aria-hidden
                  className="flex w-10 shrink-0 items-center justify-center bg-emerald-100/90 font-mono text-sm font-bold text-emerald-700"
                >
                  +
                </div>
                <div className="flex flex-1 flex-wrap items-center justify-between gap-4 bg-emerald-50/45 px-4 py-3.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium text-emerald-800">Nama Lengkap</span>
                    <span className="text-sm font-semibold text-slate-900">{cvData.fullName}</span>
                    <span className="text-xs text-slate-500">
                      Diambil otomatis dari Profil Terverifikasi
                    </span>
                  </div>
                  <Badge variant="success" className="shrink-0">
                    <BadgeCheck /> Auto-filled (Verified)
                  </Badge>
                </div>
              </div>

              {/* + Dokumen CV Terpilih */}
              <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/90">
                <div
                  aria-hidden
                  className="flex w-10 shrink-0 items-center justify-center bg-emerald-100/90 font-mono text-sm font-bold text-emerald-700"
                >
                  +
                </div>
                <div className="flex flex-1 flex-wrap items-center justify-between gap-4 bg-emerald-50/45 px-4 py-3.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium text-emerald-800">
                      Dokumen CV Terpilih
                    </span>
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {cvData.fileName}
                    </span>
                    <span className="text-xs text-slate-500">
                      Berkas CV aktif yang telah ditinjau di Claim Guard
                    </span>
                  </div>
                  <Badge variant="success" className="shrink-0">
                    <BadgeCheck /> Auto-filled (Verified)
                  </Badge>
                </div>
              </div>

              {/* + Kredensial & Pengalaman Relevan */}
              <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/90">
                <div
                  aria-hidden
                  className="flex w-10 shrink-0 items-center justify-center bg-emerald-100/90 font-mono text-sm font-bold text-emerald-700"
                >
                  +
                </div>
                <div className="flex flex-1 flex-wrap items-center justify-between gap-4 bg-emerald-50/45 px-4 py-3.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium text-emerald-800">
                      Kredensial &amp; Pengalaman Relevan
                    </span>
                    <span className="text-sm font-semibold text-slate-900">
                      Google Cloud Associate (Bangkit 2026) • REST API Node.js
                    </span>
                    <span className="text-xs text-slate-500">
                      ID Kredensial GCP-2026-8841 terverifikasi
                    </span>
                  </div>
                  <Badge variant="success" className="shrink-0">
                    <BadgeCheck /> Auto-filled (Verified)
                  </Badge>
                </div>
              </div>

              {/* + Portofolio / Tautan Bukti */}
              <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/90">
                <div
                  aria-hidden
                  className="flex w-10 shrink-0 items-center justify-center bg-emerald-100/90 font-mono text-sm font-bold text-emerald-700"
                >
                  +
                </div>
                <div className="flex flex-1 flex-wrap items-center justify-between gap-4 bg-emerald-50/45 px-4 py-3.5">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-xs font-medium text-emerald-800">
                      Portofolio / Tautan Bukti
                    </span>
                    <span className="font-mono text-sm font-semibold text-[#1D4ED8]">
                      {cvData.projectProofLink}
                    </span>
                    <span className="text-xs text-slate-500">
                      Repositori publik terlampir sebagai tautan bukti
                    </span>
                  </div>
                  <Badge variant="info" className="shrink-0">
                    <Link2 /> Tautan Bukti
                  </Badge>
                </div>
              </div>

              {/* ~ / + Ekspektasi Gaji (IDR) — Wajib Diisi Manual */}
              <div
                className={cn(
                  "flex items-stretch overflow-hidden rounded-xl border transition-colors",
                  isSalaryValid ? "border-emerald-200/90" : "border-amber-300/90",
                )}
              >
                <div
                  aria-hidden
                  className={cn(
                    "flex w-10 shrink-0 items-center justify-center font-mono text-sm font-bold transition-colors",
                    isSalaryValid
                      ? "bg-emerald-100/90 text-emerald-700"
                      : "bg-amber-100/90 text-amber-700",
                  )}
                >
                  {isSalaryValid ? "+" : "~"}
                </div>
                <div
                  className={cn(
                    "flex flex-1 flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors",
                    isSalaryValid ? "bg-emerald-50/45" : "bg-amber-50/50",
                  )}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-col gap-0.5">
                      <Label
                        htmlFor="expected-salary"
                        className={cn(
                          "text-xs font-medium",
                          isSalaryValid ? "text-emerald-800" : "text-amber-800",
                        )}
                      >
                        Ekspektasi Gaji (IDR) — Wajib Diisi Manual
                      </Label>
                      <span className="text-xs text-slate-500">
                        Tidak diisi otomatis oleh AI (null ≠ 0). Rentang lowongan:{" "}
                        <span className="font-mono font-medium text-slate-700">
                          {job.salaryLabel}
                        </span>
                      </span>
                    </div>

                    <div className="relative w-full max-w-[420px]">
                      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs font-medium text-muted-foreground">
                        Rp
                      </span>
                      <Input
                        id="expected-salary"
                        inputMode="numeric"
                        placeholder={`Contoh: ${salaryPlaceholder}`}
                        className={cn(
                          "h-10 rounded-lg bg-white pr-20 pl-9 font-mono text-sm tabular-nums",
                          !isSalaryValid && "border-amber-400/80",
                        )}
                        aria-invalid={Boolean(errors.expectedSalary)}
                        {...salaryRegister}
                        ref={(el) => {
                          salaryRegister.ref(el);
                          salaryInputRef.current = el;
                        }}
                      />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-xs text-muted-foreground">
                        / bulan
                      </span>
                    </div>

                    {errors.expectedSalary ? (
                      <p className="text-xs text-destructive-text">
                        {errors.expectedSalary.message}
                      </p>
                    ) : formattedSalary ? (
                      <p className="font-mono text-xs text-success-text tabular-nums">
                        Rp {formattedSalary} / bulan
                      </p>
                    ) : null}
                  </div>

                  {isSalaryValid ? (
                    <Badge variant="success" className="shrink-0">
                      <BadgeCheck /> Terisi Valid
                    </Badge>
                  ) : (
                    <Badge variant="warning" className="shrink-0">
                      <AlertTriangle /> Butuh Input Manual
                    </Badge>
                  )}
                </div>
              </div>

              {/* - / + Baris Dinamis Klaim Metrik */}
              {isCheckoutVerified ? (
                <div className="flex items-stretch overflow-hidden rounded-xl border border-emerald-200/90">
                  <div
                    aria-hidden
                    className="flex w-10 shrink-0 items-center justify-center bg-emerald-100/90 font-mono text-sm font-bold text-emerald-700"
                  >
                    +
                  </div>
                  <div className="flex flex-1 flex-wrap items-center justify-between gap-4 bg-emerald-50/45 px-4 py-3.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-medium text-emerald-800">
                        Klaim Metrik Terverifikasi
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {cvData.internshipBullet2Claim}
                      </span>
                      <span className="text-xs text-emerald-700">
                        Telah dikonfirmasi referensi — disertakan otomatis dalam lamaran
                      </span>
                    </div>
                    <Badge variant="success" className="shrink-0">
                      <BadgeCheck /> Auto-filled (Verified)
                    </Badge>
                  </div>
                </div>
              ) : (
                <div className="flex items-stretch overflow-hidden rounded-xl border border-rose-200/90">
                  <div
                    aria-hidden
                    className="flex w-10 shrink-0 items-center justify-center bg-rose-100/90 font-mono text-sm font-bold text-rose-600"
                  >
                    -
                  </div>
                  <div className="flex flex-1 flex-wrap items-center justify-between gap-4 bg-rose-50/55 px-4 py-3.5">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-xs font-medium text-rose-700">
                        Klaim Metrik Ditahan — Dikecualikan Otomatis
                      </span>
                      <span className="text-sm font-semibold text-slate-900 line-through decoration-rose-400">
                        &ldquo;{cvData.internshipBullet2Claim}&rdquo;
                      </span>
                      <span className="text-xs text-slate-500">
                        Menunggu bukti pendukung dari mentor / referensi
                      </span>
                    </div>
                    <Badge variant="destructive" className="shrink-0">
                      <XCircle /> Klaim Ditahan
                    </Badge>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* KOLOM KANAN — 2 Kartu Sticky */}
        <aside className="flex h-full flex-col gap-5">
          {/* Kartu 1: Draf Cover Letter */}
          <div
            ref={coverLetterSectionRef}
            className="flex flex-1 flex-col gap-3.5 rounded-2xl border border-border/80 bg-card p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-semibold text-foreground">Draf Cover Letter</h2>
                <span className="text-xs font-medium text-success-text">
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
                rows={14}
                value={coverLetter}
                onChange={(e) => {
                  setCoverLetter(e.target.value);
                  setHasEditedLetter(true);
                }}
                className="flex-1 text-sm leading-relaxed"
                aria-label="Sunting draf surat lamaran"
              />
            ) : (
              <div className="text-sm leading-relaxed whitespace-pre-line text-foreground/90">
                {coverLetter}
              </div>
            )}

            {unverifiedClaims.length > 0 ? (
              <div className="mt-auto flex items-start gap-2 rounded-lg border border-success-border bg-success-bg/60 px-3 py-2 text-xs text-success-text">
                <BadgeCheck className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                <span>Klaim tanpa bukti otomatis dikecualikan agar lamaran tetap akurat.</span>
              </div>
            ) : null}
          </div>

          {/* Kartu 2: Persetujuan Pengiriman (HITL Gate) */}
          <div className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="size-[18px] text-primary" strokeWidth={1.5} aria-hidden />
                <h2 className="text-base font-semibold text-foreground">Persetujuan Pengiriman</h2>
              </div>
              {submitted ? (
                <Badge variant="success">
                  <BadgeCheck /> Terkirim
                </Badge>
              ) : (
                <Badge variant="warning">
                  <Clock /> Menunggu Persetujuan
                </Badge>
              )}
            </div>

            <div className="flex flex-col gap-1 rounded-xl border border-border bg-background p-3.5">
              <span className="text-sm font-semibold text-foreground">
                Kirim lamaran ke {job.company}
              </span>
              <span className="text-xs text-text-secondary">
                Posisi: {job.title} • Tercatat otomatis di riwayat audit
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              <Button
                type="submit"
                variant="ai"
                className="w-full"
                disabled={submitting || submitted}
              >
                <Send data-icon="inline-start" strokeWidth={1.5} />
                {submitting
                  ? "Mengirim lamaran…"
                  : submitted
                    ? "Lamaran Terkirim"
                    : "Approve & Kirim Lamaran"}
              </Button>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={submitting || submitted}
                  onClick={handleEditAndApproveClick}
                >
                  Edit &amp; Approve
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={submitting || submitted}
                  className="text-destructive-text hover:border-destructive-border hover:bg-destructive-bg"
                  onClick={() => setRejectDialogOpen(true)}
                >
                  Reject / Batalkan
                </Button>
              </div>
            </div>
          </div>
        </aside>
      </form>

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
