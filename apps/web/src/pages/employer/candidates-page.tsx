import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownUp,
  BadgeCheck,
  Briefcase,
  CalendarClock,
  Clock,
  FileText,
  GitCompareArrows,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  UserCheck,
  XCircle,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  cn,
} from "@bridge/ui";
import { CandidateCompareModal } from "@/components/employer/candidate-compare-modal";
import { CandidateCriteriaTable } from "@/components/employer/candidate-criteria-table";
import { CandidateCvModal } from "@/components/employer/candidate-cv-modal";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { isValidUuid } from "@/lib/api/cv-api";
import {
  compareJobCandidatesApi,
  fetchJobCandidateDetailApi,
  fetchJobCandidatesApi,
  fetchMyJobsApi,
  rematchCandidateApi,
  updateApplicantStatusApi,
} from "@/lib/api/employer-api";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type ApplicationStage,
  type MockHrCandidateDetail,
} from "@/mocks/mockStore";

type PipelineFilter = "all" | "screening" | "interview" | "submitted";

const STAGE_BADGE: Record<
  ApplicationStage,
  {
    label: string;
    variant: "info" | "warning" | "neutral" | "success" | "destructive";
    icon: typeof Clock;
  }
> = {
  submitted: { label: "Terkirim", variant: "neutral", icon: Send },
  screening: { label: "Screening", variant: "info", icon: Clock },
  interview: { label: "Interview", variant: "warning", icon: CalendarClock },
  accepted: { label: "Diterima", variant: "success", icon: BadgeCheck },
  rejected: { label: "Ditolak", variant: "destructive", icon: XCircle },
};

function CandidateStageBadge({
  stage,
  size = "sm",
}: {
  stage: ApplicationStage;
  size?: "default" | "sm";
}) {
  const cfg = STAGE_BADGE[stage];
  const Icon = cfg.icon;
  return (
    <Badge variant={cfg.variant} size={size}>
      <Icon /> {cfg.label}
    </Badge>
  );
}

export function EmployerCandidatesPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const mockCandidates = useMockStore((s) => s.hrCandidates);
  const mockPipelineSummary = useMockStore((s) => s.hrPipelineSummary);
  const employerJobDraft = useMockStore((s) => s.employerJobDraft);
  const mockCvClaims = useMockStore((s) => s.cvClaims);

  const initialJobParam = searchParams.get("jobId") ?? "";
  const [selectedJobId, setSelectedJobId] = useState(
    IS_MOCK_MODE ? "job_ggl_101" : initialJobParam,
  );
  const [pipelineTab, setPipelineTab] = useState<PipelineFilter>("all");
  const [sortDesc, setSortDesc] = useState(true);
  const [selectedCandidateId, setSelectedCandidateId] = useState(
    IS_MOCK_MODE ? "usr_deco_01" : "",
  );
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [cvModalOpen, setCvModalOpen] = useState(false);

  // State form keputusan HR per kandidat
  const [decisionStageMap, setDecisionStageMap] = useState<Record<string, ApplicationStage>>({});
  const [decisionNoteMap, setDecisionNoteMap] = useState<Record<string, string>>({});

  const { data: liveJobs, isLoading: loadingLiveJobs } = useQuery({
    queryKey: ["employer-jobs"],
    queryFn: fetchMyJobsApi,
    enabled: !IS_MOCK_MODE,
  });

  const jobOptions = useMemo(() => {
    if (!IS_MOCK_MODE) {
      return (liveJobs ?? []).map((j) => ({ id: j.id, label: j.title }));
    }
    const base = [
      { id: "job_ggl_101", label: "Software Engineer (Backend)" },
      { id: "job_ggl_102", label: "Cloud Infrastructure Engineer" },
      { id: "job_ggl_103", label: "Data Platform Engineer" },
    ];
    if (
      employerJobDraft.status === "open" &&
      !base.some((j) => j.label === employerJobDraft.title)
    ) {
      base.unshift({ id: employerJobDraft.id, label: employerJobDraft.title });
    }
    return base;
  }, [liveJobs, employerJobDraft.id, employerJobDraft.status, employerJobDraft.title]);

  const effectiveJobId = useMemo(() => {
    if (IS_MOCK_MODE) return selectedJobId || "job_ggl_101";
    if (selectedJobId && jobOptions.some((j) => j.id === selectedJobId)) {
      return selectedJobId;
    }
    return jobOptions[0]?.id ?? "";
  }, [selectedJobId, jobOptions]);

  const { data: remoteCandidates, isLoading: loadingCandidates } = useQuery({
    queryKey: ["employer-candidates", effectiveJobId],
    queryFn: () => fetchJobCandidatesApi(effectiveJobId),
    enabled: !IS_MOCK_MODE && isValidUuid(effectiveJobId),
  });

  const candidates = useMemo(
    () => (IS_MOCK_MODE ? mockCandidates : (remoteCandidates ?? [])),
    [mockCandidates, remoteCandidates],
  );

  const hrPipelineSummary = useMemo(() => {
    if (IS_MOCK_MODE) return mockPipelineSummary;
    return {
      total: candidates.length,
      screening: candidates.filter((c) => c.stage === "screening").length,
      interview: candidates.filter((c) => c.stage === "interview").length,
      submitted: candidates.filter((c) => c.stage === "submitted").length,
    };
  }, [mockPipelineSummary, candidates]);

  const checkoutClaimVerified = useMemo(
    () =>
      IS_MOCK_MODE &&
      mockCvClaims.find((c) => c.id === "clm_deco_03")?.status === "VERIFIED_CREDENTIAL",
    [mockCvClaims],
  );

  const filteredCandidates = useMemo(() => {
    const base =
      pipelineTab === "all"
        ? candidates
        : candidates.filter((c) => c.stage === pipelineTab);
    return [...base].sort((a, b) =>
      sortDesc ? b.fitScore - a.fitScore : a.fitScore - b.fitScore,
    );
  }, [candidates, pipelineTab, sortDesc]);

  const baseSelectedCandidate: MockHrCandidateDetail | null = useMemo(() => {
    const inFiltered = filteredCandidates.find((c) => c.id === selectedCandidateId);
    return inFiltered ?? filteredCandidates[0] ?? candidates[0] ?? null;
  }, [filteredCandidates, selectedCandidateId, candidates]);

  const { data: remoteCandidateDetail } = useQuery({
    queryKey: ["employer-candidate-detail", effectiveJobId, baseSelectedCandidate?.id],
    queryFn: () =>
      fetchJobCandidateDetailApi(
        effectiveJobId,
        baseSelectedCandidate!.id,
        baseSelectedCandidate?.name,
      ),
    enabled:
      !IS_MOCK_MODE &&
      isValidUuid(effectiveJobId) &&
      Boolean(baseSelectedCandidate?.id && isValidUuid(baseSelectedCandidate.id)),
  });

  const selectedCandidate: MockHrCandidateDetail | null = useMemo(() => {
    if (!baseSelectedCandidate) return null;
    if (IS_MOCK_MODE || !remoteCandidateDetail) return baseSelectedCandidate;
    return {
      ...baseSelectedCandidate,
      ...remoteCandidateDetail,
      stage: baseSelectedCandidate.stage,
      applicationId: baseSelectedCandidate.applicationId,
    };
  }, [baseSelectedCandidate, remoteCandidateDetail]);

  const { data: remoteComparedCandidates } = useQuery({
    queryKey: ["employer-candidates-compare", effectiveJobId, checkedIds],
    queryFn: () => compareJobCandidatesApi(effectiveJobId, checkedIds),
    enabled:
      !IS_MOCK_MODE &&
      compareOpen &&
      isValidUuid(effectiveJobId) &&
      checkedIds.length >= 2,
  });

  const currentDecisionStage: ApplicationStage = selectedCandidate
    ? (decisionStageMap[selectedCandidate.id] ??
      (selectedCandidate.stage === "screening" ? "interview" : selectedCandidate.stage))
    : "interview";

  const currentDecisionNote: string = selectedCandidate
    ? (decisionNoteMap[selectedCandidate.id] ?? selectedCandidate.defaultHrNote)
    : "";

  const decisionMutation = useMutation({
    mutationFn: updateApplicantStatusApi,
    onSuccess: (_data, vars) => {
      const cand = candidates.find((c) => c.id === vars.candidateId);
      const label = STAGE_BADGE[vars.status].label;
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["employer-candidates", effectiveJobId] });
      }
      toast.success(`Keputusan HR disimpan (${label})`, {
        description: `Status ${cand?.name ?? "kandidat"} diperbarui dan tercatat di riwayat audit.`,
      });
    },
    onError: () => {
      toast.error("Gagal menyimpan keputusan HR");
    },
  });

  const rematchMutation = useMutation({
    mutationFn: rematchCandidateApi,
    onSuccess: (_data, vars) => {
      const cand = candidates.find((c) => c.id === vars.candidateId);
      if (!IS_MOCK_MODE) {
        void queryClient.invalidateQueries({ queryKey: ["employer-candidates", effectiveJobId] });
        void queryClient.invalidateQueries({
          queryKey: ["employer-candidate-detail", effectiveJobId, vars.candidateId],
        });
      }
      toast.success(`Rematch ${cand?.name ?? "kandidat"} selesai`, {
        description: "Skor kriteria dan cakupan bukti terbaru telah diperbarui.",
      });
    },
    onError: () => {
      toast.error("Gagal menjalankan rematch kandidat");
    },
  });

  const headerConfig = useMemo(
    () => ({
      title: "",
      customCanvas: true,
      leftSlot: (
        <div className="flex items-center gap-3">
          {jobOptions.length > 0 ? (
            <Select value={effectiveJobId} onValueChange={setSelectedJobId}>
              <SelectTrigger
                aria-label="Pilih lowongan aktif"
                className="h-8 w-64 gap-2 border-border bg-card text-[13px] font-semibold text-foreground"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Briefcase className="size-3.5 shrink-0 text-slate-500" strokeWidth={1.5} aria-hidden />
                  <span className="truncate">
                    <SelectValue placeholder="Pilih lowongan" />
                  </span>
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {jobOptions.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : (
            <span className="text-sm font-semibold text-slate-900">Skor Kandidat</span>
          )}

          <span aria-hidden="true" className="hidden h-4 w-px shrink-0 bg-slate-200/90 md:inline-block" />

          <div
            role="tablist"
            aria-label="Filter tahap pelamar"
            className="hidden items-center gap-1 md:flex"
          >
            {(
              [
                { id: "all" as const, label: "Semua", count: hrPipelineSummary.total },
                { id: "screening" as const, label: "Screening", count: hrPipelineSummary.screening },
                { id: "interview" as const, label: "Wawancara", count: hrPipelineSummary.interview },
                { id: "submitted" as const, label: "Terkirim", count: hrPipelineSummary.submitted },
              ]
            ).map((tab) => {
              const isActive = pipelineTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setPipelineTab(tab.id)}
                  className={cn(
                    "inline-flex h-8 items-center justify-center gap-1 rounded-full px-3 text-[13px] leading-none font-medium whitespace-nowrap transition-colors",
                    isActive
                      ? "bg-[#0F172A] text-white"
                      : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "font-sans text-xs tabular-nums",
                      isActive ? "text-slate-300" : "text-slate-500",
                    )}
                  >
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ),
      rightSlot: (
        <span className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:inline-flex">
          <UserCheck className="size-3.5" strokeWidth={1.5} aria-hidden />
          Keputusan akhir selalu oleh HR • Tanpa tolak otomatis
        </span>
      ),
    }),
    [effectiveJobId, jobOptions, pipelineTab, hrPipelineSummary],
  );

  useAppShellHeader(headerConfig);

  function toggleCompareCheck(id: string) {
    setCheckedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 3) {
        toast.warning("Maksimal 3 kandidat untuk dibandingkan sekaligus");
        return prev;
      }
      return [...prev, id];
    });
  }

  const comparedCandidates = useMemo(() => {
    if (!IS_MOCK_MODE && remoteComparedCandidates && remoteComparedCandidates.length > 0) {
      return remoteComparedCandidates;
    }
    return candidates.filter((c) => checkedIds.includes(c.id));
  }, [remoteComparedCandidates, candidates, checkedIds]);

  function handleSaveDecision() {
    if (!selectedCandidate) return;
    decisionMutation.mutate({
      applicationId: selectedCandidate.applicationId,
      candidateId: selectedCandidate.id,
      status: currentDecisionStage,
      note: currentDecisionNote,
    });
  }

  const effectiveMissingCount =
    IS_MOCK_MODE && selectedCandidate?.id === "usr_deco_01" && checkoutClaimVerified
      ? 0
      : (selectedCandidate?.missingInfoCount ?? 0);

  if (!IS_MOCK_MODE && !loadingLiveJobs && jobOptions.length === 0) {
    return (
      <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
        <div className="flex min-h-[calc(100vh-96px)] w-full flex-col items-center justify-center gap-4 rounded-2xl bg-[#F4F6F9] p-6 text-center xl:p-8">
          <div className="flex size-12 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-500">
            <Briefcase className="size-5" strokeWidth={1.5} aria-hidden />
          </div>
          <div className="flex max-w-md flex-col gap-1">
            <h2 className="text-base font-semibold text-slate-900">
              Belum ada lowongan perusahaan
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">
              Buat dan publikasikan lowongan terlebih dahulu untuk mulai menerima dan menilai
              kandidat.
            </p>
          </div>
          <Button asChild variant="default" size="sm">
            <Link to="/hr/jobs/new">
              <Plus data-icon="inline-start" strokeWidth={1.5} />
              Buat Lowongan Baru
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      {/* Satu Kanvas Abu-Abu Penuh (identik dengan /hr/company & /hr/jobs/new) */}
      <div className="min-h-[calc(100vh-96px)] w-full rounded-2xl bg-[#F4F6F9] p-6 xl:p-8">
        <div className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[310px_minmax(0,1fr)]">
          {/* KOLOM KIRI — Kartu Peringkat Kandidat */}
          <section
            aria-label="Peringkat kandidat"
            className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-1">
              <h2 className="text-sm font-semibold text-foreground">Peringkat Kandidat</h2>
              <button
                type="button"
                onClick={() => setSortDesc((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-text-secondary transition-colors hover:bg-muted hover:text-foreground"
              >
                <ArrowDownUp className="size-3" strokeWidth={1.5} aria-hidden />
                {sortDesc ? "Skor ↓" : "Skor ↑"}
              </button>
            </div>

            {checkedIds.length > 0 ? (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-primary-border bg-primary-soft/60 px-3 py-2 text-xs">
                <span className="font-medium text-primary">
                  {checkedIds.length} kandidat dipilih
                </span>
                <Button
                  type="button"
                  variant="ai"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  disabled={checkedIds.length < 2}
                  onClick={() => setCompareOpen(true)}
                >
                  <GitCompareArrows data-icon="inline-start" strokeWidth={1.5} />
                  Bandingkan ({checkedIds.length})
                </Button>
              </div>
            ) : (
              <div className="px-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 w-full text-xs"
                  disabled
                >
                  <GitCompareArrows data-icon="inline-start" strokeWidth={1.5} />
                  Bandingkan (0) — Centang 2–3 kandidat
                </Button>
              </div>
            )}

            <div className="space-y-1 p-1 pt-2">
              {loadingCandidates && !IS_MOCK_MODE ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Memuat daftar kandidat…
                </p>
              ) : filteredCandidates.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Belum ada kandidat pada tahap ini.
                </p>
              ) : (
                filteredCandidates.map((cand) => {
                  const isSelected = selectedCandidate?.id === cand.id;
                  const isChecked = checkedIds.includes(cand.id);
                  const missingForRow =
                    cand.id === "usr_deco_01" && checkoutClaimVerified
                      ? 0
                      : cand.missingInfoCount;

                  return (
                    <div
                      key={cand.id}
                      className={cn(
                        "relative flex cursor-pointer items-start gap-2.5 rounded-xl border py-3 pr-3 pl-4 transition-colors duration-150",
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
                      <Checkbox
                        aria-label={`Pilih ${cand.name} untuk dibandingkan`}
                        checked={isChecked}
                        onCheckedChange={() => toggleCompareCheck(cand.id)}
                        className="mt-1"
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedCandidateId(cand.id)}
                        className="flex min-w-0 flex-1 flex-col gap-1 text-left"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {cand.name}
                          </span>
                          <span className="shrink-0 font-sans text-sm font-bold text-foreground tabular-nums">
                            {cand.fitScore}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CandidateStageBadge stage={cand.stage} size="sm" />
                          <span className="font-sans text-[11px] text-text-secondary tabular-nums">
                            Cakupan {cand.coveragePercent}%
                          </span>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {cand.mandatoryStatus === "not_met"
                            ? "1 syarat gagal"
                            : missingForRow > 0
                              ? `${missingForRow} info kosong`
                              : "Syarat terpenuhi"}
                        </span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <Separator />

            <p className="px-1 pt-1 text-xs text-muted-foreground">
              Menampilkan {filteredCandidates.length} dari {hrPipelineSummary.total} pelamar
            </p>
          </section>

          {/* KOLOM KANAN — Scorecard Detail & Tindakan HR */}
          {selectedCandidate ? (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selectedCandidate.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="flex min-w-0 flex-col gap-5"
              >
                {/* KARTU 1 — Header Kandidat & Tindakan HR */}
                <section
                  aria-label="Ringkasan kandidat dan tindakan HR"
                  className="flex flex-col gap-5 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-2xl leading-tight font-bold tracking-tight text-foreground">
                          {selectedCandidate.name}
                        </h2>
                        <CandidateStageBadge stage={selectedCandidate.stage} />
                      </div>
                      <p className="text-xs text-text-secondary">
                        {selectedCandidate.education} •{" "}
                        <span className="font-mono text-foreground">
                          {selectedCandidate.cvFileName}
                        </span>{" "}
                        • {selectedCandidate.appliedDateLabel}
                      </p>
                      <div className="pt-1">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => setCvModalOpen(true)}
                        >
                          <FileText data-icon="inline-start" strokeWidth={1.5} />
                          Lihat CV &amp; Surat
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-5">
                      <div className="flex flex-col items-end">
                        <div className="flex items-baseline gap-0.5 font-mono tabular-nums">
                          <span className="text-2xl font-bold text-foreground">
                            {selectedCandidate.fitScore}
                          </span>
                          <span className="text-xs text-muted-foreground">/100</span>
                        </div>
                        <span className="text-xs text-text-secondary">Skor Kecocokan</span>
                      </div>

                      <div className="flex flex-col items-end border-l border-border pl-5">
                        <span className="font-mono text-2xl font-bold text-foreground tabular-nums">
                          {selectedCandidate.coveragePercent}%
                        </span>
                        <span className="text-xs text-text-secondary">Cakupan Data</span>
                      </div>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-8 text-xs"
                        disabled={rematchMutation.isPending || (!IS_MOCK_MODE && !isValidUuid(effectiveJobId))}
                        onClick={() =>
                          rematchMutation.mutate({
                            jobId: effectiveJobId,
                            candidateId: selectedCandidate.id,
                          })
                        }
                      >
                        <RefreshCw
                          data-icon="inline-start"
                          strokeWidth={1.5}
                          className={rematchMutation.isPending ? "animate-spin" : undefined}
                        />
                        {rematchMutation.isPending ? "Rematch…" : "Rematch"}
                      </Button>
                    </div>
                  </div>

                  <Separator />

                  {/* Baris Tindakan HR */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                    <span className="shrink-0 text-xs font-semibold text-text-secondary">
                      Tindakan HR
                    </span>

                    <div className="grid flex-1 grid-cols-1 gap-2.5 sm:grid-cols-[220px_minmax(0,1fr)_auto]">
                      <Select
                        value={currentDecisionStage}
                        onValueChange={(val) =>
                          setDecisionStageMap((prev) => ({
                            ...prev,
                            [selectedCandidate.id]: val as ApplicationStage,
                          }))
                        }
                      >
                        <SelectTrigger aria-label="Pilih transisi status kandidat">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="interview">Lanjut ke: Tahap Interview</SelectItem>
                            <SelectItem value="screening">Tetap di: Screening</SelectItem>
                            <SelectItem value="accepted">Tandai Diterima</SelectItem>
                            <SelectItem value="rejected">Tolak dengan Catatan</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>

                      <Input
                        value={currentDecisionNote}
                        onChange={(e) =>
                          setDecisionNoteMap((prev) => ({
                            ...prev,
                            [selectedCandidate.id]: e.target.value,
                          }))
                        }
                        placeholder="Tambahkan catatan keputusan HR yang transparan…"
                        aria-label="Catatan keputusan HR"
                      />

                      <Button
                        type="button"
                        variant="default"
                        disabled={decisionMutation.isPending}
                        onClick={handleSaveDecision}
                      >
                        {decisionMutation.isPending ? "Menyimpan…" : "Simpan Keputusan"}
                      </Button>
                    </div>
                  </div>
                </section>

                {/* KARTU 2 — Rincian Kriteria & Bukti CV (@tanstack/react-table) */}
                <section
                  aria-label="Rincian kriteria dan bukti CV"
                  className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-base font-semibold text-foreground">
                        Rincian Kriteria &amp; Bukti CV
                      </h3>
                      <Badge variant="info" size="sm">
                        <Sparkles /> Evaluasi Berbantuan AI
                      </Badge>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Total bobot 100% • Data kosong tidak dihitung sebagai 0
                    </span>
                  </div>

                  <CandidateCriteriaTable
                    criteria={selectedCandidate.criteriaScores}
                    checkoutClaimVerified={
                      selectedCandidate.id === "usr_deco_01" && checkoutClaimVerified
                    }
                  />
                </section>

                {/* BARIS BAWAH — 2 Kartu Sejajar */}
                <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.2fr_0.8fr]">
                  {/* Kiri: Informasi Belum Tersedia — Rekomendasi Wawancara */}
                  {effectiveMissingCount > 0 ||
                  selectedCandidate.interviewRecommendations.length > 0 ? (
                    <section
                      aria-label="Rekomendasi wawancara"
                      className="flex h-fit w-full flex-col gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/60 p-5"
                    >
                      <div className="flex items-center gap-2 text-amber-800">
                        <AlertCircle className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                        <h3 className="text-sm font-semibold">
                          Informasi Belum Tersedia — Rekomendasi Wawancara
                        </h3>
                      </div>
                      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-xs leading-relaxed text-amber-950/90">
                        {selectedCandidate.interviewRecommendations.map((rec) => (
                          <li key={rec}>{rec}</li>
                        ))}
                      </ul>
                    </section>
                  ) : (
                    <section
                      aria-label="Kelengkapan bukti kandidat"
                      className="flex h-fit w-full flex-col gap-2 rounded-2xl border border-success-border bg-success-bg/60 p-5"
                    >
                      <div className="flex items-center gap-2 text-success-text">
                        <BadgeCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                        <h3 className="text-sm font-semibold">Semua informasi utama tersedia</h3>
                      </div>
                      <p className="text-xs leading-relaxed text-text-secondary">
                        Seluruh kriteria penilaian berbobot memiliki bukti CV yang jelas dan siap
                        untuk evaluasi wawancara teknis.
                      </p>
                    </section>
                  )}

                  {/* Kanan: Riwayat Status Lamaran */}
                  <section
                    aria-label="Riwayat status lamaran"
                    className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
                  >
                    <h3 className="text-sm font-semibold text-foreground">
                      Riwayat Status Lamaran
                    </h3>

                    <ol className="flex flex-col gap-2.5">
                      {selectedCandidate.history.map((item) => {
                        const dotColor =
                          item.status === "rejected"
                            ? "bg-destructive"
                            : item.status === "accepted" || item.status === "screening"
                              ? "bg-emerald-600"
                              : item.status === "interview"
                                ? "bg-amber-500"
                                : "bg-[#1D4ED8]";
                        return (
                          <li key={item.id} className="flex items-start gap-2.5 text-xs">
                            <span
                              aria-hidden
                              className={cn("mt-1.5 size-2 shrink-0 rounded-full", dotColor)}
                            />
                            <div className="flex min-w-0 flex-col gap-0.5">
                              <span className="font-medium text-foreground">
                                {STAGE_BADGE[item.status].label} —{" "}
                                <span className="font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                                  {item.timeLabel}
                                </span>{" "}
                                • {item.actor}
                              </span>
                              {item.note ? (
                                <span className="text-[11px] text-text-secondary">
                                  &ldquo;{item.note}&rdquo;
                                </span>
                              ) : null}
                            </div>
                          </li>
                        );
                      })}
                    </ol>

                    <p className="mt-auto border-t border-slate-100 pt-2.5 font-mono text-[11px] text-muted-foreground">
                      {selectedCandidate.evaluatedAtLabel}
                    </p>
                  </section>
                </div>
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-xs">
              <p className="text-sm font-semibold text-slate-900">Belum ada kandidat dipilih</p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Kandidat yang melamar pada lowongan ini akan tampil di daftar sebelah kiri beserta
                skor kecocokan dan bukti CV-nya.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Modal Perbandingan Kandidat (Recharts) */}
      <CandidateCompareModal
        open={compareOpen}
        onOpenChange={setCompareOpen}
        candidates={comparedCandidates}
        onSelectCandidate={(id) => setSelectedCandidateId(id)}
      />

      {/* Modal Lihat CV & Surat Lamaran (T-UI-11) */}
      {selectedCandidate ? (
        <CandidateCvModal
          open={cvModalOpen}
          onOpenChange={setCvModalOpen}
          candidate={selectedCandidate}
          claims={IS_MOCK_MODE ? mockCvClaims : []}
        />
      ) : null}
    </div>
  );
}
