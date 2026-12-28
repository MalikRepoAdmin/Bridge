import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CheckCircle2, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  Skeleton,
  cn,
} from "@bridge/ui";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { JobCard } from "@/features/jobs/job-card";
import { RiskAuditPanel } from "@/features/jobs/risk-audit-panel";
import { useJobsDiscovery } from "@/features/jobs/use-jobs-discovery";
import { useMockStore, type DiscoveryJob } from "@/mocks/mockStore";

type JobTab = "recommended" | "saved" | "dismissed";
type SortOption = "fit" | "risk" | "newest";
type FilterChip = "all" | "full_time" | "internship" | "remote" | "jakarta";

const FILTER_CHIPS: { value: FilterChip; label: string }[] = [
  { value: "all", label: "Semua" },
  { value: "full_time", label: "Full-time" },
  { value: "internship", label: "Internship" },
  { value: "remote", label: "Remote" },
  { value: "jakarta", label: "Jakarta" },
];

export function SeekerJobsPage() {
  const { jobs, isLoading } = useJobsDiscovery();
  const toggleSaveJob = useMockStore((s) => s.toggleSaveJob);
  const setJobDismissed = useMockStore((s) => s.setJobDismissed);

  const [activeTab, setActiveTab] = useState<JobTab>("recommended");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("fit");
  const [filterChip, setFilterChip] = useState<FilterChip>("all");
  const [lowRiskOnly, setLowRiskOnly] = useState(false);
  // Default terpilih saat pertama buka: CV Karya Digital — Fullstack Developer
  const [selectedJobId, setSelectedJobId] = useState<string>("job_kd_204");
  const [mobileAuditOpen, setMobileAuditOpen] = useState(false);

  const savedCount = useMemo(() => jobs.filter((j) => j.saved && !j.dismissed).length, [jobs]);
  const dismissedCount = useMemo(() => jobs.filter((j) => j.dismissed).length, [jobs]);

  const headerConfig = useMemo(
    () => ({
      title: "Lowongan",
      customCanvas: true,
      leftSlot: (
        <>
          <ChevronRight className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />
          <div role="tablist" aria-label="Status lowongan" className="flex items-center gap-1.5">
            {(
              [
                { id: "recommended" as const, label: "Rekomendasi", count: 0 },
                { id: "saved" as const, label: "Disimpan", count: savedCount },
                { id: "dismissed" as const, label: "Dilewati", count: dismissedCount },
              ]
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-foreground text-background"
                      : "text-text-secondary hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 ? (
                    <span
                      className={cn(
                        "font-mono text-[11px] tabular-nums",
                        isActive ? "text-slate-300" : "text-muted-foreground",
                      )}
                    >
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </>
      ),
      rightSlot: (
        <span className="hidden h-7 items-center gap-1.5 rounded-full border border-success-border bg-success-bg px-2.5 text-xs font-medium text-success-text sm:inline-flex">
          <CheckCircle2 className="size-3.5" strokeWidth={1.75} aria-hidden />
          CV Aktif
        </span>
      ),
    }),
    [activeTab, savedCount, dismissedCount],
  );

  useAppShellHeader(headerConfig);

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = jobs.filter((job) => {
      if (activeTab === "recommended" && job.dismissed) return false;
      if (activeTab === "saved" && (!job.saved || job.dismissed)) return false;
      if (activeTab === "dismissed" && !job.dismissed) return false;

      if (filterChip === "full_time" && job.job_type !== "full_time") return false;
      if (filterChip === "internship" && job.job_type !== "internship") return false;
      if (filterChip === "remote" && !job.is_remote) return false;
      if (filterChip === "jakarta" && !job.location.toLowerCase().includes("jakarta")) return false;

      if (lowRiskOnly && (job.riskScore === null || job.riskScore >= 40)) return false;

      if (q) {
        const haystack = [
          job.title,
          job.company,
          job.location,
          ...job.skillsMatched,
          ...job.skillsMissing,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "risk") {
        const ra = a.riskScore ?? 999;
        const rb = b.riskScore ?? 999;
        return ra - rb;
      }
      if (sortBy === "newest") {
        return a.daysPosted - b.daysPosted;
      }
      return b.fitScore - a.fitScore;
    });
  }, [jobs, activeTab, filterChip, lowRiskOnly, searchQuery, sortBy]);

  const selectedJob: DiscoveryJob | null = useMemo(() => {
    const inFiltered = filteredJobs.find((j) => j.id === selectedJobId);
    if (inFiltered) return inFiltered;
    return filteredJobs[0] ?? null;
  }, [filteredJobs, selectedJobId]);

  function resetFilters() {
    setSearchQuery("");
    setFilterChip("all");
    setLowRiskOnly(false);
    setSortBy("fit");
  }

  function handleSelectJob(job: DiscoveryJob) {
    setSelectedJobId(job.id);
    if (typeof window !== "undefined" && window.innerWidth < 1280) {
      setMobileAuditOpen(true);
    }
  }

  function handleDismiss(job: DiscoveryJob) {
    setJobDismissed(job.id, true);
    setMobileAuditOpen(false);
    toast.warning(`${job.company} ditandai & dilewati`, {
      description: "Lowongan dipindahkan ke tab Dilewati.",
      action: {
        label: "Urungkan",
        onClick: () => {
          setJobDismissed(job.id, false);
          setSelectedJobId(job.id);
        },
      },
    });
  }

  function handleRestore(job: DiscoveryJob) {
    setJobDismissed(job.id, false);
    setActiveTab("recommended");
    setSelectedJobId(job.id);
    toast.success(`${job.company} dipulihkan ke Rekomendasi`);
  }

  function handleToggleSave(job: DiscoveryJob) {
    const isNowSaved = toggleSaveJob(job.id);
    if (isNowSaved) {
      toast.success(`${job.title} disimpan`, {
        description: "Lihat kapan saja di tab Disimpan.",
      });
    } else {
      toast("Dihapus dari daftar Disimpan");
    }
  }

  const hasActiveFilter = Boolean(searchQuery.trim()) || filterChip !== "all" || lowRiskOnly;

  return (
    <div className="mx-auto grid w-full max-w-[1360px] grid-cols-1 items-start gap-7 bg-card px-6 pt-1 pb-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      {/* Kolom Kiri: SATU-SATUNYA wadah abu-abu membulat (#F4F6F9), tanpa border luar */}
      <section
        aria-label="Daftar lowongan"
        className="min-h-[calc(100svh-88px)] rounded-2xl border-0 bg-[#F4F6F9] p-4 lg:p-5"
      >
        {/* Bar Pencarian & Filter Kompak */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.5}
                aria-hidden
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari posisi, perusahaan, atau skill (Node.js, Backend)…"
                className="h-9 bg-card pl-9 text-sm"
                aria-label="Cari lowongan"
              />
            </div>

            <div className="flex items-center gap-2">
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
                <SelectTrigger className="h-9 w-full bg-card text-xs sm:w-44" aria-label="Urutkan lowongan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="fit">Kecocokan Tertinggi</SelectItem>
                    <SelectItem value="risk">Risiko Terendah</SelectItem>
                    <SelectItem value="newest">Terbaru</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_CHIPS.map((chip) => {
              const active = filterChip === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => setFilterChip(chip.value)}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card text-text-secondary hover:border-border-strong hover:text-foreground",
                  )}
                >
                  {chip.label}
                </button>
              );
            })}

            <button
              type="button"
              aria-pressed={lowRiskOnly}
              onClick={() => setLowRiskOnly((v) => !v)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                lowRiskOnly
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-primary-border bg-primary-soft text-primary hover:bg-blue-100/70",
              )}
            >
              <Check className="size-3.5" strokeWidth={1.75} aria-hidden />
              Hanya Risiko Rendah
            </button>

            <span className="ml-auto hidden font-mono text-[11px] text-muted-foreground tabular-nums sm:inline">
              {filteredJobs.length} lowongan
            </span>
          </div>
        </div>

        {/* Daftar Kartu Lowongan */}
        {isLoading ? (
          <div className="mt-4 flex flex-col gap-3.5">
            <Skeleton className="h-44 w-full rounded-xl" />
            <Skeleton className="h-44 w-full rounded-xl" />
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
            <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
              <SlidersHorizontal className="size-4" strokeWidth={1.5} aria-hidden />
            </div>
            <div className="flex max-w-sm flex-col gap-1">
              <p className="text-sm font-semibold text-foreground">
                {activeTab === "saved"
                  ? "Belum ada lowongan disimpan"
                  : activeTab === "dismissed"
                    ? "Belum ada lowongan dilewati"
                    : "Tidak ada lowongan yang sesuai filter"}
              </p>
              <p className="text-xs text-text-secondary">
                {hasActiveFilter
                  ? "Ubah kata kunci pencarian atau atur ulang filter untuk melihat lowongan lainnya."
                  : activeTab === "saved"
                    ? "Klik Simpan Lowongan pada panel audit untuk menyimpannya di sini."
                    : "Lowongan yang Anda tandai & lewati akan muncul di daftar ini."}
              </p>
            </div>
            {hasActiveFilter ? (
              <Button variant="secondary" size="sm" onClick={resetFilters}>
                Reset Filter
              </Button>
            ) : activeTab !== "recommended" ? (
              <Button variant="secondary" size="sm" onClick={() => setActiveTab("recommended")}>
                Lihat Rekomendasi
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3.5">
            {filteredJobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                selected={selectedJob?.id === job.id}
                onSelect={() => handleSelectJob(job)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Kolom Kanan Desktop (xl+): Panel Audit Risiko penuh hingga dasar viewport */}
      <aside
        aria-label="Panel audit risiko lowongan"
        className="hidden xl:sticky xl:top-[68px] xl:flex xl:h-[calc(100vh-80px)] xl:flex-col xl:border-0 xl:bg-card xl:px-4 xl:pt-2 xl:shadow-none"
      >
        {selectedJob ? (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={selectedJob.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="flex min-h-0 flex-1 flex-col"
            >
              <RiskAuditPanel
                job={selectedJob}
                onDismiss={handleDismiss}
                onRestore={handleRestore}
                onToggleSave={handleToggleSave}
              />
            </motion.div>
          </AnimatePresence>
        ) : (
          <div className="flex h-full items-center justify-center text-center text-xs text-muted-foreground">
            Pilih satu lowongan untuk melihat rincian audit risiko dan kecocokan skill.
          </div>
        )}
      </aside>

      {/* Panel Audit Risiko Mobile / Tablet (< xl) di dalam Sheet Kanan */}
      <Sheet open={mobileAuditOpen && Boolean(selectedJob)} onOpenChange={setMobileAuditOpen}>
        <SheetContent side="right" className="flex w-full max-w-md flex-col p-5">
          <SheetTitle className="sr-only">Audit Risiko Lowongan</SheetTitle>
          <SheetDescription className="sr-only">
            Rincian skor risiko ghost-job, sinyal terdeteksi, dan kecocokan profil.
          </SheetDescription>
          {selectedJob ? (
            <div className="flex min-h-0 flex-1 flex-col pt-4">
              <RiskAuditPanel
                job={selectedJob}
                onDismiss={handleDismiss}
                onRestore={handleRestore}
                onToggleSave={handleToggleSave}
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
