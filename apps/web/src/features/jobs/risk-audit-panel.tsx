import {
  AlertTriangle,
  Archive,
  BadgeCheck,
  Ban,
  Bookmark,
  BookmarkCheck,
  Check,
  FileCheck2,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, Separator, cn } from "@bridge/ui";
import type { DiscoveryJob, RiskLevel } from "@/mocks/mockStore";

const RISK_META: Record<
  RiskLevel,
  {
    label: string;
    badgeVariant: "success" | "warning" | "destructive" | "neutral";
    scoreTextClass: string;
    barFillClass: string;
    caption: string;
    captionClass: string;
  }
> = {
  low: {
    label: "Risiko Rendah",
    badgeVariant: "success",
    scoreTextClass: "text-success-text",
    barFillClass: "bg-success",
    caption: "Dalam ambang aman (< 40)",
    captionClass: "text-success-text",
  },
  medium: {
    label: "Risiko Sedang",
    badgeVariant: "warning",
    scoreTextClass: "text-warning-text",
    barFillClass: "bg-warning",
    caption: "Perlu kewaspadaan (40–59)",
    captionClass: "text-warning-text",
  },
  high: {
    label: "Risiko Tinggi",
    badgeVariant: "destructive",
    scoreTextClass: "text-destructive-text",
    barFillClass: "bg-destructive",
    caption: "Di atas ambang aman (60)",
    captionClass: "text-destructive-text",
  },
  insufficient_data: {
    label: "Data belum cukup",
    badgeVariant: "neutral",
    scoreTextClass: "text-text-secondary",
    barFillClass: "bg-border-strong",
    caption: "Data belum cukup",
    captionClass: "text-muted-foreground",
  },
};

function filledSegments(score: number | null): number {
  if (score === null) return 0;
  if (score >= 80) return 5;
  if (score >= 60) return 4;
  if (score >= 40) return 3;
  if (score >= 20) return 2;
  return 1;
}

interface RiskAuditPanelProps {
  job: DiscoveryJob;
  onDismiss: (job: DiscoveryJob) => void;
  onRestore: (job: DiscoveryJob) => void;
  onToggleSave: (job: DiscoveryJob) => void;
}

export function RiskAuditPanel({
  job,
  onDismiss,
  onRestore,
  onToggleSave,
}: RiskAuditPanelProps) {
  const navigate = useNavigate();
  const riskMeta = RISK_META[job.riskLevel];
  const segments = filledSegments(job.riskScore);
  const totalSkills = job.skillsMatched.length + job.skillsMissing.length;
  const isHighRisk = job.riskScore !== null && job.riskScore >= 60;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-4">
        {/* Header Lowongan Terpilih */}
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg leading-snug font-bold tracking-tight text-foreground">
          {job.title}
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <span>
            {job.company} · {job.location}
          </span>
          {job.verifiedCompany ? (
            <Badge variant="success" size="sm">
              <BadgeCheck /> Terverifikasi
            </Badge>
          ) : (
            <Badge variant="warning" size="sm">
              <AlertTriangle /> Belum Terverifikasi
            </Badge>
          )}
        </div>
      </div>

      {/* 2 Blok Skor Terpisah Tegas (FR-GJR-01) */}
      <div className="grid grid-cols-2 gap-4 border-y border-border py-4">
        {/* Blok 1: Risiko Ghost-Job */}
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-text-secondary">Risiko Ghost-Job</span>
          {job.riskScore !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-baseline gap-1">
                <span
                  className={cn(
                    "font-mono text-2xl leading-none font-bold tabular-nums",
                    riskMeta.scoreTextClass,
                  )}
                >
                  {job.riskScore}
                </span>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">/ 100</span>
              </div>
              <Badge variant={riskMeta.badgeVariant} size="sm">
                {job.riskLevel === "high" ? (
                  <XCircle />
                ) : job.riskLevel === "medium" ? (
                  <AlertTriangle />
                ) : (
                  <BadgeCheck />
                )}
                {riskMeta.label}
              </Badge>
            </div>
          ) : (
            <Badge variant="neutral" size="sm" className="w-fit">
              <Archive /> Data belum cukup
            </Badge>
          )}

          {/* 5-Segment Horizontal Severity Bar (tanpa ikon perisai, tanpa Recharts) */}
          <div className="grid grid-cols-5 gap-1" aria-hidden>
            {[1, 2, 3, 4, 5].map((idx) => (
              <div
                key={idx}
                className={cn(
                  "h-1.5 rounded-full transition-colors",
                  idx <= segments ? riskMeta.barFillClass : "bg-muted",
                )}
              />
            ))}
          </div>

          <span className={cn("text-[11px] font-medium leading-4", riskMeta.captionClass)}>
            {riskMeta.caption}
          </span>
        </div>

        {/* Blok 2: Kecocokan Profil */}
        <div className="flex flex-col gap-2 border-l border-border pl-4">
          <span className="text-xs font-medium text-text-secondary">Kecocokan Profil</span>
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-2xl leading-none font-bold text-foreground tabular-nums">
              {job.fitScore}%
            </span>
            <span className="text-xs font-medium text-success-text">Cocok</span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className="h-full w-full rounded-full bg-success transition-transform duration-300 ease-out"
              style={{
                transform: `translateX(-${100 - Math.max(0, Math.min(100, job.fitScore))}%)`,
              }}
            />
          </div>

          <span className="text-[11px] leading-4 text-muted-foreground">
            {job.skillsMatched.length} dari {totalSkills} skill utama cocok
          </span>
        </div>
      </div>

      {/* Faktor Risiko Terdeteksi (Hairline Ledger) */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Faktor Risiko Terdeteksi</h3>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {job.riskSignals.length} pemeriksaan
          </span>
        </div>

        <ul className="divide-y divide-border">
          {job.riskSignals.map((sig) => (
            <li key={sig.key} className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs font-semibold text-foreground">{sig.label}</span>
                <span className="text-xs leading-4 text-text-secondary">{sig.reason}</span>
              </div>
              <span
                className={cn(
                  "shrink-0 font-mono text-xs font-semibold tabular-nums",
                  sig.positive
                    ? "text-success-text"
                    : (sig.points ?? 0) >= 20
                      ? "text-destructive-text"
                      : "text-warning-text",
                )}
              >
                {sig.positive && (sig.points ?? 0) === 0
                  ? "Aman"
                  : sig.points !== null && sig.points !== undefined
                    ? `+${sig.points}`
                    : "—"}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <Separator />

      {/* Kesesuaian Skill */}
      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-foreground">Kesesuaian Skill</h3>

        <div className="grid grid-cols-[72px_1fr] items-start gap-y-2.5 text-xs">
          <span className="pt-1 font-medium text-muted-foreground">Cocok</span>
          <div className="flex flex-wrap gap-1.5">
            {job.skillsMatched.map((skill) => (
              <Badge key={skill} variant="outline" size="sm">
                <Check className="text-success-text" /> {skill}
              </Badge>
            ))}
          </div>

          {job.skillsMissing.length > 0 ? (
            <>
              <span className="pt-1 font-medium text-muted-foreground">Belum Ada</span>
              <div className="flex flex-wrap gap-1.5">
                {job.skillsMissing.map((skill) => (
                  <Badge key={skill} variant="neutral" size="sm">
                    {skill}
                  </Badge>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <p className="text-xs leading-5 text-text-secondary">{job.recommendation}</p>
      </div>
      </div>

      {/* Tombol Aksi Interaktif + Disclaimer menempel rapi di bawah */}
      <div className="mt-auto flex shrink-0 flex-col gap-2 border-t border-slate-100 bg-card pt-4">
        {isHighRisk ? (
          <>
            {job.dismissed ? (
              <Button variant="secondary" className="w-full" onClick={() => onRestore(job)}>
                <RotateCcw data-icon="inline-start" strokeWidth={1.75} />
                Pulihkan ke Rekomendasi
              </Button>
            ) : (
              <Button variant="destructive" className="w-full" onClick={() => onDismiss(job)}>
                <Ban data-icon="inline-start" strokeWidth={1.75} />
                Tandai &amp; Lewati Lowongan
              </Button>
            )}
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => navigate(`/seeker/apply/${job.id}`)}
            >
              Tetap Siapkan Lamaran
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ai"
              className="w-full"
              onClick={() => navigate(`/seeker/apply/${job.id}`)}
            >
              <FileCheck2 data-icon="inline-start" strokeWidth={1.75} />
              Siapkan Paket Lamaran
            </Button>
            <Button variant="secondary" className="w-full" onClick={() => onToggleSave(job)}>
              {job.saved ? (
                <>
                  <BookmarkCheck data-icon="inline-start" strokeWidth={1.75} />
                  Tersimpan di Daftar
                </>
              ) : (
                <>
                  <Bookmark data-icon="inline-start" strokeWidth={1.75} />
                  Simpan Lowongan
                </>
              )}
            </Button>
          </>
        )}

        {/* Disclaimer Netral Wajib (FR-GJR-02 & FR-GJR-04) */}
        <p className="pt-1 text-center text-[11px] leading-4 text-muted-foreground">
          {job.riskDisclaimer}
        </p>
      </div>
    </div>
  );
}
