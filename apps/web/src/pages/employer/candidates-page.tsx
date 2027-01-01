import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownUp,
  BadgeCheck,
  CalendarClock,
  Clock,
  FileText,
  GitCompareArrows,
  RefreshCw,
  Send,
  Sparkles,
  UserCheck,
  XCircle,
} from "lucide-react";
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
import {
  fetchEmployerJobOptionsApi,
  fetchJobCandidatesApi,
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

function GoogleMiniMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden>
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

export function EmployerCandidatesPage() {
  const mockCandidates = useMockStore((s) => s.hrCandidates);
  const hrPipelineSummary = useMockStore((s) => s.hrPipelineSummary);
  const employerJobDraft = useMockStore((s) => s.employerJobDraft);
  const cvClaims = useMockStore((s) => s.cvClaims);

  const [selectedJobId, setSelectedJobId] = useState(IS_MOCK_MODE ? "job_ggl_101" : "");
  const [pipelineTab, setPipelineTab] = useState<PipelineFilter>("all");
  const [sortDesc, setSortDesc] = useState(true);
  const [selectedCandidateId, setSelectedCandidateId] = useState("usr_deco_01");
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [cvModalOpen, setCvModalOpen] = useState(false);

  // State form keputusan HR per kandidat
  const [decisionStageMap, setDecisionStageMap] = useState<Record<string, ApplicationStage>>({});
  const [decisionNoteMap, setDecisionNoteMap] = useState<Record<string, string>>({});

  const employerJobsQuery = useQuery({
    queryKey: ["employer-job-options"],
    queryFn: fetchEmployerJobOptionsApi,
    enabled: !IS_MOCK_MODE,
  });
  const candidatesQuery = useQuery({
    queryKey: ["employer-candidates", selectedJobId],
    queryFn: () => fetchJobCandidatesApi(selectedJobId),
    enabled: !IS_MOCK_MODE && Boolean(selectedJobId),
  });

  const candidates = mockCandidates;

  const checkoutClaimVerified = useMemo(
    () =>
      cvClaims.find((c) => c.id === "clm_deco_03")?.status === "VERIFIED_CREDENTIAL",
    [cvClaims],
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

  const selectedCandidate: MockHrCandidateDetail | null = useMemo(() => {
    const inFiltered = filteredCandidates.find((c) => c.id === selectedCandidateId);
    return inFiltered ?? filteredCandidates[0] ?? candidates[0] ?? null;
  }, [filteredCandidates, selectedCandidateId, candidates]);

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
      toast.success(`Keputusan HR disimpan (${label})`, {
        description:
          vars.candidateId === "usr_deco_01"
            ? `Status ${cand?.name} diperbarui & disinkronkan ke halaman Lamaran Saya.`
            : `Status ${cand?.name} diperbarui dan tercatat di riwayat audit.`,
      });
    },
    onError: (error) => {
      toast.error("Gagal menyimpan keputusan HR", { description: error instanceof Error ? error.message : "Kesalahan tidak diketahui." });
    },
  });

  const rematchMutation = useMutation({
    mutationFn: rematchCandidateApi,
    onSuccess: (_data, vars) => {
      const cand = candidates.find((c) => c.id === vars.candidateId);
      toast.success(`Rematch ${cand?.name ?? "kandidat"} selesai`, {
        description: "Skor kriteria dan cakupan bukti terbaru telah diperbarui.",
      });
    },
    onError: (error) => {
      toast.error("Gagal menjalankan rematch kandidat", { description: error instanceof Error ? error.message : "Kesalahan tidak diketahui." });
    },
  });

  const jobOptions = useMemo(() => {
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
  }, [employerJobDraft.id, employerJobDraft.status, employerJobDraft.title]);

  const headerConfig = useMemo(
    () => ({
      title: "",
      customCanvas: true,
      leftSlot: (
        <div className="flex items-center gap-3">
          <Select value={selectedJobId} onValueChange={setSelectedJobId}>
            <SelectTrigger
              aria-label="Pilih lowongan aktif"
              className="h-9 w-64 gap-2 border-border bg-card text-sm font-semibold text-foreground"
            >
              <div className="flex min-w-0 items-center gap-2">
                <GoogleMiniMark />
                <span className="truncate">
                  <SelectValue />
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

          <div
            role="tablist"
            aria-label="Filter tahap pelamar"
            className="hidden items-center gap-1 md:flex"
          >
            {(
              [
                { id: "all" as const, label: "Semua", count: hrPipelineSummary.total },
                { id: "screening" as const, label: "Screening", count: hrPipelineSummary.screening },
                { id: "interview" as const, label: "Interview", count: hrPipelineSummary.interview },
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
                    "inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-foreground text-background"
                      : "text-text-secondary hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      isActive ? "text-slate-300" : "text-muted-foreground",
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
    [selectedJobId, jobOptions, pipelineTab, hrPipelineSummary],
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

  const comparedCandidates = useMemo(
    () => candidates.filter((c) => checkedIds.includes(c.id)),
    [candidates, checkedIds],
  );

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
    selectedCandidate?.id === "usr_deco_01" && checkoutClaimVerified
      ? 0
      : (selectedCandidate?.missingInfoCount ?? 0);

  if (!IS_MOCK_MODE) {
    const rankedCandidates = candidatesQuery.data ?? [];
    return (
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold">Peringkat Kandidat</h1>
          <p className="text-sm text-muted-foreground">
            Data berikut berasal dari hasil evaluasi backend. Detail lamaran, CV, riwayat status, dan keputusan HR belum tersedia pada response endpoint peringkat kandidat.
          </p>
        </header>
        {employerJobsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">Gagal memuat lowongan: {employerJobsQuery.error instanceof Error ? employerJobsQuery.error.message : "Kesalahan tidak diketahui."}</p>
        ) : employerJobsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Memuat lowongan…</p>
        ) : (
          <label className="flex max-w-xl flex-col gap-2 text-sm font-medium">
            Lowongan
            <select className="rounded-md border bg-background px-3 py-2" value={selectedJobId} onChange={(event) => setSelectedJobId(event.target.value)}>
              <option value="">Pilih lowongan</option>
              {(employerJobsQuery.data ?? []).map((job) => <option key={job.id} value={job.id}>{job.title} ({job.status})</option>)}
            </select>
          </label>
        )}
        {!selectedJobId ? <p className="text-sm text-muted-foreground">Pilih lowongan untuk memuat peringkat.</p> : candidatesQuery.isLoading ? <p className="text-sm text-muted-foreground">Memuat peringkat kandidat…</p> : candidatesQuery.isError ? <p role="alert" className="text-sm text-destructive">Gagal memuat peringkat: {candidatesQuery.error instanceof Error ? candidatesQuery.error.message : "Kesalahan tidak diketahui."}</p> : rankedCandidates.length === 0 ? <p className="rounded-lg border p-4 text-sm text-muted-foreground">Belum ada kandidat yang dapat ditampilkan untuk lowongan ini.</p> : (
          <ol className="flex flex-col gap-3">
            {rankedCandidates.map((candidate, index) => (
              <li key={candidate.seeker_id} className="rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">{candidate.full_name || "Nama tidak tersedia"}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Peringkat {index + 1} · Syarat wajib: {candidate.mandatory_status ?? "belum diketahui"}</p>
                  </div>
                  <div className="text-right text-sm tabular-nums">
                    <p>Skor: {candidate.scored && typeof candidate.total_score === "number" ? `${candidate.total_score}/100` : "belum tersedia"}</p>
                    <p>Cakupan: {typeof candidate.coverage !== "number" ? "belum tersedia" : `${candidate.coverage}%`}</p>
                  </div>
                </div>
                {candidate.summary ? <p className="mt-3 text-sm">{candidate.summary}</p> : null}
                {candidate.failure_reason ? <p className="mt-2 text-sm text-destructive">Evaluasi gagal: {candidate.failure_reason}</p> : null}
                {candidate.computed_at ? <p className="mt-3 text-xs text-muted-foreground">Dievaluasi {new Date(candidate.computed_at).toLocaleString("id-ID")}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </main>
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

            <div className="flex flex-col divide-y divide-border pt-1">
              {filteredCandidates.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  Tidak ada kandidat di tahap ini.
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
                        "flex items-start gap-2.5 rounded-lg px-2.5 py-3 transition-colors",
                        isSelected
                          ? "border-l-2 border-l-[#1D4ED8] bg-blue-50/60"
                          : "hover:bg-slate-50",
                      )}
                    >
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
                          <span className="shrink-0 font-mono text-sm font-bold text-foreground tabular-nums">
                            {cand.fitScore}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CandidateStageBadge stage={cand.stage} size="sm" />
                          <span className="font-mono text-[11px] text-text-secondary tabular-nums">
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
                        disabled={rematchMutation.isPending}
                        onClick={() =>
                          rematchMutation.mutate({
                            jobId: selectedJobId,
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
          ) : null}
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
          claims={cvClaims}
        />
      ) : null}
    </div>
  );
}
