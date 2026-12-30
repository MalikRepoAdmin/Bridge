import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Cloud,
  Code2,
  Database,
  Layers,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge, Button, Input, Skeleton, cn } from "@bridge/ui";
import {
  fetchMarketSkillsAnalyticsApi,
  type MarketSkillDisplayItem,
} from "@/lib/api/employer-api";

type CategoryFilter = "Semua Kategori" | MarketSkillDisplayItem["category"];

const CATEGORIES: CategoryFilter[] = [
  "Semua Kategori",
  "Backend",
  "Frontend",
  "Data & AI",
  "Cloud & DevOps",
];

function CategoryBadge({ category }: { category: MarketSkillDisplayItem["category"] }) {
  if (category === "Backend") {
    return (
      <Badge variant="info" size="sm">
        <Database /> Backend
      </Badge>
    );
  }
  if (category === "Frontend") {
    return (
      <Badge variant="success" size="sm">
        <Code2 /> Frontend
      </Badge>
    );
  }
  if (category === "Cloud & DevOps") {
    return (
      <Badge variant="warning" size="sm">
        <Cloud /> Cloud &amp; DevOps
      </Badge>
    );
  }
  return (
    <Badge variant="neutral" size="sm">
      <Layers /> Data &amp; AI
    </Badge>
  );
}

export function MarketSkillsTab() {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("Semua Kategori");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["employer", "analytics", "market-skills"],
    queryFn: fetchMarketSkillsAnalyticsApi,
  });

  const filteredSkills = useMemo(() => {
    const threshold = data?.minGroupThreshold ?? 5;
    const base = (data?.skills ?? []).filter((item) => item.demandCount >= threshold);
    const q = searchQuery.trim().toLowerCase();
    return base.filter((item) => {
      if (categoryFilter !== "Semua Kategori" && item.category !== categoryFilter) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, searchQuery, categoryFilter]);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Skeleton className="h-96 w-full rounded-2xl lg:col-span-7" />
          <Skeleton className="h-96 w-full rounded-2xl lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <section
        aria-label="Gagal memuat analitik skill pasar"
        className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center shadow-xs"
      >
        <AlertTriangle className="size-6 text-destructive-text" strokeWidth={1.5} aria-hidden />
        <h2 className="text-sm font-semibold text-slate-900">
          Gagal memuat data permintaan skill pasar
        </h2>
        <p className="max-w-md text-xs text-slate-600">
          Terjadi kendala saat mengambil statistik keterampilan agregat. Silakan coba lagi.
        </p>
        <Button type="button" variant="default" size="sm" onClick={() => void refetch()}>
          <RefreshCw data-icon="inline-start" strokeWidth={1.5} />
          Coba Lagi
        </Button>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Banner Privasi Agregat (FR-ANA-04 & Lampiran B) */}
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600 shadow-xs"
      >
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-emerald-700"
          strokeWidth={1.5}
          aria-hidden
        />
        <span>
          Data permintaan keterampilan bersifat agregat tanpa data pribadi (PII). Sesuai kebijakan
          privasi platform, kelompok dengan jumlah di bawah ambang minimum (
          <strong className="font-semibold text-slate-900">
            &lt; {data.minGroupThreshold} lowongan
          </strong>
          ) tidak ditampilkan.
        </span>
      </div>

      {/* Filter & Pencarian Client-Side */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={cn(
                  "h-7 rounded-full px-3 text-xs font-medium transition-colors",
                  active
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900",
                )}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400"
            strokeWidth={1.5}
            aria-hidden
          />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari keterampilan…"
            aria-label="Cari keterampilan pasar"
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      {filteredSkills.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center shadow-xs">
          <p className="text-sm text-slate-600">
            Tidak ada keterampilan yang cocok dengan filter pencarian saat ini.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setSearchQuery("");
              setCategoryFilter("Semua Kategori");
            }}
          >
            Reset Filter
          </Button>
        </section>
      ) : (
        /* Layout 2-Kolom: Grafik Kiri (7) + Ringkasan Kanan (5) */
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
          {/* Kiri: Top Keterampilan Paling Dicari (Horizontal BarChart) */}
          <section
            aria-label="Top Keterampilan Paling Dicari"
            className="flex h-full flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-7"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <h2 className="text-base font-semibold text-slate-900">
                  Top Keterampilan Paling Dicari
                </h2>
                <p className="text-xs text-slate-600">
                  Jumlah lowongan aktif yang mensyaratkan keterampilan terkait di platform.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                {filteredSkills.length} keterampilan
              </span>
            </div>

            <div className="min-h-[480px] w-full flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={filteredSkills}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    axisLine={{ stroke: "#E2E8F0" }}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: "#475569" }}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={148}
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
                    labelStyle={{ color: "#0F172A", fontWeight: 600, marginBottom: 2 }}
                    itemStyle={{ color: "#475569" }}
                    formatter={(value) => [`${String(value ?? 0)} lowongan`, "Permintaan"]}
                  />
                  <Bar dataKey="demandCount" fill="#334155" radius={[0, 6, 6, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Kanan: Ringkasan Permintaan Skill (divide-y, tanpa nested card) */}
          <section
            aria-label="Ringkasan Permintaan Skill"
            className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs lg:col-span-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Ringkasan Permintaan Skill</h2>
              <span className="text-xs text-slate-500 tabular-nums">Pangsa permintaan</span>
            </div>

            <div className="flex flex-col divide-y divide-slate-100">
              {filteredSkills.map((item, idx) => (
                <div
                  key={item.skillId}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-5 shrink-0 font-mono text-xs text-slate-400 tabular-nums">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="truncate text-sm font-semibold text-slate-900">
                        {item.name}
                      </span>
                      <div className="w-fit">
                        <CategoryBadge category={item.category} />
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end tabular-nums">
                    <span className="font-sans text-sm font-semibold text-slate-900">
                      {item.demandCount} lowongan
                    </span>
                    <span className="text-xs text-slate-500">
                      {item.sharePercent.toFixed(1).replace(".", ",")}%
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {data.hiddenBelowThresholdCount > 0 ? (
              <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
                {data.hiddenBelowThresholdCount} kelompok keterampilan disaring otomatis karena di
                bawah ambang privasi (&lt; {data.minGroupThreshold} lowongan).
              </div>
            ) : null}
          </section>
        </div>
      )}
    </div>
  );
}
