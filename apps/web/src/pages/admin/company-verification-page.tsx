import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Label, Separator, Textarea, cn } from "@bridge/ui";
import { useAppShellHeader } from "@/components/layout/app-shell-header-context";
import {
  decideCompanyVerificationApi,
  fetchCompanyVerificationsApi,
} from "@/lib/api/admin-api";
import { IS_MOCK_MODE } from "@/lib/env";
import {
  useMockStore,
  type MockCompanyVerificationItem,
} from "@/mocks/mockStore";

type VerificationTab = "pending" | "verified" | "rejected";

function VerificationStatusBadge({
  status,
  detailed = false,
}: {
  status: MockCompanyVerificationItem["status"];
  detailed?: boolean;
}) {
  if (status === "verified") {
    return (
      <Badge variant="success" size="sm">
        <BadgeCheck /> Terverifikasi
      </Badge>
    );
  }
  if (status === "rejected") {
    return (
      <Badge variant="destructive" size="sm">
        <XCircle /> Ditolak
      </Badge>
    );
  }
  return (
    <Badge variant="warning" size="sm">
      <Clock /> {detailed ? "Menunggu Tinjauan" : "Menunggu"}
    </Badge>
  );
}

export function AdminCompanyVerificationPage() {
  const queryClient = useQueryClient();
  const storeVerifications = useMockStore((s) => s.companyVerifications);
  const verifiedCompanyBaseCount = useMockStore((s) => s.verifiedCompanyBaseCount);

  const { data } = useQuery({
    queryKey: ["admin", "verifications"],
    queryFn: fetchCompanyVerificationsApi,
  });

  const verifications = useMemo(
    () => (IS_MOCK_MODE ? storeVerifications : (data ?? [])),
    [storeVerifications, data],
  );

  const [activeTab, setActiveTab] = useState<VerificationTab>("pending");
  const [selectedId, setSelectedId] = useState<string>("cmp_fintech_01");
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});
  const [noteError, setNoteError] = useState<string | null>(null);

  const pendingItems = useMemo(
    () => verifications.filter((item) => item.status === "pending"),
    [verifications],
  );
  const verifiedItems = useMemo(
    () => verifications.filter((item) => item.status === "verified"),
    [verifications],
  );
  const rejectedItems = useMemo(
    () => verifications.filter((item) => item.status === "rejected"),
    [verifications],
  );

  const visibleItems = useMemo(() => {
    if (activeTab === "pending") return pendingItems;
    if (activeTab === "verified") return verifiedItems;
    return rejectedItems;
  }, [activeTab, pendingItems, verifiedItems, rejectedItems]);

  const selectedCompany = useMemo(() => {
    const found = visibleItems.find((item) => item.id === selectedId);
    return found ?? visibleItems[0] ?? null;
  }, [visibleItems, selectedId]);

  const currentNote = selectedCompany
    ? (noteMap[selectedCompany.id] ?? selectedCompany.decisionNote ?? "")
    : "";

  const decisionMutation = useMutation({
    mutationFn: decideCompanyVerificationApi,
    onSuccess: (_res, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "verifications"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "console"] });
      const company = verifications.find((c) => c.id === variables.companyId);
      setNoteError(null);
      if (variables.decision === "verified") {
        toast.success(`Verifikasi ${company?.name ?? "perusahaan"} disetujui`, {
          description: "Keputusan dicatat ke Audit Log Sistem dan notifikasi dikirim ke perusahaan.",
        });
      } else {
        toast.info(`Verifikasi ${company?.name ?? "perusahaan"} ditolak`, {
          description: "Alasan penolakan dicatat ke Audit Log Sistem dan dikirim ke email korporat.",
        });
      }
    },
  });

  const handleDecision = (decision: "verified" | "rejected") => {
    if (!selectedCompany) return;
    if (decision === "rejected" && currentNote.trim().length < 5) {
      setNoteError("Alasan penolakan wajib diisi minimal 5 karakter agar transparan bagi perusahaan.");
      return;
    }
    setNoteError(null);
    decisionMutation.mutate({
      companyId: selectedCompany.id,
      decision,
      note: currentNote,
    });
  };

  const verifiedTotalCount = verifiedCompanyBaseCount + verifiedItems.length;

  const leftSlot = useMemo(
    () => (
      <div className="flex flex-wrap items-center gap-1.5 pl-1">
        {(
          [
            { key: "pending", label: `Menunggu (${pendingItems.length})` },
            { key: "verified", label: `Terverifikasi (${verifiedTotalCount})` },
            { key: "rejected", label: `Ditolak (${rejectedItems.length})` },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setNoteError(null);
                const nextList =
                  tab.key === "pending"
                    ? pendingItems
                    : tab.key === "verified"
                      ? verifiedItems
                      : rejectedItems;
                if (nextList[0]) setSelectedId(nextList[0].id);
              }}
              className={cn(
                "inline-flex h-8 items-center justify-center rounded-full px-3 text-[13px] leading-none font-medium whitespace-nowrap transition-colors",
                isActive
                  ? "bg-[#0F172A] text-white"
                  : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    ),
    [activeTab, pendingItems, verifiedItems, rejectedItems, verifiedTotalCount],
  );

  const rightSlot = useMemo(
    () => (
      <span className="hidden text-xs text-muted-foreground lg:inline">
        Tinjauan manual oleh Admin • SLA &lt; 24 jam
      </span>
    ),
    [],
  );

  useAppShellHeader({
    title: "Verifikasi Perusahaan",
    leftSlot,
    rightSlot,
    customCanvas: true,
  });

  const passedChecks = selectedCompany
    ? selectedCompany.checks.filter((c) => c.passed).length
    : 0;
  const totalChecks = selectedCompany ? selectedCompany.checks.length : 0;

  return (
    <div className="w-full pt-1 pr-6 pb-6 pl-5 xl:pr-9">
      <div className="min-h-[calc(100vh-96px)] w-full rounded-2xl bg-[#F4F6F9] p-6 pb-8 xl:p-8">
        <div className="grid w-full grid-cols-1 items-start gap-6 xl:grid-cols-[310px_minmax(0,1fr)]">
          {/* KOLOM KIRI — Antrean Pengajuan */}
          <aside
            aria-label="Antrean Pengajuan Verifikasi"
            className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <h2 className="text-sm font-semibold text-foreground">Antrean Pengajuan</h2>
              <span
                className={cn(
                  "font-sans text-xs font-medium tabular-nums",
                  activeTab === "pending"
                    ? "text-amber-700"
                    : activeTab === "verified"
                      ? "text-emerald-700"
                      : "text-destructive-text",
                )}
              >
                {visibleItems.length}{" "}
                {activeTab === "pending"
                  ? "menunggu"
                  : activeTab === "verified"
                    ? "ditampilkan"
                    : "ditolak"}
              </span>
            </div>

            {visibleItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                Tidak ada pengajuan perusahaan pada tab ini.
              </div>
            ) : (
              <div className="space-y-1 p-2">
                {visibleItems.map((item) => {
                  const isSelected = selectedCompany?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setNoteError(null);
                      }}
                      className={cn(
                        "relative flex w-full cursor-pointer flex-col gap-2 rounded-xl border py-3 pr-3 pl-4 text-left transition-colors duration-150",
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
                      <span className="text-sm font-semibold text-foreground">{item.name}</span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <VerificationStatusBadge status={item.status} />
                        <span className="font-sans text-[11px] text-text-secondary tabular-nums">
                          {item.industry} • {item.submittedDateShort}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="border-t border-slate-100 px-5 py-3 text-xs text-muted-foreground">
              Diurutkan dari pengajuan terbaru
            </div>
          </aside>

          {/* KOLOM KANAN — Detail & Keputusan Verifikasi */}
          <div className="min-w-0">
            {selectedCompany ? (
              <AnimatePresence mode="wait" initial={false}>
                <motion.section
                  key={selectedCompany.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  aria-label="Detail verifikasi perusahaan"
                  className="flex flex-col gap-6 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
                >
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-xl font-bold tracking-tight text-foreground">
                          {selectedCompany.name}
                        </h2>
                        <VerificationStatusBadge status={selectedCompany.status} detailed />
                      </div>
                      <p className="text-xs text-text-secondary">
                        {selectedCompany.location} •{" "}
                        <span className="font-mono text-foreground">{selectedCompany.website}</span>{" "}
                        • {selectedCompany.industry}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                      {selectedCompany.submittedAtLabel}
                    </span>
                  </div>

                  <Separator />

                  {/* Seksi Ringkasan Profil */}
                  <div className="flex flex-col gap-3">
                    <h3 className="text-sm font-semibold text-foreground">Ringkasan Profil</h3>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-muted-foreground">Email Korporat</span>
                        <span className="font-mono text-sm font-medium text-foreground">
                          {selectedCompany.corporateEmail}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs text-muted-foreground">Situs Web</span>
                        <a
                          href={`https://${selectedCompany.website}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex w-fit items-center gap-1 font-mono text-sm font-medium text-primary hover:underline"
                        >
                          {selectedCompany.website}
                          <ExternalLink className="size-3.5" strokeWidth={1.5} />
                        </a>
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed text-text-secondary">
                      {selectedCompany.description}
                    </p>
                  </div>

                  <Separator />

                  {/* Seksi Pemeriksaan Dasar */}
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">Pemeriksaan Dasar</h3>
                      <Badge
                        variant={passedChecks === totalChecks ? "success" : "warning"}
                        size="sm"
                      >
                        {passedChecks === totalChecks ? <CheckCircle2 /> : <AlertTriangle />}
                        <span className="font-mono tabular-nums">
                          {passedChecks} / {totalChecks} Lolos
                        </span>
                      </Badge>
                    </div>

                    <div className="flex flex-col divide-y divide-slate-100">
                      {selectedCompany.checks.map((check) => (
                        <div
                          key={check.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm first:pt-1 last:pb-1"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={cn(
                                "size-2 shrink-0 rounded-full",
                                check.passed ? "bg-emerald-500" : "bg-destructive",
                              )}
                              aria-hidden
                            />
                            <span className="font-medium text-foreground">{check.label}</span>
                          </div>
                          <span
                            className={cn(
                              "text-xs font-medium",
                              check.isMono && "font-mono",
                              check.passed ? "text-emerald-700" : "text-destructive-text",
                            )}
                          >
                            {check.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <Separator />

                  {/* Seksi Catatan Keputusan Admin */}
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="admin-decision-note" className="text-sm font-semibold">
                      Catatan Keputusan Admin
                    </Label>
                    <Textarea
                      id="admin-decision-note"
                      rows={3}
                      value={currentNote}
                      onChange={(e) => {
                        setNoteMap((prev) => ({
                          ...prev,
                          [selectedCompany.id]: e.target.value,
                        }));
                        if (noteError) setNoteError(null);
                      }}
                      placeholder="Tambahkan alasan persetujuan atau penolakan..."
                    />
                    {noteError ? (
                      <p className="text-xs font-medium text-destructive-text">{noteError}</p>
                    ) : null}
                  </div>

                  {/* Footer Aksi */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <p className="text-xs text-muted-foreground">
                      Keputusan otomatis dicatat ke Audit Log dan dikirim ke perusahaan.
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={decisionMutation.isPending}
                        className="border-destructive-border text-destructive-text hover:bg-destructive-bg hover:text-destructive-text"
                        onClick={() => handleDecision("rejected")}
                      >
                        Tolak
                      </Button>
                      <Button
                        type="button"
                        variant="default"
                        disabled={decisionMutation.isPending}
                        onClick={() => handleDecision("verified")}
                      >
                        {selectedCompany.status === "verified"
                          ? "Perbarui Persetujuan"
                          : "Setujui Verifikasi"}
                      </Button>
                    </div>
                  </div>
                </motion.section>
              </AnimatePresence>
            ) : (
              <div className="rounded-2xl border border-slate-200/80 bg-white p-10 text-center text-sm text-muted-foreground">
                Pilih perusahaan di antrean sebelah kiri untuk meninjau detail verifikasi.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
