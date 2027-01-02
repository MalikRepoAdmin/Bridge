import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Database,
  Plus,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import {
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
} from "@bridge/ui";
import { useJobsDiscovery } from "@/features/jobs/use-jobs-discovery";
import {
  analyzeSkillGapApi,
  type SkillGapRow,
  type SkillGapStatus,
} from "@/lib/api/assistant-api";
import { IS_MOCK_MODE } from "@/lib/env";
import { useMockStore } from "@/mocks/mockStore";

function GapStatusBadge({ status }: { status: SkillGapStatus }) {
  if (status === "matched") {
    return (
      <Badge variant="success" size="sm">
        <CheckCircle2 /> Terpenuhi
      </Badge>
    );
  }
  if (status === "level_below_min") {
    return (
      <Badge variant="warning" size="sm">
        <AlertTriangle /> Perlu Ditingkatkan
      </Badge>
    );
  }
  return (
    <Badge variant="destructive" size="sm">
      <XCircle /> Belum Dimiliki
    </Badge>
  );
}

export function SkillGapTab() {
  const queryClient = useQueryClient();
  const { jobs } = useJobsDiscovery();
  const seekerSkillLevels = useMockStore((s) => s.seekerSkillLevels);
  const addSkillToProfile = useMockStore((s) => s.addSkillToProfile);

  const [selectedJobId, setSelectedJobId] = useState<string>(
    IS_MOCK_MODE ? (jobs[0]?.id ?? "job_ggl_101") : "",
  );
  const [activeJobId, setActiveJobId] = useState<string>(
    IS_MOCK_MODE ? (jobs[0]?.id ?? "job_ggl_101") : "",
  );

  const effectiveSelectedJobId = selectedJobId || jobs[0]?.id || "";

  const { data: result, isFetching } = useQuery({
    queryKey: ["assistant", "skill-gap", activeJobId, seekerSkillLevels],
    queryFn: () => analyzeSkillGapApi(activeJobId),
    enabled: Boolean(activeJobId),
  });

  const handleCompare = () => {
    if (!effectiveSelectedJobId) return;
    setActiveJobId(effectiveSelectedJobId);
    void queryClient.invalidateQueries({
      queryKey: ["assistant", "skill-gap", effectiveSelectedJobId],
    });
  };

  const handleAddSkill = (row: SkillGapRow) => {
    addSkillToProfile(row.name, 2);
    toast.success(`${row.name} ditambahkan ke profil`, {
      description: "Skor kesiapan dan grafik perbandingan langsung diperbarui.",
    });
  };

  const chartData = (result?.rows ?? []).map((row) => ({
    name: row.name,
    "Level Kamu": row.userLevel,
    "Syarat Minimal": row.minLevel,
  }));

  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      {/* Kolom Kiri — Pemilih Lowongan & Ringkasan */}
      <section
        aria-label="Pengaturan perbandingan skill gap"
        className="flex h-fit flex-col gap-5 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-4"
      >
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Lowongan Target</h2>
            <Badge variant="info" size="sm">
              <Database /> Berbasis Data Profil
            </Badge>
          </div>
          <p className="text-xs leading-relaxed text-text-secondary">
            Perbandingan langsung antara profil keahlian Anda dan syarat lowongan — tidak memotong
            kuota AI harian.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="skill-gap-job-select">Pilih Lowongan</Label>
          {jobs.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
              Belum ada lowongan tersedia.
            </p>
          ) : (
            <Select value={effectiveSelectedJobId} onValueChange={setSelectedJobId}>
              <SelectTrigger
                id="skill-gap-job-select"
                aria-label="Pilih lowongan target"
                className="[&>span]:truncate"
              >
                <SelectValue placeholder="Pilih lowongan" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {jobs.map((job) => (
                    <SelectItem key={job.id} value={job.id}>
                      {job.title} — {job.company}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
        </div>

        <Button
          type="button"
          variant="default"
          className="w-full"
          disabled={isFetching || jobs.length === 0 || !effectiveSelectedJobId}
          onClick={handleCompare}
        >
          {isFetching ? "Membandingkan…" : "Bandingkan Skill Gap"}
        </Button>

        <Separator />

        {/* 3 Metrik Datar */}
        <div className="grid grid-cols-3 gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-2xl font-bold text-foreground tabular-nums">
              {result?.readinessPercent ?? 0}%
            </span>
            <span className="text-xs text-text-secondary">Kesiapan Skill</span>
          </div>
          <div className="flex flex-col gap-1 border-l border-slate-100 pl-3">
            <span className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
              {result?.matchedCount ?? 0}
            </span>
            <span className="text-xs text-text-secondary">Terpenuhi</span>
          </div>
          <div className="flex flex-col gap-1 border-l border-slate-100 pl-3">
            <span className="font-mono text-2xl font-bold text-amber-700 tabular-nums">
              {result?.gapCount ?? 0}
            </span>
            <span className="text-xs text-text-secondary">Belum Terpenuhi</span>
          </div>
        </div>
      </section>

      {/* Kolom Kanan — Grafik & Daftar Rincian */}
      <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">
        {/* Kartu 1: Grafik Recharts */}
        <section
          aria-label="Perbandingan level keterampilan"
          className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Perbandingan Level Keterampilan (Skala 1–5)
              </h2>
              {result ? (
                <p className="text-xs text-text-secondary">
                  {result.jobTitle} • {result.companyName}
                </p>
              ) : null}
            </div>
            <span className="font-mono text-xs text-muted-foreground">Skala 0 (belum) – 5 (mahir)</span>
          </div>

          {!result ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-6 text-center">
              <p className="text-sm font-semibold text-slate-900">
                Belum ada hasil perbandingan
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Pilih lowongan dan klik <strong>Bandingkan Skill Gap</strong> untuk melihat
                kesiapan keterampilan Anda.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 16, bottom: 4 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 5]}
                  ticks={[0, 1, 2, 3, 4, 5]}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "#64748B", fontFamily: "JetBrains Mono, monospace" }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={110}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "#0F172A" }}
                />
                <RechartsTooltip
                  cursor={{ fill: "#F1F5F9", opacity: 0.7 }}
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid #E2E8F0",
                    backgroundColor: "#FFFFFF",
                    fontSize: 12,
                  }}
                  labelStyle={{
                    color: "#0F172A",
                    fontWeight: 600,
                    marginBottom: 4,
                  }}
                  itemStyle={{
                    color: "#475569",
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: 12 }}
                  formatter={(value) => <span className="text-slate-600">{value}</span>}
                />
                <Bar dataKey="Level Kamu" fill="#1D4ED8" radius={[0, 4, 4, 0]} barSize={10} />
                <Bar dataKey="Syarat Minimal" fill="#94A3B8" radius={[0, 4, 4, 0]} barSize={10} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </section>

        {/* Kartu 2: Daftar Baris Datar Kesenjangan & Saran Belajar */}
        <section
          aria-label="Rincian kesenjangan dan saran belajar"
          className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              Rincian Kesenjangan &amp; Saran Belajar
            </h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {result?.rows.length ?? 0} keterampilan dievaluasi
            </span>
          </div>

          <div className="flex flex-col divide-y divide-slate-100">
            {(result?.rows ?? []).map((row) => (
              <div
                key={row.skillId}
                className="flex flex-col gap-2.5 py-4 first:pt-2 last:pb-1 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{row.name}</span>
                    {row.isRequired ? (
                      <Badge variant="info" size="sm">
                        <BadgeCheck /> Wajib
                      </Badge>
                    ) : (
                      <Badge variant="neutral" size="sm">
                        Opsional
                      </Badge>
                    )}
                    <GapStatusBadge status={row.status} />
                  </div>
                  <p className="text-xs leading-relaxed text-text-secondary">
                    {row.learningSuggestion}
                  </p>
                </div>

                <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                  <span className="font-mono text-xs text-text-secondary tabular-nums">
                    Kamu{" "}
                    <strong className="text-foreground">{row.userLevel}/5</strong> • Target{" "}
                    <strong className="text-foreground">{row.minLevel}/5</strong>
                  </span>
                  {row.status === "missing" ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => handleAddSkill(row)}
                    >
                      <Plus data-icon="inline-start" strokeWidth={1.5} />
                      Tambah ke Profil
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
