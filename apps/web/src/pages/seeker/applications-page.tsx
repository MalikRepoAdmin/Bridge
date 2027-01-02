import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BadgeCheck,
  CalendarClock,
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
    label: "Wawancara",
    detailLabel: "Tahap Wawancara",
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
      <Icon strokeWidth={1.5} /> {detailed ? cfg.detailLabel : cfg.label}
    </Badge>
  );
}

const SELECTION_STEPS = [
  { id: "submitted", label: "1. Terkirim" },
  { id: "screening", label: "2. Screening" },
  { id: "interview", label: "3. Wawancara" },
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

  const { data: remoteApps } = useQuery({
    queryKey: ["seeker-applications"],
    queryFn: fetchMyApplications,
    enabled: !IS_MOCK_MODE,
  });

  const applications = useMemo(
    () => (IS_MOCK_MODE ? mockApps : (remoteApps ?? [])),
    [mockApps, remoteApps],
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
        <div
          role="tablist"
          aria-label="Filter status lamaran"
          className="flex items-center gap-1.5"
        >
          {(
            [
              { id: "all" as const, label: "Semua" },
              { id: "submitted" as const, label: "Terkirim" },
              { id: "screening" as const, label: "Screening" },
              { id: "interview" as const, label: "Wawancara" },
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
                  ({counts[tab.id]})
                </span>
              </button>
            );
          })}
        </div>
      ),
      rightSlot: <></>,
    }),
    [activeTab, counts],
  );

  useAppShellHeader(headerConfig);

  return (
    <div className="w-full pt-2 pr-6 pb-4 pl-5 xl:pr-9">
      <div className="flex w-full flex-col overflow-hidden rounded-2xl bg-[#F4F6F9] lg:h-[calc(100vh-96px)]">
        <div className="min-h-0 flex-1 overflow-y-auto p-6 xl:p-8 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            {/* KOLOM KIRI — 1 Kartu Putih Tunggal Daftar Lamaran */}
            <section
              aria-label="Daftar lamaran saya"
              className="flex h-fit flex-col rounded-2xl border border-slate-200/80 bg-white p-3 shadow-xs lg:col-span-5"
            >
              {filteredApps.length === 0 ? (
                <div className="flex flex-col items-center gap-2.5 px-6 py-12 text-center">
                  <div className="flex size-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
                    <Archive className="size-4" strokeWidth={1.5} aria-hidden />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    Belum ada lamaran pada tahap ini
                  </p>
                  <p className="max-w-xs text-xs text-slate-600">
                    Pilih tab Semua untuk melihat seluruh riwayat lamaran atau cari lowongan baru.
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => setActiveTab("all")}>
                    Lihat Semua Lamaran
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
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
                          "flex cursor-pointer items-start gap-3.5 rounded-xl p-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          isSelected
                            ? "bg-blue-50/70 ring-1 ring-blue-200/80 ring-inset"
                            : "hover:bg-slate-50/80",
                        )}
                      >
                        <CompanyMark brand={app.companyBrand} />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <div className="flex flex-col gap-0.5">
                            <h2 className="truncate text-sm font-semibold text-slate-900">
                              {app.jobTitle}
                            </h2>
                            <p className="truncate text-xs text-slate-600">
                              {app.company} • {app.location}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <StageBadge stage={app.status} size="sm" />
                            <span className="font-sans text-xs font-medium text-slate-600 tabular-nums">
                              {app.fitScore !== null ? `Skor ${app.fitScore}/100` : "Belum dinilai"}
                            </span>
                            <span className="font-sans text-xs text-slate-500 tabular-nums">
                              • {app.appliedDateLabel}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* KOLOM KANAN — 1 Kartu Putih Tunggal Detail & Riwayat Lamaran */}
            <section
              aria-label="Detail dan riwayat lamaran"
              className="flex h-fit flex-col self-start rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs lg:col-span-7"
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
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
                      <div className="flex min-w-0 items-start gap-3.5">
                        <CompanyMark brand={selectedApp.companyBrand} />
                        <div className="flex min-w-0 flex-col gap-1">
                          <h2 className="text-lg leading-snug font-bold tracking-tight text-slate-900">
                            {selectedApp.jobTitle}
                          </h2>
                          <p className="text-xs text-slate-600">
                            {selectedApp.company} • {selectedApp.location} •{" "}
                            <span className="font-sans font-medium text-slate-900 tabular-nums">
                              {selectedApp.cvFileName}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5">
                        <StageBadge stage={selectedApp.status} detailed />
                        {selectedApp.fitScore !== null ? (
                          <div className="flex items-baseline gap-0.5 font-sans tabular-nums">
                            <span className="text-xl font-bold text-slate-900">
                              {selectedApp.fitScore}
                            </span>
                            <span className="text-xs text-slate-500">/100</span>
                          </div>
                        ) : (
                          <span className="text-xs font-medium text-slate-500">
                            Belum dinilai
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Stepper Tahapan Seleksi (Slate #0F172A aktif, Emerald #10B981 selesai) */}
                    <div className="flex flex-col gap-2.5 border-b border-slate-100 py-5">
                      <h3 className="text-xs font-semibold text-slate-900">Tahapan Seleksi</h3>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {SELECTION_STEPS.map((step, idx) => {
                          const activeIdx = getStepIndex(selectedApp.status);
                          const isRejected = selectedApp.status === "rejected";
                          const isAccepted = selectedApp.status === "accepted";
                          const isCompleted =
                            (isAccepted && idx <= 3) || (!isRejected && idx < activeIdx);
                          const isActive = !isAccepted && idx === activeIdx;

                          const barClass =
                            isRejected && idx === 3
                              ? "bg-destructive"
                              : isCompleted
                                ? "bg-emerald-500"
                                : isActive
                                  ? "bg-slate-900"
                                  : "bg-slate-200";

                          const textClass =
                            isRejected && idx === 3
                              ? "font-semibold text-destructive-text"
                              : isCompleted
                                ? "font-medium text-emerald-700"
                                : isActive
                                  ? "font-semibold text-slate-900"
                                  : "text-slate-500";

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
                      <h3 className="text-sm font-semibold text-slate-900">
                        Riwayat Status &amp; Catatan HR
                      </h3>

                      <ol className="flex flex-col gap-4">
                        {selectedApp.history.map((entry, idx) => {
                          const isLatest = idx === 0;
                          const dotClass =
                            entry.status === "rejected"
                              ? "bg-destructive"
                              : entry.status === "accepted" || entry.status === "submitted"
                                ? "bg-emerald-500"
                                : "bg-slate-900";

                          return (
                            <li key={entry.id} className="relative flex items-start gap-3">
                              {idx < selectedApp.history.length - 1 ? (
                                <span
                                  aria-hidden
                                  className="absolute top-4 left-[5px] h-[calc(100%+12px)] w-px bg-slate-200"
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
                                  <span className="text-sm font-semibold text-slate-900">
                                    {STAGE_BADGE_CONFIG[entry.status].label}
                                    {entry.actor ? (
                                      <span className="font-normal text-slate-600">
                                        {" "}
                                        — {entry.actor}
                                      </span>
                                    ) : null}
                                  </span>
                                  <span className="font-sans text-xs text-slate-500 tabular-nums">
                                    {entry.timeLabel}
                                  </span>
                                </div>
                                <p className="text-xs leading-relaxed text-slate-600">
                                  {entry.actor ? `“${entry.note}”` : entry.note}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </div>

                    {/* Callout Tonal Tipis — Saran Tindak Lanjut (Anti Nested Card) */}
                    <div className="mt-1 flex flex-col gap-3 rounded-r-xl border-l-2 border-slate-300 bg-slate-50/80 px-4 py-3.5">
                      <div className="flex flex-col gap-1">
                        <h4 className="text-sm font-semibold text-slate-900">
                          Saran Tindak Lanjut
                        </h4>
                        <p className="text-xs leading-relaxed text-slate-600">
                          {selectedApp.status === "interview"
                            ? "Persiapkan latihan wawancara menggunakan Asisten Karier AI dan pastikan bukti klaim pada CV Anda sudah lengkap."
                            : selectedApp.status === "accepted"
                              ? "Selamat! Pastikan Anda meninjau detail penawaran kerja dan konfirmasi jadwal onboarding bersama HR."
                              : selectedApp.status === "rejected"
                                ? "Anda dapat meninjau saran peningkatan CV di Asisten Karier AI untuk mempersiapkan lamaran berikutnya."
                                : "Pantau pembaruan status seleksi secara berkala dan lengkapi tautan bukti di CV & Claim Guard bila diperlukan."}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <Button asChild variant="secondary" size="sm" className="h-8 text-xs">
                          <Link to="/seeker/cv">Tinjau CV &amp; Claim Guard</Link>
                        </Button>
                        <button
                          type="button"
                          onClick={() => setSummaryOpen(true)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-900 hover:underline"
                        >
                          Lihat Ringkasan Lamaran
                          <ArrowRight className="size-3.5" strokeWidth={1.5} aria-hidden />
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
                <div className="flex flex-1 items-center justify-center py-16 text-xs text-slate-500">
                  Pilih salah satu lamaran di sebelah kiri untuk melihat detail riwayat seleksi.
                </div>
              )}
            </section>
          </div>
        </div>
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
              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:grid-cols-2">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-slate-500">Dokumen CV Terpakai</dt>
                  <dd className="flex items-center gap-1.5 font-sans font-medium text-slate-900 tabular-nums">
                    <FileText className="size-3.5 text-slate-600" strokeWidth={1.5} aria-hidden />
                    {selectedApp.cvFileName}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-slate-500">Ekspektasi Gaji</dt>
                  <dd className="font-sans font-semibold text-slate-900 tabular-nums">
                    {formatRupiah(selectedApp.expectedSalary)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-1.5">
                <span className="font-semibold text-slate-900">Cover Letter yang Dikirim</span>
                <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 leading-relaxed whitespace-pre-line text-slate-700">
                  {selectedApp.coverLetter}
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-2">
                <span className="font-semibold text-slate-900">Status Klaim pada Pengiriman</span>
                <div className="flex flex-wrap gap-1.5">
                  {selectedApp.includedClaims.map((claim) => (
                    <Badge key={claim} variant="success" size="sm">
                      <BadgeCheck strokeWidth={1.5} /> Disertakan: {claim}
                    </Badge>
                  ))}
                  {selectedApp.heldClaims.map((claim) => (
                    <Badge key={claim} variant="warning" size="sm">
                      <AlertTriangle strokeWidth={1.5} /> Ditahan: {claim}
                    </Badge>
                  ))}
                  {selectedApp.includedClaims.length === 0 &&
                  selectedApp.heldClaims.length === 0 ? (
                    <Badge variant="neutral" size="sm">
                      <Info strokeWidth={1.5} /> Tidak ada catatan klaim tambahan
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
