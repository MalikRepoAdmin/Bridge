import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  MessageSquareText,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import {
  Label as RechartsLabel,
  PolarAngleAxis,
  PolarRadiusAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
} from "recharts";
import { toast } from "sonner";
import { z } from "zod";
import {
  Badge,
  Button,
  ConfirmDialog,
  Input,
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
import {
  closeJobByAdminApi,
  fetchModeratedJobsApi,
  markJobRiskReviewedApi,
} from "@/lib/api/admin-api";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type MockModeratedJob,
  type ModeratedJobReviewStatus,
} from "@/mocks/mockStore";
import { useAuthStore } from "@/stores/auth-store";

const CLOSE_CATEGORIES = [
  "Ghost-Job Terkonfirmasi",
  "Syarat Diskriminatif",
  "Pelanggaran Ketentuan",
] as const;

const closeDecisionSchema = z.object({
  category: z.enum(CLOSE_CATEGORIES),
  reason: z
    .string()
    .trim()
    .min(10, "Alasan penutupan wajib diisi minimal 10 karakter agar tercatat jelas di log audit."),
});

type CloseDecisionValues = z.infer<typeof closeDecisionSchema>;
type StatusFilter = "all" | ModeratedJobReviewStatus;

function ReviewStatusBadge({ status }: { status: ModeratedJobReviewStatus }) {
  if (status === "reviewed_ok") {
    return (
      <Badge variant="success" size="sm">
        <CheckCircle2 /> Selesai
      </Badge>
    );
  }
  if (status === "closed") {
    return (
      <Badge variant="destructive" size="sm">
        <XCircle /> Ditutup
      </Badge>
    );
  }
  return (
    <Badge variant="warning" size="sm">
      <Clock /> Perlu Ditinjau
    </Badge>
  );
}

function getRiskTone(score: number) {
  if (score >= 70) {
    return {
      fill: "#EF4444",
      pillClass: "border-rose-200 bg-rose-50 text-rose-700",
      label: "Risiko Tinggi",
    };
  }
  if (score >= 40) {
    return {
      fill: "#F59E0B",
      pillClass: "border-amber-200 bg-amber-50 text-amber-800",
      label: "Risiko Sedang",
    };
  }
  return {
    fill: "#10B981",
    pillClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    label: "Risiko Rendah",
  };
}

function RiskRadialGauge({ score }: { score: number }) {
  const tone = getRiskTone(score);
  const data = [{ name: "risk", value: Math.max(0, Math.min(100, score)), fill: tone.fill }];

  return (
    <div className="h-[128px] w-[128px] shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <RadialBarChart
          data={data}
          startAngle={90}
          endAngle={-270}
          innerRadius={46}
          outerRadius={58}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        >
          <PolarAngleAxis type="number" domain={[0, 100]} angleAxisId={0} tick={false} />
          <RadialBar
            dataKey="value"
            background={{ fill: "#F1F5F9" }}
            cornerRadius={10}
            isAnimationActive
          />
          <PolarRadiusAxis tick={false} tickLine={false} axisLine={false}>
            <RechartsLabel
              content={({ viewBox }) => {
                if (viewBox && "cx" in viewBox && "cy" in viewBox) {
                  const cx = viewBox.cx ?? 64;
                  const cy = viewBox.cy ?? 64;
                  return (
                    <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central">
                      <tspan
                        x={cx}
                        y={cy - 6}
                        className="fill-slate-900 font-sans text-2xl font-bold tabular-nums"
                      >
                        {score}
                      </tspan>
                      <tspan
                        x={cx}
                        y={cy + 14}
                        className="fill-slate-500 font-sans text-[11px] font-medium"
                      >
                        / 100
                      </tspan>
                    </text>
                  );
                }
                return null;
              }}
            />
          </PolarRadiusAxis>
        </RadialBarChart>
      </ResponsiveContainer>
    </div>
  );
}

function formatFriendlyReportTag(tag: string | null): string | null {
  if (!tag) return null;
  return tag.replace(/\s*\(O-14\)/gi, "").trim();
}

function getJobDisplayMeta(job: MockModeratedJob) {
  if (job.jobId === "job_kd_204") {
    return { ageLabel: "68 hari (Repost 3x)", applicantsLabel: "19 pelamar" };
  }
  if (job.jobId === "job_disc_301") {
    return { ageLabel: "11 hari", applicantsLabel: "8 pelamar" };
  }
  if (job.jobId === "job_nlm_104") {
    return { ageLabel: "19 hari (Repost 1x)", applicantsLabel: "14 pelamar" };
  }
  if (job.jobId === "job_ghost_309") {
    return { ageLabel: "92 hari (Repost 4x)", applicantsLabel: "42 pelamar" };
  }
  return { ageLabel: "24 hari", applicantsLabel: "12 pelamar" };
}

export function ModerationJobsTab() {
  const queryClient = useQueryClient();
  const authUser = useAuthStore((s) => s.user);
  const storeJobs = useMockStore((s) => s.moderatedJobs);
  const actorName = authUser?.email || "admin_op_01";

  const { data } = useQuery({
    queryKey: ["admin", "moderation", "jobs"],
    queryFn: fetchModeratedJobsApi,
  });

  const jobs = useMemo(() => (IS_MOCK_MODE ? storeJobs : (data ?? [])), [storeJobs, data]);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedJobId, setSelectedJobId] = useState<string>(jobs[0]?.jobId ?? "");
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);

  const form = useForm<CloseDecisionValues>({
    resolver: zodResolver(closeDecisionSchema),
    defaultValues: {
      category: "Ghost-Job Terkonfirmasi",
      reason: "",
    },
  });

  const selectedCategory = useWatch({ control: form.control, name: "category" });

  const markReviewedMutation = useMutation({
    mutationFn: markJobRiskReviewedApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "moderation", "jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Lowongan ditandai wajar", {
        description: "Keputusan tinjauan otomatis tercatat ke Audit Log Sistem.",
      });
    },
  });

  const closeJobMutation = useMutation({
    mutationFn: closeJobByAdminApi,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "moderation", "jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      toast.success("Lowongan ditutup oleh Admin", {
        description: "Alasan penutupan otomatis tercatat ke Audit Log Sistem.",
      });
      setConfirmCloseOpen(false);
      form.reset({ category: "Ghost-Job Terkonfirmasi", reason: "" });
    },
  });

  const counts = useMemo(
    () => ({
      all: jobs.length,
      needs_review: jobs.filter((j) => j.reviewStatus === "needs_review").length,
      reviewed_ok: jobs.filter((j) => j.reviewStatus === "reviewed_ok").length,
      closed: jobs.filter((j) => j.reviewStatus === "closed").length,
    }),
    [jobs],
  );

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter !== "all" && job.reviewStatus !== statusFilter) return false;
      if (
        q &&
        !job.title.toLowerCase().includes(q) &&
        !job.companyName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [jobs, searchQuery, statusFilter]);

  const activeJob: MockModeratedJob | null = useMemo(() => {
    const found = filteredJobs.find((j) => j.jobId === selectedJobId);
    return found ?? filteredJobs[0] ?? null;
  }, [filteredJobs, selectedJobId]);

  const handleSelectJob = (job: MockModeratedJob) => {
    setSelectedJobId(job.jobId);
    form.reset({
      category: job.reportTag?.includes("Diskriminatif")
        ? "Syarat Diskriminatif"
        : "Ghost-Job Terkonfirmasi",
      reason: "",
    });
  };

  const handleRequestClose = form.handleSubmit(() => {
    setConfirmCloseOpen(true);
  });

  const handleConfirmClose = () => {
    if (!activeJob) return;
    const values = form.getValues();
    closeJobMutation.mutate({
      jobId: activeJob.jobId,
      category: values.category,
      reason: values.reason,
      actor: actorName,
    });
  };

  return (
    <div className="flex w-full flex-col gap-5">
      {/* Banner FR-GJR-04 tipis */}
      <div
        role="note"
        className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-xs"
      >
        <Info className="size-4 shrink-0 text-slate-700" strokeWidth={1.5} aria-hidden />
        <span>
          Risk Score adalah indikator awal, bukan tuduhan. Lowongan tidak disembunyikan otomatis —
          penutupan hanya dilakukan setelah tinjauan admin dan dicatat ke log audit.
        </span>
      </div>

      {/* Split 2-Kolom Master-Detail (h-fit self-start selaras /admin/verifications) */}
      <div className="flex w-full flex-col items-start gap-6 lg:flex-row">
        {/* PANEL KIRI — Antrean Kasus */}
        <aside
          aria-label="Antrean kasus lowongan berisiko"
          className="flex h-fit w-full shrink-0 flex-col self-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs lg:w-[340px] xl:w-[370px]"
        >
          <div className="flex shrink-0 flex-col gap-2.5 border-b border-slate-100 p-4">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400"
                strokeWidth={1.5}
                aria-hidden
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari lowongan atau perusahaan…"
                aria-label="Cari lowongan berisiko"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "all", label: `Semua (${counts.all})` },
                  { key: "needs_review", label: `Perlu Ditinjau ${counts.needs_review}` },
                  { key: "reviewed_ok", label: `Selesai ${counts.reviewed_ok}` },
                  { key: "closed", label: `Ditutup ${counts.closed}` },
                ] as const
              ).map((pill) => {
                const active = statusFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setStatusFilter(pill.key)}
                    className={cn(
                      "h-6 rounded-full px-2.5 text-[11px] font-medium tabular-nums transition-colors",
                      active
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900",
                    )}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-2">
            {filteredJobs.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500">
                Tidak ada kasus lowongan pada filter ini.
              </div>
            ) : (
              <div className="space-y-1">
                {filteredJobs.map((job) => {
                  const isSelected = activeJob?.jobId === job.jobId;
                  const tone = getRiskTone(job.riskScore);
                  const isDiscriminatory = Boolean(
                    job.reportTag?.toLowerCase().includes("diskriminatif"),
                  );
                  return (
                    <button
                      key={job.jobId}
                      type="button"
                      onClick={() => handleSelectJob(job)}
                      className={cn(
                        "relative flex w-full cursor-pointer items-start gap-3 rounded-xl border py-3 pr-3 pl-4 text-left transition-colors duration-150",
                        isSelected
                          ? "border-blue-200/80 bg-blue-50/60 shadow-[0_1px_2px_rgba(29,78,216,0.05)]"
                          : "border-transparent bg-transparent hover:border-slate-200/70 hover:bg-slate-50",
                      )}
                    >
                      {isSelected ? (
                        <span
                          aria-hidden="true"
                          className="absolute top-3 bottom-3 left-1.5 w-[3px] rounded-full bg-blue-600"
                        />
                      ) : null}
                      {/* Risk Score Pill ala Stripe Radar */}
                      <div
                        className={cn(
                          "mt-0.5 flex h-9 w-10 shrink-0 items-center justify-center rounded-lg border font-sans text-xs font-bold tabular-nums",
                          tone.pillClass,
                        )}
                        aria-label={`Skor risiko ${job.riskScore}`}
                      >
                        {job.riskScore}
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <div className="flex flex-col gap-0.5">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {job.title}
                          </span>
                          <span className="truncate text-xs text-slate-500">{job.companyName}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <ReviewStatusBadge status={job.reviewStatus} />
                          {job.clarification ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600">
                              <MessageSquareText className="size-3" strokeWidth={1.5} aria-hidden />
                              Klarifikasi
                            </span>
                          ) : null}
                          {isDiscriminatory ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-destructive-text">
                              <ShieldAlert className="size-3" strokeWidth={1.5} aria-hidden />
                              Diskriminatif
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* PANEL KANAN — Inspektor Kasus */}
        <section
          aria-label="Inspektor kasus lowongan berisiko"
          className="flex h-fit min-w-0 flex-1 flex-col self-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs"
        >
          {activeJob ? (
            <>
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold tracking-tight text-slate-900">
                      {activeJob.title}
                    </h2>
                    <ReviewStatusBadge status={activeJob.reviewStatus} />
                    {formatFriendlyReportTag(activeJob.reportTag) ? (
                      <Badge variant="destructive" size="sm">
                        <ShieldAlert /> {formatFriendlyReportTag(activeJob.reportTag)}
                      </Badge>
                    ) : null}
                  </div>
                  <span className="text-xs text-slate-600">{activeJob.companyName}</span>
                </div>
              </div>

              {/* Body + Zona Keputusan mengalir alami sesuai tinggi konten */}
              <div className="p-6">
                <div className="flex flex-col gap-6">
                  {/* Ringkasan Risiko: Recharts Radial Gauge + Sinyal Terdeteksi */}
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                    <div className="flex flex-col items-center gap-1.5">
                      <RiskRadialGauge score={activeJob.riskScore} />
                      <span className="text-xs font-medium text-slate-600">
                        {getRiskTone(activeJob.riskScore).label}
                      </span>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Sinyal Risiko Terdeteksi
                      </h3>
                      <ul className="flex flex-col gap-2">
                        {activeJob.signals.map((sig) => (
                          <li
                            key={sig}
                            className="flex items-start gap-2 text-xs leading-relaxed text-slate-700"
                          >
                            <AlertTriangle
                              className="mt-0.5 size-3.5 shrink-0 text-amber-600"
                              strokeWidth={1.5}
                              aria-hidden
                            />
                            <span>{sig}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Baris Metadata 3-Kolom Ringkas */}
                  <div className="grid grid-cols-1 gap-4 border-y border-slate-100 py-3 sm:grid-cols-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-medium text-slate-500">Usia Tayang</span>
                      <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
                        {getJobDisplayMeta(activeJob).ageLabel}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-medium text-slate-500">Jumlah Pelamar</span>
                      <span className="font-sans text-sm font-semibold text-slate-900 tabular-nums">
                        {getJobDisplayMeta(activeJob).applicantsLabel}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-medium text-slate-500">
                        Status Klarifikasi
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {activeJob.clarification ? "Diterima dari perusahaan" : "Belum dikirim"}
                      </span>
                    </div>
                  </div>

                  {/* Klarifikasi Perusahaan FR-GJR-05 */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Klarifikasi Perusahaan
                      </h3>
                      {activeJob.clarification ? (
                        <Badge variant="info" size="sm">
                          <MessageSquareText /> Ada Klarifikasi
                        </Badge>
                      ) : (
                        <Badge variant="neutral" size="sm">
                          <Clock /> Belum Ada
                        </Badge>
                      )}
                    </div>

                    {activeJob.clarification ? (
                      <div className="rounded-r-xl border-l-2 border-slate-300 bg-slate-50/80 p-4 text-xs leading-relaxed text-slate-700">
                        <p>&ldquo;{activeJob.clarification}&rdquo;</p>
                        {activeJob.clarificationDate ? (
                          <span className="mt-2 block text-[11px] text-slate-500">
                            Dikirim oleh {activeJob.companyName} pada {activeJob.clarificationDate}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <div className="rounded-r-xl border-l-2 border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-600">
                        Perusahaan belum mengirimkan klarifikasi terkait sinyal risiko atau laporan
                        pada lowongan ini.
                      </div>
                    )}
                  </div>

                  {/* Zona Keputusan Inline (langsung menyatu setelah blok informasi) */}
                  <div className="border-t border-slate-100 pt-5">
                    {activeJob.reviewStatus === "closed" ? (
                      <div className="rounded-xl bg-slate-50/80 p-4">
                        <span className="text-xs font-semibold text-destructive-text">
                          Lowongan Ditutup oleh Admin (Tercatat di Audit Log)
                        </span>
                        <p className="mt-1 text-xs leading-relaxed text-slate-700">
                          {activeJob.closedReason ?? "Ditutup setelah tinjauan moderasi admin."}
                        </p>
                      </div>
                    ) : (
                      <form onSubmit={handleRequestClose} className="flex flex-col gap-3">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="mod-job-cat" className="text-xs font-semibold">
                              Kategori Pelanggaran
                            </Label>
                            <Select
                              value={selectedCategory}
                              onValueChange={(v) =>
                                form.setValue("category", v as CloseDecisionValues["category"], {
                                  shouldValidate: true,
                                })
                              }
                            >
                              <SelectTrigger id="mod-job-cat" className="h-9 bg-white text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  {CLOSE_CATEGORIES.map((cat) => (
                                    <SelectItem key={cat} value={cat}>
                                      {cat}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <Label htmlFor="mod-job-reason" className="text-xs font-semibold">
                              Alasan Keputusan (wajib minimal 10 karakter saat menutup)
                            </Label>
                            <Textarea
                              id="mod-job-reason"
                              rows={2}
                              {...form.register("reason")}
                              placeholder="Tuliskan ringkasan temuan objektif untuk dicatat ke Audit Log..."
                              className="bg-white text-xs"
                            />
                            {form.formState.errors.reason ? (
                              <p className="text-xs font-medium text-destructive-text">
                                {form.formState.errors.reason.message}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-slate-500">
                            Seluruh keputusan otomatis dicatat append-only ke Audit Log Sistem.
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="default"
                              size="sm"
                              disabled={markReviewedMutation.isPending}
                              onClick={() =>
                                markReviewedMutation.mutate({
                                  jobId: activeJob.jobId,
                                  actor: actorName,
                                })
                              }
                            >
                              Tandai Wajar
                            </Button>
                            <Button
                              type="submit"
                              variant="destructive"
                              size="sm"
                              disabled={closeJobMutation.isPending}
                            >
                              Tutup Lowongan
                            </Button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-xs text-slate-500">
              Pilih kasus lowongan di panel sebelah kiri untuk meninjau detail risiko.
            </div>
          )}
        </section>
      </div>

      {/* Konfirmasi Akhir Penutupan Lowongan */}
      <ConfirmDialog
        open={confirmCloseOpen}
        onOpenChange={setConfirmCloseOpen}
        title={`Tutup lowongan "${activeJob?.title ?? ""}"?`}
        description="Lowongan akan ditutup secara permanen untuk pelamar baru dan alasan penutupan akan dicatat ke Audit Log Sistem."
        confirmLabel="Ya, Tutup Lowongan"
        cancelLabel="Batal"
        tone="destructive"
        loading={closeJobMutation.isPending}
        onConfirm={handleConfirmClose}
      />
    </div>
  );
}
