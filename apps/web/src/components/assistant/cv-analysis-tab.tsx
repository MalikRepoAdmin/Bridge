import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Filter,
  Info,
  Layers,
  Lightbulb,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Label as RechartsLabel,
  PolarAngleAxis,
  PolarRadiusAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
} from "recharts";
import { toast } from "sonner";
import {
  AsyncTaskStatus,
  Badge,
  Button,
  Label,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  cn,
} from "@bridge/ui";
import {
  requestCvAnalysisApi,
  type CvAnalysisResult,
  type CvAnalysisSuggestion,
} from "@/lib/api/assistant-api";
import { ApiError } from "@/lib/api/client";
import { fetchMyCvs } from "@/lib/api/seeker-api";
import { useTaskStatus } from "@/lib/api/use-task-status";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

type DimensionKey = CvAnalysisSuggestion["category"];
type PriorityFilter = "all" | "high" | "recommended";

interface CvAnalysisTabProps {
  isQuotaExhausted: boolean;
}

function formatCvUpdatedLabel(raw: string): string {
  const cleaned = raw.trim().replace(/^Diperbarui\s+/i, "");
  return `Diperbarui ${cleaned}`;
}

function getScoreTone(score: number) {
  if (score >= 80) {
    return {
      fill: "#10B981",
      barClass: "bg-emerald-500",
      textClass: "text-emerald-700",
      badgeVariant: "success" as const,
      badgeLabel: "Sangat Baik",
    };
  }
  if (score >= 60) {
    return {
      fill: "#F59E0B",
      barClass: "bg-amber-500",
      textClass: "text-amber-700",
      badgeVariant: "warning" as const,
      badgeLabel: "Cukup Baik",
    };
  }
  return {
    fill: "#EF4444",
    barClass: "bg-rose-500",
    textClass: "text-destructive-text",
    badgeVariant: "destructive" as const,
    badgeLabel: "Perlu Perbaikan",
  };
}

function DimensionIcon({ category }: { category: DimensionKey }) {
  if (category === "Struktur") return <Layers strokeWidth={1.5} />;
  if (category === "Kelengkapan") return <Info strokeWidth={1.5} />;
  return <Target strokeWidth={1.5} />;
}

function CircularScoreGauge({ score }: { score: number | null }) {
  const clamped = score === null ? 0 : Math.max(0, Math.min(100, score));
  const tone = score === null ? null : getScoreTone(score);
  const chartData = [
    {
      name: "score",
      value: clamped,
      fill: tone?.fill ?? "#E2E8F0",
    },
  ];

  return (
    <div className="flex items-center gap-3">
      <div className="h-[140px] w-[140px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <RadialBarChart
            data={chartData}
            startAngle={90}
            endAngle={-270}
            innerRadius={52}
            outerRadius={66}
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
                    const cx = viewBox.cx ?? 70;
                    const cy = viewBox.cy ?? 70;
                    return (
                      <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central">
                        <tspan
                          x={cx}
                          y={cy - 6}
                          className="fill-slate-900 font-sans text-3xl font-bold tabular-nums"
                        >
                          {score === null ? "—" : score}
                        </tspan>
                        <tspan
                          x={cx}
                          y={cy + 16}
                          className="fill-slate-500 font-sans text-xs font-medium"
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

      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-xs font-medium text-slate-600">Skor Kualitas CV</span>
        {tone ? (
          <Badge variant={tone.badgeVariant} size="sm" className="w-fit">
            {score !== null && score >= 80 ? (
              <BadgeCheck />
            ) : score !== null && score >= 60 ? (
              <Info />
            ) : (
              <AlertTriangle />
            )}
            {tone.badgeLabel}
          </Badge>
        ) : (
          <Badge variant="neutral" size="sm" className="w-fit">
            <Info /> Belum dianalisis
          </Badge>
        )}
        <p className="text-[11px] leading-relaxed text-slate-500">
          {score === null
            ? "Jalankan analisis untuk melihat skor kualitas CV."
            : "Klik dimensi di bawah untuk menyaring saran."}
        </p>
      </div>
    </div>
  );
}

export function CvAnalysisTab({ isQuotaExhausted }: CvAnalysisTabProps) {
  const mockCvDocuments = useMockStore((s) => s.cvDocuments);
  const assistantCvTask = useMockStore((s) => s.assistantCvTask);

  const { data: remoteCvs } = useQuery({
    queryKey: ["me", "cvs"],
    queryFn: fetchMyCvs,
    enabled: !IS_MOCK_MODE,
  });

  const cvDocuments = IS_MOCK_MODE ? mockCvDocuments : (remoteCvs ?? []);

  const [selectedCvId, setSelectedCvId] = useState<string>(
    IS_MOCK_MODE ? (assistantCvTask.cvId ?? cvDocuments[0]?.id ?? "cv_deco_01") : "",
  );
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("all");
  const [dimensionFilter, setDimensionFilter] = useState<DimensionKey | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const { data: taskData } = useTaskStatus(assistantCvTask.taskId, 800);

  const analysisMutation = useMutation({
    mutationFn: requestCvAnalysisApi,
    onSuccess: () => {
      setPriorityFilter("all");
      setDimensionFilter(null);
      toast.info("Analisis CV sedang diproses", {
        description: "Anda dapat berpindah tab lain sambil menunggu hasil selesai.",
      });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 429) {
        toast.error("Kuota harian Asisten AI habis", {
          description: "Kuota akan direset otomatis pukul 00:00 WIB.",
        });
        return;
      }
      toast.error("Gagal memulai analisis CV", {
        description: "Silakan coba beberapa saat lagi.",
      });
    },
  });

  const selectedDoc =
    cvDocuments.find((doc) => doc.id === selectedCvId) ?? cvDocuments[0];

  const isRunning =
    analysisMutation.isPending ||
    taskData?.status === "pending" ||
    taskData?.status === "processing";

  const analysisResult =
    taskData?.status === "success" && taskData.result
      ? (taskData.result as CvAnalysisResult)
      : null;

  const handleRunAnalysis = () => {
    if (!selectedDoc) return;
    analysisMutation.mutate({
      cvId: selectedDoc.id,
      cvFileName: selectedDoc.fileName,
    });
  };

  const handleCopyExample = async (id: string, text: string) => {
    const cleanText = text.replace(/^"|"$/g, "");
    try {
      await navigator.clipboard.writeText(cleanText);
      setCopiedId(id);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 2000);
      toast.success("Contoh perbaikan disalin");
    } catch {
      toast.error("Gagal menyalin teks");
    }
  };

  const dimensions = useMemo(
    () => [
      {
        key: "Struktur" as const,
        score: analysisResult?.structureScore ?? null,
        hint: "Keterbacaan & format ATS",
      },
      {
        key: "Kelengkapan" as const,
        score: analysisResult?.completenessScore ?? null,
        hint: "Bukti & konteks terukur",
      },
      {
        key: "Relevansi" as const,
        score: analysisResult?.relevanceScore ?? null,
        hint: "Kesesuaian peran target",
      },
    ],
    [analysisResult],
  );

  const allSuggestions = useMemo(
    () => analysisResult?.suggestions ?? [],
    [analysisResult],
  );
  const highCount = useMemo(
    () => allSuggestions.filter((s) => s.priority === "high").length,
    [allSuggestions],
  );
  const recommendedCount = useMemo(
    () => allSuggestions.filter((s) => s.priority === "recommended").length,
    [allSuggestions],
  );

  const filteredSuggestions = useMemo(() => {
    return allSuggestions.filter((item) => {
      if (dimensionFilter && item.category !== dimensionFilter) return false;
      if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
      return true;
    });
  }, [allSuggestions, dimensionFilter, priorityFilter]);

  const hasActiveFilter = priorityFilter !== "all" || dimensionFilter !== null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
      {/* PANEL KIRI — Kontrol, Gauge Skor, 3 Dimensi Interaktif & Footer */}
      <aside
        aria-label="Kontrol dan ringkasan kualitas CV"
        className="flex w-full shrink-0 flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:w-[360px] lg:overflow-y-auto xl:w-[380px] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent"
      >
        <div className="flex flex-col gap-4">
          {/* Kontrol Pemilih CV & Pemicu AI */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="cv-analysis-select" className="text-sm font-semibold text-slate-900">
                Berkas CV Milik Anda
              </Label>
              {taskData ? (
                taskData.status === "success" ? (
                  <Badge variant="success" size="sm">
                    <CheckCircle2 /> Analisis selesai
                  </Badge>
                ) : (
                  <AsyncTaskStatus
                    status={taskData.status}
                    className="text-xs"
                    label={
                      taskData.status === "pending"
                        ? "Dalam antrean…"
                        : taskData.status === "processing"
                          ? "Menganalisis…"
                          : "Gagal"
                    }
                  />
                )
              ) : null}
            </div>

            {cvDocuments.length === 0 ? (
              <div className="flex flex-col gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
                <p>Belum ada berkas CV tersimpan. Unggah atau buat CV terlebih dahulu.</p>
                <Link
                  to="/seeker/cv"
                  className="inline-flex w-fit items-center gap-1 font-semibold text-primary hover:underline"
                >
                  Buka CV &amp; Claim Guard
                  <ArrowUpRight className="size-3.5" strokeWidth={1.5} aria-hidden />
                </Link>
              </div>
            ) : (
              <Select
                value={selectedCvId || cvDocuments[0]?.id || ""}
                onValueChange={setSelectedCvId}
              >
                <SelectTrigger
                  id="cv-analysis-select"
                  aria-label="Pilih berkas CV"
                  className="w-full [&>span]:truncate"
                >
                  <SelectValue placeholder="Pilih berkas CV" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {cvDocuments.map((doc) => (
                      <SelectItem key={doc.id} value={doc.id}>
                        {doc.fileName} ({formatCvUpdatedLabel(doc.updatedLabel)})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}

            <Button
              type="button"
              variant="ai"
              className="w-full"
              disabled={isQuotaExhausted || isRunning || !selectedDoc}
              onClick={handleRunAnalysis}
            >
              <Sparkles data-icon="inline-start" strokeWidth={1.5} />
              {isRunning ? "Memproses Analisis…" : "Jalankan Analisis CV"}
            </Button>
          </div>

          <Separator />

          {/* Circular Score Gauge */}
          <CircularScoreGauge score={analysisResult?.overallScore ?? null} />

          <Separator />

          {/* Breakdown 3 Dimensi Interaktif (klik untuk menyaring panel kanan) */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-xs font-semibold text-slate-900">Dimensi Evaluasi</span>
              {dimensionFilter ? (
                <button
                  type="button"
                  onClick={() => setDimensionFilter(null)}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Lepas filter
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">Klik untuk saring saran</span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              {dimensions.map((dim) => {
                const isActive = dimensionFilter === dim.key;
                const tone = dim.score === null ? null : getScoreTone(dim.score);
                return (
                  <button
                    key={dim.key}
                    type="button"
                    disabled={!analysisResult}
                    onClick={() =>
                      setDimensionFilter((prev) => (prev === dim.key ? null : dim.key))
                    }
                    className={cn(
                      "flex w-full flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:pointer-events-none disabled:opacity-60",
                      isActive
                        ? "border-blue-200/80 bg-blue-50/60"
                        : "border-transparent hover:bg-slate-50",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{dim.key}</span>
                      <span
                        className={cn(
                          "font-sans text-xs font-semibold tabular-nums",
                          tone ? tone.textClass : "text-slate-500",
                        )}
                      >
                        {dim.score === null ? "—/100" : `${dim.score}/100`}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">{dim.hint}</span>
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
                      aria-hidden
                    >
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-500",
                          tone ? tone.barClass : "bg-slate-200",
                        )}
                        style={{ width: `${dim.score ?? 0}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer — Buka Editor CV */}
        <div className="pt-2">
          <Button asChild variant="secondary" size="sm" className="w-full">
            <Link to="/seeker/cv">
              Buka Editor CV
              <ArrowUpRight data-icon="inline-end" strokeWidth={1.5} />
            </Link>
          </Button>
        </div>
      </aside>

      {/* PANEL KANAN — Hasil Evaluasi & Daftar Saran Perbaikan Prioritas */}
      <section
        aria-label="Hasil evaluasi dan saran perbaikan CV"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs"
      >
        {isRunning ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <FileText className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <AsyncTaskStatus
              status={taskData?.status ?? "processing"}
              label={
                taskData?.status === "pending"
                  ? "Menunggu antrean evaluasi AI…"
                  : `Menganalisis ${assistantCvTask.cvFileName ?? selectedDoc?.fileName}…`
              }
            />
            <p className="max-w-md text-xs leading-relaxed text-slate-600">
              Proses berjalan secara asinkron di latar belakang. Anda bebas berpindah ke tab Skill
              Gap, Latihan Wawancara, atau Chat Karier dan kembali kapan saja.
            </p>
          </div>
        ) : taskData?.status === "failed" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <AlertTriangle className="size-6 text-destructive-text" strokeWidth={1.5} aria-hidden />
            <h3 className="text-sm font-semibold text-destructive-text">
              Analisis CV tidak dapat diselesaikan
            </h3>
            <p className="max-w-md text-xs leading-relaxed text-slate-600">
              {taskData.error ?? "Terjadi kendala sementara pada layanan AI. Silakan coba lagi."}
            </p>
            <Button
              type="button"
              variant="ai"
              size="sm"
              disabled={isQuotaExhausted}
              onClick={handleRunAnalysis}
            >
              <RefreshCw data-icon="inline-start" strokeWidth={1.5} />
              Coba Lagi
            </Button>
          </div>
        ) : analysisResult ? (
          <>
            {/* Header Ringkasan & Bar Filter Client-Side */}
            <div className="flex shrink-0 flex-col gap-3.5 border-b border-slate-100 px-6 pt-5 pb-4">
              <div className="flex flex-col gap-1">
                <h2 className="text-base font-semibold text-slate-900">
                  Hasil Evaluasi — {analysisResult.cvFileName}
                </h2>
                <p className="text-sm leading-relaxed text-slate-600">{analysisResult.summary}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "all", label: `Semua (${allSuggestions.length})` },
                      { key: "high", label: `Prioritas Tinggi (${highCount})` },
                      { key: "recommended", label: `Disarankan (${recommendedCount})` },
                    ] as const
                  ).map((pill) => {
                    const active = priorityFilter === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={() => setPriorityFilter(pill.key)}
                        className={cn(
                          "h-7 rounded-full px-3 text-xs font-medium transition-colors",
                          active
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900",
                        )}
                      >
                        {pill.label}
                      </button>
                    );
                  })}

                  {dimensionFilter ? (
                    <Badge variant="info" size="sm" className="ml-1">
                      <Filter /> Dimensi: {dimensionFilter}
                    </Badge>
                  ) : null}
                </div>

                {hasActiveFilter ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2.5 text-xs text-slate-600"
                    onClick={() => {
                      setPriorityFilter("all");
                      setDimensionFilter(null);
                    }}
                  >
                    <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                    Reset Filter
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Daftar Saran Perbaikan Prioritas (internal scroll halus) */}
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
              {filteredSuggestions.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-12 text-center">
                  <p className="text-sm text-slate-600">
                    Tidak ada saran perbaikan pada kombinasi filter saat ini.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setPriorityFilter("all");
                      setDimensionFilter(null);
                    }}
                  >
                    Tampilkan Semua Saran
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-slate-100">
                  {filteredSuggestions.map((item, idx) => {
                    const isCopied = copiedId === item.id;
                    return (
                      <article
                        key={item.id}
                        className="flex flex-col gap-2.5 py-5 first:pt-1 last:pb-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <Badge variant="info" size="sm">
                            <DimensionIcon category={item.category} /> {item.category}
                          </Badge>
                          {item.priority === "high" ? (
                            <Badge variant="warning" size="sm">
                              <AlertTriangle /> Prioritas Tinggi
                            </Badge>
                          ) : (
                            <Badge variant="neutral" size="sm">
                              <Lightbulb /> Disarankan
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-col gap-1">
                          <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                          <p className="text-sm leading-relaxed text-slate-600">{item.issue}</p>
                        </div>

                        {/* Blok Contoh Perbaikan (callout tonal tipis + tombol Salin) */}
                        <div className="flex items-start justify-between gap-3 rounded-r-lg border-l-2 border-blue-600/70 bg-slate-50/80 px-3.5 py-2.5">
                          <p className="min-w-0 text-xs leading-relaxed text-slate-700">
                            <span className="font-semibold text-slate-900">Contoh perbaikan: </span>
                            {item.concreteExample}
                          </p>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 shrink-0 px-2 text-xs text-slate-600 hover:text-slate-900"
                            onClick={() => void handleCopyExample(item.id, item.concreteExample)}
                          >
                            {isCopied ? (
                              <>
                                <Check
                                  data-icon="inline-start"
                                  className="text-emerald-600"
                                  strokeWidth={1.5}
                                />
                                <span className="text-emerald-700">Disalin</span>
                              </>
                            ) : (
                              <>
                                <Copy data-icon="inline-start" strokeWidth={1.5} />
                                Salin
                              </>
                            )}
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Empty State Bersih */
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <Sparkles className="size-5" strokeWidth={1.5} aria-hidden />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              Siap meninjau kualitas CV Anda
            </h3>
            <p className="max-w-md text-xs leading-relaxed text-slate-600">
              Pilih berkas CV pada panel sebelah kiri lalu klik{" "}
              <strong className="text-slate-900">Jalankan Analisis CV</strong> untuk melihat skor
              kualitas, breakdown 3 dimensi, dan saran perbaikan konkret.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
