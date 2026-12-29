import { Archive, BadgeCheck, XCircle } from "lucide-react";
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
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@bridge/ui";
import type { MockHrCandidateDetail } from "@/mocks/mockStore";

const SERIES_COLORS = ["#1D4ED8", "#059669", "#D97706"];

interface CandidateCompareModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: MockHrCandidateDetail[];
  onSelectCandidate: (id: string) => void;
}

export function CandidateCompareModal({
  open,
  onOpenChange,
  candidates,
  onSelectCandidate,
}: CandidateCompareModalProps) {
  const criteriaNames = candidates[0]?.criteriaScores.map((c) => c.name) ?? [];

  const chartData = criteriaNames.map((name, idx) => {
    const row: Record<string, string | number | null> = {
      criterion: name.length > 22 ? `${name.slice(0, 22)}…` : name,
      fullName: name,
    };
    candidates.forEach((cand) => {
      const score = cand.criteriaScores[idx]?.score ?? null;
      row[cand.id] = score;
    });
    return row;
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Perbandingan Kandidat ({candidates.length})</DialogTitle>
          <DialogDescription>
            Bandingkan skor per kriteria secara berdampingan. Kriteria tanpa data (null) ditampilkan
            sebagai N/A dan tidak dipenalti menjadi 0.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          {/* Grafik Recharts */}
          <div className="h-64 w-full rounded-xl border border-border bg-background p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="criterion"
                  tick={{ fontSize: 11, fill: "#475569" }}
                  axisLine={{ stroke: "#CBD5E1" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: "#64748B" }}
                  axisLine={false}
                  tickLine={false}
                />
                <RechartsTooltip
                  formatter={(value, name) => {
                    const cand = candidates.find((c) => c.id === name);
                    if (value === null || value === undefined) {
                      return ["N/A (Informasi Belum Tersedia)", cand?.name ?? String(name)];
                    }
                    return [`${value}/100`, cand?.name ?? String(name)];
                  }}
                />
                <Legend
                  formatter={(value) => {
                    const cand = candidates.find((c) => c.id === value);
                    return cand?.name ?? String(value);
                  }}
                  wrapperStyle={{ fontSize: 12 }}
                />
                {candidates.map((cand, idx) => (
                  <Bar
                    key={cand.id}
                    dataKey={cand.id}
                    fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Kartu Ringkasan Berdampingan */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {candidates.map((cand, idx) => (
              <div
                key={cand.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                    />
                    <span className="text-sm font-semibold text-foreground">{cand.name}</span>
                  </div>
                  <span className="font-mono text-base font-bold text-foreground tabular-nums">
                    {cand.fitScore}
                  </span>
                </div>

                <dl className="flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Cakupan Data</dt>
                    <dd className="font-mono font-medium text-foreground tabular-nums">
                      {cand.coveragePercent}%
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">Syarat Wajib</dt>
                    <dd>
                      {cand.mandatoryStatus === "all_met" ? (
                        <Badge variant="success" size="sm">
                          <BadgeCheck /> Terpenuhi
                        </Badge>
                      ) : (
                        <Badge variant="destructive" size="sm">
                          <XCircle /> 1 Gagal
                        </Badge>
                      )}
                    </dd>
                  </div>
                  {cand.missingInfoCount > 0 ? (
                    <div className="pt-0.5">
                      <Badge variant="neutral" size="sm">
                        <Archive /> {cand.missingInfoCount} info belum tersedia
                      </Badge>
                    </div>
                  ) : null}
                </dl>

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="mt-auto w-full text-xs"
                  onClick={() => {
                    onSelectCandidate(cand.id);
                    onOpenChange(false);
                  }}
                >
                  Buka Detail
                </Button>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
