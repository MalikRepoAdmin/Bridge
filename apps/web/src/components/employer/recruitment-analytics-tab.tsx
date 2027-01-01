import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Briefcase,
  Clock,
  RefreshCw,
  Search,
  Target,
  Users,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from "@bridge/ui";
import { AnalyticsJobsTable } from "@/components/employer/analytics-jobs-table";
import {
  fetchRecruitmentAnalyticsApi,
  type AnalyticsJobStatusFilter,
  type AnalyticsTimeRange,
} from "@/lib/api/employer-api";

function formatDecimalId(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

export function RecruitmentAnalyticsTab() {
  const [range, setRange] = useState<AnalyticsTimeRange>("90d");
  const [statusFilter, setStatusFilter] = useState<AnalyticsJobStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["employer", "analytics", "recruitment", range, statusFilter],
    queryFn: () => fetchRecruitmentAnalyticsApi({ range, status: statusFilter }),
  });

  const filteredJobRows = useMemo(() => {
    const rows = data?.jobRows ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (row) =>
        row.title.toLowerCase().includes(q) ||
        row.location.toLowerCase().includes(q) ||
        row.jobTypeLabel.toLowerCase().includes(q),
    );
  }, [data?.jobRows, searchQuery]);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-12 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-72 w-full rounded-2xl" />
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <section
        aria-label="Gagal memuat analitik rekrutmen"
        className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center shadow-xs"
      >
        <AlertTriangle className="size-6 text-destructive-text" strokeWidth={1.5} aria-hidden />
        <h2 className="text-sm font-semibold text-slate-900">
          Gagal memuat data analitik rekrutmen
        </h2>
        <p className="max-w-md text-xs text-slate-600">
          Terjadi kendala saat mengambil ringkasan performa lowongan. Silakan coba muat ulang.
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
      {/* Bar Filter Atas (Ringkas, 1 baris) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-xs">
        <p className="text-xs text-slate-600">
          Menampilkan performa lowongan milik{" "}
          <strong className="font-semibold text-slate-900">{data.companyName}</strong>
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <Select value={range} onValueChange={(v) => setRange(v as AnalyticsTimeRange)}>
            <SelectTrigger
              aria-label="Filter rentang waktu"
              className="h-8 w-[164px] text-xs [&>span]:truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="30d">30 Hari Terakhir</SelectItem>
                <SelectItem value="90d">90 Hari Terakhir</SelectItem>
                <SelectItem value="all">Semua Waktu</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as AnalyticsJobStatusFilter)}
          >
            <SelectTrigger
              aria-label="Filter status lowongan"
              className="h-8 w-[148px] text-xs [&>span]:truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">Semua Status</SelectItem>
                <SelectItem value="open">Terbuka</SelectItem>
                <SelectItem value="closed">Ditutup</SelectItem>
                <SelectItem value="draft">Draf</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Baris 4 Kartu KPI */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <section
          aria-label="Lowongan per Status"
          className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">Lowongan per Status</span>
            <Briefcase className="size-4 text-slate-400" strokeWidth={1.5} aria-hidden />
          </div>
          <span className="font-sans text-2xl font-semibold text-slate-900 tabular-nums">
            {data.jobsByStatus.total}
          </span>
          <p className="text-xs text-slate-600 tabular-nums">
            {data.jobsByStatus.open} Terbuka • {data.jobsByStatus.draft} Draf •{" "}
            {data.jobsByStatus.closed} Ditutup
          </p>
        </section>

        <section
          aria-label="Total Pelamar"
          className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">Total Pelamar</span>
            <Users className="size-4 text-slate-400" strokeWidth={1.5} aria-hidden />
          </div>
          <span className="font-sans text-2xl font-semibold text-slate-900 tabular-nums">
            {data.totalApplicants}
          </span>
          <p className="text-xs text-slate-600 tabular-nums">
            Rata-rata {formatDecimalId(data.avgApplicantsPerJob)} pelamar / lowongan
          </p>
        </section>

        <section
          aria-label="Rata-rata Fit Score"
          className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">Rata-rata Fit Score</span>
            <Target className="size-4 text-slate-400" strokeWidth={1.5} aria-hidden />
          </div>
          <div className="flex items-baseline gap-1 font-sans tabular-nums">
            <span className="text-2xl font-semibold text-slate-900">
              {data.averageFitScore === null ? "—" : formatDecimalId(data.averageFitScore)}
            </span>
            {data.averageFitScore !== null ? (
              <span className="text-xs text-slate-500">/100</span>
            ) : null}
          </div>
          <p className="text-xs text-slate-600">
            {data.averageFitScore === null
              ? "Belum ada skor kecocokan yang tersedia"
              : data.unscoredApplicants === null
                ? "Jumlah pelamar tanpa skor belum tersedia"
                : data.unscoredApplicants > 0
                  ? `${data.unscoredApplicants} pelamar belum dinilai (dikecualikan)`
                  : "Seluruh pelamar sudah memiliki skor"}
          </p>
        </section>

        <section
          aria-label="Rata-rata Waktu Seleksi"
          className="flex flex-col gap-2 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-600">Rata-rata Waktu Seleksi</span>
            <Clock className="size-4 text-slate-400" strokeWidth={1.5} aria-hidden />
          </div>
          <span className="font-sans text-2xl font-semibold text-slate-900 tabular-nums">
            {data.avgTotalSelectionDays === null
              ? "—"
              : `${formatDecimalId(data.avgTotalSelectionDays)} hari`}
          </span>
          <p className="text-xs text-slate-600">
            Dihitung dari riwayat perubahan status pelamar
          </p>
        </section>
      </div>

      {/* Baris 2 Grafik Berdampingan */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Grafik 1: Sebaran Status Lamaran (Horizontal BarChart) */}
        <section
          aria-label="Sebaran Status Lamaran"
          className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base font-semibold text-slate-900">Sebaran Status Lamaran</h2>
            <p className="text-xs text-slate-600">
              Jumlah pelamar pada tiap tahap pipeline seleksi saat ini.
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.applicationsByStatus}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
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
                  dataKey="label"
                  width={92}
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
                  formatter={(value) => [`${String(value ?? 0)} pelamar`, "Jumlah"]}
                />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={20}>
                  {data.applicationsByStatus.map((entry) => (
                    <Cell key={entry.key} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Grafik 2: Waktu Rata-rata per Tahap (Vertical BarChart) */}
        <section
          aria-label="Waktu Rata-rata per Tahap"
          className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base font-semibold text-slate-900">Waktu Rata-rata per Tahap</h2>
            <p className="text-xs text-slate-600">
              Rata-rata durasi pemrosesan kandidat (hari) untuk mendeteksi hambatan seleksi.
            </p>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.avgDaysPerStage}
                margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: "#475569" }}
                />
                <YAxis
                  width={56}
                  tickFormatter={(val: number) => `${val} hari`}
                  axisLine={{ stroke: "#E2E8F0" }}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: "#475569" }}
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
                  formatter={(value) => [
                    `${formatDecimalId(Number(value ?? 0))} hari`,
                    "Durasi rata-rata",
                  ]}
                />
                <Bar dataKey="days" fill="#0F172A" radius={[6, 6, 0, 0]} barSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Tabel Performa per Lowongan (@tanstack/react-table) */}
      <section
        aria-label="Performa per Lowongan"
        className="flex flex-col gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-base font-semibold text-slate-900">Performa per Lowongan</h2>
            <p className="text-xs text-slate-600">
              Klik judul kolom numerik untuk mengurutkan berdasarkan jumlah pelamar, skor, atau
              durasi proses.
            </p>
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
              placeholder="Cari nama lowongan…"
              aria-label="Cari nama lowongan"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        <AnalyticsJobsTable rows={filteredJobRows} />
      </section>
    </div>
  );
}
