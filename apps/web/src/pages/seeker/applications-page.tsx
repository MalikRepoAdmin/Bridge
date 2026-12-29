import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  ChevronRight,
  Clock,
  FileText,
  Info,
  Send,
  XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Separator,
  cn,
} from "@bridge/ui";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import { CompanyMark } from "@/features/jobs/company-mark";
import { fetchMyApplications } from "@/lib/api/seeker-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore, type ApplicationStage, type MockApplication } from "@/mocks/mockStore";

type FilterTab = "all" | ApplicationStage;

const STAGE_BADGE_CONFIG: Record<
  ApplicationStage,
  {
    label: string;
    detailLabel: string;
    variant: "info" | "success" | "destructive" | "warning" | "neutral";
    icon: typeof Send;
  }
> = {
  submitted: {
    label: "Terkirim",
    detailLabel: "Tahap Terkirim",
    variant: "neutral",
    icon: Send,
  },
  screening: {
    label: "Screening",
    detailLabel: "Tahap Screening",
    variant: "info",
    icon: Clock,
  },
  interview: {
    label: "Interview",
    detailLabel: "Tahap Interview",
    variant: "warning",
    icon: CalendarClock,
  },
  accepted: {
    label: "Diterima",
    detailLabel: "Diterima",
    variant: "success",
    icon: BadgeCheck,
  },
  rejected: {
    label: "Ditolak",
    detailLabel: "Ditolak",
    variant: "destructive",
    icon: XCircle,
  },
};

function StageBadge({
  stage,
  detailed = false,
  size = "sm",
}: {
  stage: ApplicationStage;
  detailed?: boolean;
  size?: "default" | "sm";
}) {
  const cfg = STAGE_BADGE_CONFIG[stage];
  const Icon = cfg.icon;
  return (
    <Badge variant={cfg.variant} size={size}>
      <Icon /> {detailed ? cfg.detailLabel : cfg.label}
    </Badge>
  );
}

const SELECTION_STEPS = [
  { id: "submitted", label: "1. Terkirim" },
  { id: "screening", label: "2. Screening" },
  { id: "interview", label: "3. Interview" },
  { id: "decision", label: "4. Keputusan" },
] as const;

function getStepIndex(status: ApplicationStage): number {
  if (status === "submitted") return 0;
  if (status === "screening") return 1;
  if (status === "interview") return 2;
  return 3;
}

function formatRupiah(amount: number): string {
  return `Rp ${new Intl.NumberFormat("id-ID").format(amount)} / bulan`;
}

export function SeekerApplicationsPage() {
  const mockApps = useMockStore((s) => s.applications);
  const cvClaims = useMockStore((s) => s.cvClaims);

  const { data: remoteApps } = useQuery({
    queryKey: ["seeker-applications"],
    queryFn: fetchMyApplications,
    enabled: !IS_MOCK_MODE,
  });

  const applications = useMemo(
    () => (IS_MOCK_MODE ? mockApps : (remoteApps ?? [])),
    [mockApps, remoteApps],
  );
  const unverifiedClaims = useMemo(
    () => cvClaims.filter((c) => c.status === "UNVERIFIED_CLAIM"),
    [cvClaims],
  );

  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [selectedId, setSelectedId] = useState<string>("");
  const [summaryOpen, setSummaryOpen] = useState(false);

  const counts = useMemo(() => {
    const map: Record<FilterTab, number> = {
      all: applications.length,
      submitted: 0,
      screening: 0,
      interview: 0,
      accepted: 0,
      rejected: 0,
    };
    for (const app of applications) {
      map[app.status] += 1;
    }
    return map;
  }, [applications]);

  const filteredApps = useMemo(() => {
    if (activeTab === "all") return applications;
    return applications.filter((a) => a.status === activeTab);
  }, [applications, activeTab]);

  const selectedApp: MockApplication | null = useMemo(() => {
    const found = filteredApps.find((a) => a.id === selectedId);
    return found ?? filteredApps[0] ?? null;
  }, [filteredApps, selectedId]);

  const headerConfig = useMemo(
    () => ({
      title: "Lamaran Saya",
      customCanvas: true,
      leftSlot: (
        <>
          <ChevronRight className="size-4 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          <div role="tablist" aria-label="Filter status lamaran" className="flex items-center gap-1">
            {(
              [
                { id: "all" as const, label: "Semua" },
                { id: "submitted" as const, label: "Terkirim" },
                { id: "screening" as const, label: "Screening" },
                { id: "interview" as const, label: "Interview" },
                { id: "accepted" as const, label: "Diterima" },
                { id: "rejected" as const, label: "Ditolak" },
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
                    ({counts[tab.id]})
                  </span>
                </button>
              );
            })}
          </div>
        </>
      ),
      rightSlot: <></>,
    }),
    [activeTab, counts],
  );

  useAppShellHeader(headerConfig);

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,760px)_minmax(0,1fr)]">
        {/* KOLOM KIRI — Daftar Lamaran */}
        <section
          aria-label="Daftar lamaran saya"
          className="min-w-0 rounded-2xl bg-[#F4F6F9] p-10"
        >
          <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3">
          {filteredApps.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
              <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
                <Archive className="size-4" strokeWidth={1.5} aria-hidden />
              </div>
              <p className="text-sm font-semibold text-foreground">
                Belum ada lamaran pada tahap ini
              </p>
              <p className="max-w-xs text-xs text-text-secondary">
                Pilih tab Semua untuk melihat seluruh riwayat lamaran atau cari lowongan baru.
              </p>
              <Button variant="secondary" size="sm" onClick={() => setActiveTab("all")}>
                Lihat Semua Lamaran
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredApps.map((app) => {
                const isSelected = selectedApp?.id === app.id;
                return (
                  <article
                    key={app.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedId(app.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(app.id);
                      }
                    }}
                    className={cn(
                      "flex cursor-pointer items-start gap-3.5 rounded-xl border bg-white p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      isSelected
                        ? "border-[#1D4ED8] ring-1 ring-[#1D4ED8]/20 shadow-xs"
                        : "border-slate-200/80 hover:border-border-strong",
                    )}
                  >
                    <CompanyMark brand={app.companyBrand} />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <div className="flex flex-col gap-0.5">
                        <h2 className="truncate text-sm font-semibold text-foreground">
                          {app.jobTitle}
                        </h2>
                        <p className="truncate text-xs text-text-secondary">
                          {app.company} • {app.location}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <StageBadge stage={app.status} size="sm" />
                        <span className="font-mono text-xs text-text-secondary tabular-nums">
                          Skor {app.fitScore}/100
                        </span>
                        <span className="text-xs text-muted-foreground">
                          • {app.appliedDateLabel}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <p className="px-1 pt-1 text-xs leading-relaxed text-slate-500">
            Tips: 1 lowongan berisiko tinggi (CV Karya Digital) berhasil Anda hindari sebelum
            melamar.
          </p>
          </div>
        </section>

        {/* KOLOM KANAN — Detail & Riwayat Lamaran */}
        <section
          aria-label="Detail dan riwayat lamaran"
          className="flex h-fit flex-col rounded-2xl border border-slate-200/80 bg-white p-6 xl:sticky xl:top-[76px]"
        >
          {selectedApp ? (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selectedApp.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-1 flex-col"
              >
                {/* Header Detail */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
                  <div className="flex min-w-0 items-start gap-3.5">
                    <CompanyMark brand={selectedApp.companyBrand} />
                    <div className="flex min-w-0 flex-col gap-1">
                      <h2 className="text-lg leading-snug font-bold tracking-tight text-foreground">
                        {selectedApp.jobTitle}
                      </h2>
                      <p className="text-xs text-text-secondary">
                        {selectedApp.company} • {selectedApp.location} •{" "}
                        <span className="font-mono text-foreground">{selectedApp.cvFileName}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <StageBadge stage={selectedApp.status} detailed />
                    <div className="flex items-baseline gap-0.5">
                      <span className="font-mono text-xl font-bold text-foreground tabular-nums">
                        {selectedApp.fitScore}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">
                        /100
                      </span>
                    </div>
                  </div>
                </div>

                {/* Stepper Tahapan Seleksi (4 segmen horizontal) */}
                <div className="flex flex-col gap-2.5 border-b border-border py-5">
                  <h3 className="text-xs font-semibold text-foreground">Tahapan Seleksi</h3>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {SELECTION_STEPS.map((step, idx) => {
                      const activeIdx = getStepIndex(selectedApp.status);
                      const isRejected = selectedApp.status === "rejected";
                      const isAccepted = selectedApp.status === "accepted";
                      const isCompleted =
                        (isAccepted && idx <= 3) || (!isRejected && idx < activeIdx);
                      const isActive = !isAccepted && idx === activeIdx;

                      const barClass = isRejected && idx === 3
                        ? "bg-destructive"
                        : isCompleted
                          ? "bg-success"
                          : isActive
                            ? "bg-[#1D4ED8]"
                            : "bg-slate-200";

                      const textClass = isRejected && idx === 3
                        ? "font-semibold text-destructive-text"
                        : isCompleted
                          ? "font-medium text-success-text"
                          : isActive
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground";

                      return (
                        <div key={step.id} className="flex flex-col gap-1.5">
                          <div className={cn("h-1.5 w-full rounded-full", barClass)} />
                          <span className={cn("text-xs", textClass)}>
                            {isRejected && idx === 3 ? "4. Ditolak" : step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Riwayat Status & Catatan HR */}
                <div className="flex flex-col gap-3.5 py-5">
                  <h3 className="text-sm font-semibold text-foreground">
                    Riwayat Status &amp; Catatan HR
                  </h3>

                  <ol className="flex flex-col gap-4">
                    {selectedApp.history.map((entry, idx) => {
                      const isLatest = idx === 0;
                      const dotClass =
                        entry.status === "rejected"
                          ? "bg-destructive"
                          : entry.status === "accepted" || entry.status === "submitted"
                            ? "bg-success"
                            : "bg-[#1D4ED8]";

                      return (
                        <li key={entry.id} className="relative flex items-start gap-3">
                          {idx < selectedApp.history.length - 1 ? (
                            <span
                              aria-hidden
                              className="absolute top-4 left-[5px] h-[calc(100%+12px)] w-px bg-border"
                            />
                          ) : null}
                          <span
                            aria-hidden
                            className={cn(
                              "relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full",
                              dotClass,
                              isLatest && "ring-4 ring-slate-100",
                            )}
                          />
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-sm font-semibold text-foreground">
                                {STAGE_BADGE_CONFIG[entry.status].label}
                                {entry.actor ? (
                                  <span className="font-normal text-text-secondary">
                                    {" "}
                                    — {entry.actor}
                                  </span>
                                ) : null}
                              </span>
                              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                {entry.timeLabel}
                              </span>
                            </div>
                            <p className="text-xs leading-relaxed text-text-secondary">
                              {entry.actor ? `“${entry.note}”` : entry.note}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>

                {/* Callout Saran Tindak Lanjut */}
                <div className="mt-2 flex flex-col gap-3 rounded-xl border border-slate-200/80 border-l-4 border-l-[#1D4ED8] bg-slate-50/90 p-4">
                  <div className="flex flex-col gap-1">
                    <h4 className="text-sm font-semibold text-foreground">Saran Tindak Lanjut</h4>
                    <p className="text-xs leading-relaxed text-text-secondary">
                      {unverifiedClaims.length > 0
                        ? "1 klaim proyek masih menunggu konfirmasi dari Mas Bangkit. Anda dapat memantau status bukti sebelum jadwal wawancara."
                        : "Seluruh klaim proyek pada CV Anda telah terverifikasi. Profil Anda siap untuk tahap wawancara teknis."}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button asChild variant="secondary" size="sm">
                      <Link to="/seeker/cv">Lihat Status Permintaan Bukti</Link>
                    </Button>
                    <button
                      type="button"
                      onClick={() => setSummaryOpen(true)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                    >
                      Lihat Ringkasan Lamaran
                      <ArrowRight className="size-3.5" strokeWidth={1.75} aria-hidden />
                    </button>
                  </div>
                </div>

                {/* Footer Micro-Note */}
                <p className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500">
                  Semua perubahan status dilakukan langsung oleh HR perusahaan (tanpa penolakan
                  otomatis).
                </p>
              </motion.div>
            </AnimatePresence>
          ) : (
            <div className="flex flex-1 items-center justify-center py-16 text-xs text-muted-foreground">
              Pilih salah satu lamaran di sebelah kiri untuk melihat detail riwayat seleksi.
            </div>
          )}
        </section>
      </div>

      {/* Dialog Snapshot Ringkasan Lamaran */}
      {selectedApp ? (
        <Dialog open={summaryOpen} onOpenChange={setSummaryOpen}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Ringkasan Lamaran Terkirim</DialogTitle>
              <DialogDescription>
                {selectedApp.jobTitle} — {selectedApp.company} ({selectedApp.appliedDateLabel})
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-4 text-xs">
              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-background p-4 sm:grid-cols-2">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">Dokumen CV Terpakai</dt>
                  <dd className="flex items-center gap-1.5 font-mono font-medium text-foreground">
                    <FileText className="size-3.5 text-primary" strokeWidth={1.5} aria-hidden />
                    {selectedApp.cvFileName}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">Ekspektasi Gaji</dt>
                  <dd className="font-mono font-semibold text-foreground tabular-nums">
                    {formatRupiah(selectedApp.expectedSalary)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-1.5">
                <span className="font-semibold text-foreground">Cover Letter yang Dikirim</span>
                <div className="max-h-44 overflow-y-auto rounded-xl border border-border bg-background p-3.5 leading-relaxed whitespace-pre-line text-text-secondary">
                  {selectedApp.coverLetter}
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-2">
                <span className="font-semibold text-foreground">Status Klaim pada Pengiriman</span>
                <div className="flex flex-wrap gap-1.5">
                  {selectedApp.includedClaims.map((claim) => (
                    <Badge key={claim} variant="success" size="sm">
                      <BadgeCheck /> Disertakan: {claim}
                    </Badge>
                  ))}
                  {selectedApp.heldClaims.map((claim) => (
                    <Badge key={claim} variant="warning" size="sm">
                      <AlertTriangle /> Ditahan: {claim}
                    </Badge>
                  ))}
                  {selectedApp.includedClaims.length === 0 &&
                  selectedApp.heldClaims.length === 0 ? (
                    <Badge variant="neutral" size="sm">
                      <Info /> Tidak ada catatan klaim tambahan
                    </Badge>
                  ) : null}
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
