import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  Ban,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Badge, Button, cn } from "@bridge/ui";
import { FitScoreRadialChart } from "@/components/charts/FitScoreRadialChart";
import { CompanyMark } from "@/features/jobs/company-mark";
import type { DiscoveryJob, JobType, RiskLevel } from "@/mocks/mockStore";

const JOB_TYPE_LABELS: Record<JobType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Kontrak",
  internship: "Internship",
  freelance: "Freelance",
};

const RISK_META: Record<
  RiskLevel,
  {
    label: string;
    heroClass: string;
    pillClass: string;
    barFillClass: string;
    shieldIconClass: string;
    caption: string;
  }
> = {
  low: {
    label: "Risiko Rendah",
    heroClass: "bg-gradient-to-br from-[#0F172A] via-[#0F172A] to-emerald-950/90 border border-slate-800",
    pillClass: "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
    barFillClass: "bg-emerald-400",
    shieldIconClass: "text-emerald-400",
    caption: "Dalam ambang aman (< 40)",
  },
  medium: {
    label: "Risiko Sedang",
    heroClass: "bg-gradient-to-br from-[#0F172A] via-[#0F172A] to-amber-950/90 border border-slate-800",
    pillClass: "border border-amber-500/30 bg-amber-500/15 text-amber-300",
    barFillClass: "bg-amber-400",
    shieldIconClass: "text-amber-400",
    caption: "Perlu kewaspadaan (40–59)",
  },
  high: {
    label: "Risiko Tinggi",
    heroClass: "bg-gradient-to-br from-[#0F172A] via-[#0F172A] to-rose-950/90 border border-rose-900/60",
    pillClass: "border border-rose-500/30 bg-rose-500/15 text-rose-300",
    barFillClass: "bg-rose-400",
    shieldIconClass: "text-rose-400",
    caption: "Di atas ambang aman (60)",
  },
  insufficient_data: {
    label: "Data belum cukup",
    heroClass: "bg-gradient-to-br from-[#0F172A] via-[#0F172A] to-slate-900 border border-slate-800",
    pillClass: "border border-slate-500/30 bg-slate-500/20 text-slate-300",
    barFillClass: "bg-slate-400",
    shieldIconClass: "text-slate-400",
    caption: "Data belum cukup",
  },
};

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
  const totalSkills = job.skillsMatched.length + job.skillsMissing.length;
  const isHighRisk = job.riskScore !== null && job.riskScore >= 60;
  const compactPostedLabel = job.postedLabel.replace(/^Diposting\s+/i, "");

  const heroSummary =
    job.riskLevel === "low"
      ? `Risiko rendah dengan ${job.skillsMatched.length} dari ${totalSkills} skill utama cocok — aman untuk diprioritaskan.`
      : job.riskLevel === "medium"
        ? `Risiko sedang dengan ${job.skillsMatched.length} dari ${totalSkills} skill utama cocok — tinjau faktor risiko sebelum melamar.`
        : job.riskLevel === "high"
          ? `Risiko tinggi (${job.skillsMatched.length} dari ${totalSkills} skill cocok) — bandingkan dengan lowongan berisiko rendah dulu.`
          : `Data sinyal risiko belum cukup (${job.skillsMatched.length} dari ${totalSkills} skill cocok) — verifikasi perusahaan mandiri.`;

  const riskBarPercent =
    job.riskScore !== null ? Math.max(6, Math.min(100, job.riskScore)) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-4 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300/80 [&::-webkit-scrollbar-track]:bg-transparent">
        {/* 1. Header Kompak 2 Baris (Badge inline di baris ke-2 sebelah nama perusahaan) */}
        <div className="flex items-center gap-3">
          <CompanyMark brand={job.companyBrand} size="sm" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base leading-snug font-bold tracking-tight text-slate-900">
              {job.title}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span className="font-medium text-slate-700">{job.company}</span>
              {job.verifiedCompany ? (
                <Badge variant="success" size="sm">
                  <BadgeCheck /> Terverifikasi
                </Badge>
              ) : (
                <Badge variant="warning" size="sm">
                  <AlertTriangle /> Belum Terverifikasi
                </Badge>
              )}
              <span aria-hidden>•</span>
              <span className="truncate">{job.location}</span>
            </div>
          </div>
        </div>

        {/* 2. Hero Audit Card Gelap #0F172A Utuh (FR-GJR-01 Fit vs Risk Terpisah) */}
        <div
          className={cn(
            "rounded-2xl p-4 text-white transition-colors duration-300 motion-reduce:transition-none",
            riskMeta.heroClass,
          )}
        >
          <div className="flex items-center gap-4">
            {/* Sisi Kiri: Mini Radial Ring FIT SCORE (Recharts RadialBarChart) */}
            <div className="flex shrink-0 flex-col items-center">
              <FitScoreRadialChart
                score={job.fitScore}
                size={64}
                innerRadius={23}
                outerRadius={29}
                fontSize={14}
                animate={true}
              />
              <span className="mt-1 font-sans text-[10px] font-medium tracking-wider text-slate-400 uppercase">
                FIT SCORE
              </span>
            </div>

            {/* Garis Pemisah Vertikal Tipis */}
            <div className="w-px self-stretch bg-white/10" aria-hidden />

            {/* Sisi Kanan: Risiko Ghost-Job */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300">Risiko Ghost-Job</span>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
                    riskMeta.pillClass,
                  )}
                >
                  {riskMeta.label}
                </span>
              </div>

              <div className="mt-1.5 flex items-baseline gap-1 font-sans tabular-nums">
                {job.riskScore !== null ? (
                  <>
                    <span className="text-2xl leading-none font-bold text-white">
                      {job.riskScore}
                    </span>
                    <span className="font-sans text-xs text-slate-300 tabular-nums">/ 100</span>
                  </>
                ) : (
                  <span className="text-lg leading-none font-bold text-slate-300">—</span>
                )}
              </div>

              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
                <div
                  className={cn(
                    "h-full rounded-full transition-all duration-500 ease-out motion-reduce:transition-none",
                    riskMeta.barFillClass,
                  )}
                  style={{ width: `${riskBarPercent}%` }}
                />
              </div>

              <p className="mt-1 font-sans text-[11px] text-slate-300 tabular-nums">
                {riskMeta.caption}
              </p>
            </div>
          </div>

          {/* Bagian Bawah Hero: Kesimpulan Audit + Kecocokan Skill */}
          <div className="mt-3.5 flex items-start gap-2 border-t border-white/10 pt-3">
            {job.riskLevel === "low" ? (
              <ShieldCheck
                className={cn("mt-0.5 size-4 shrink-0", riskMeta.shieldIconClass)}
                strokeWidth={1.5}
                aria-hidden
              />
            ) : (
              <ShieldAlert
                className={cn("mt-0.5 size-4 shrink-0", riskMeta.shieldIconClass)}
                strokeWidth={1.5}
                aria-hidden
              />
            )}
            <p className="font-sans text-xs leading-relaxed text-slate-200 tabular-nums">
              {heroSummary}
            </p>
          </div>
        </div>

        {/* 3. Bar Info Utuh divide-x */}
        <div className="grid grid-cols-3 divide-x divide-slate-200/70 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/70">
          <div className="min-w-0 px-3 py-2.5">
            <span className="block text-[11px] text-slate-500">Gaji</span>
            <span
              className="mt-0.5 block truncate font-sans text-xs font-semibold text-slate-900 tabular-nums"
              title={job.salaryLabel}
            >
              {job.salaryLabel}
            </span>
          </div>

          <div className="min-w-0 px-3 py-2.5">
            <span className="block text-[11px] text-slate-500">Tipe Kerja</span>
            <span className="mt-0.5 block truncate text-xs font-semibold text-slate-900">
              {JOB_TYPE_LABELS[job.job_type]}
            </span>
          </div>

          <div className="min-w-0 px-3 py-2.5">
            <span className="block text-[11px] text-slate-500">Diposting</span>
            <span
              className={cn(
                "mt-0.5 block truncate font-sans text-xs font-semibold tabular-nums",
                job.isStaleWarning ? "text-rose-600" : "text-slate-900",
              )}
              title={compactPostedLabel}
            >
              {compactPostedLabel}
            </span>
          </div>
        </div>

        {/* 4. Faktor Risiko Terdeteksi ala Stripe Radar */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Faktor Risiko Terdeteksi</h3>
            <span className="font-sans text-[11px] text-slate-500 tabular-nums">
              {job.riskSignals.length} pemeriksaan
            </span>
          </div>

          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200/80 bg-white">
            {job.riskSignals.map((sig) => {
              const pts = sig.points ?? 0;
              const isSafeSignal = sig.positive || pts <= 8;
              const isHighSignal = !isSafeSignal && (isHighRisk || pts >= 20);

              const scoreLabel =
                sig.positive && pts === 0
                  ? "Aman"
                  : sig.points !== null && sig.points !== undefined
                    ? `+${sig.points}`
                    : "—";

              return (
                <li key={sig.key} className="flex items-start gap-2.5 px-3.5 py-2.5">
                  {isSafeSignal ? (
                    <CheckCircle2
                      className="mt-0.5 size-4 shrink-0 text-emerald-600"
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  ) : (
                    <AlertCircle
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        isHighSignal ? "text-rose-600" : "text-amber-600",
                      )}
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  )}

                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-xs font-semibold text-slate-900">{sig.label}</span>
                    <span className="text-xs leading-4 text-slate-500">{sig.reason}</span>
                  </div>

                  <span
                    className={cn(
                      "shrink-0 rounded-md px-2 py-0.5 font-sans text-[11px] font-semibold tabular-nums",
                      isSafeSignal
                        ? "bg-emerald-50 text-emerald-700"
                        : isHighSignal
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-50 text-amber-700",
                    )}
                  >
                    {scoreLabel}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* 5. Kesesuaian Skill */}
        <div className="flex flex-col gap-2.5">
          <h3 className="text-sm font-semibold text-slate-900">Kesesuaian Skill</h3>

          <div className="flex flex-col gap-2 text-xs">
            <div className="flex items-start gap-2">
              <span className="w-20 shrink-0 pt-1 font-medium text-slate-500">Cocok</span>
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {job.skillsMatched.map((skill) => (
                  <Badge key={skill} variant="success" size="sm">
                    <Check /> {skill}
                  </Badge>
                ))}
              </div>
            </div>

            {job.skillsMissing.length > 0 ? (
              <div className="flex items-start gap-2">
                <span className="w-20 shrink-0 pt-1 font-medium text-slate-500">Belum Ada</span>
                <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                  {job.skillsMissing.map((skill) => (
                    <Badge key={skill} variant="neutral" size="sm">
                      {skill}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Footer Tombol Aksi 1 Baris Seimbang + Disclaimer FR-GJR-04 */}
      <div className="mt-auto shrink-0 border-t border-slate-100 bg-card pt-4">
        <div className="flex items-center gap-2.5">
          {isHighRisk ? (
            <>
              <Button
                variant="secondary"
                className="shrink-0"
                onClick={() => navigate(`/seeker/apply/${job.id}`)}
              >
                Tetap Siapkan
              </Button>
              {job.dismissed ? (
                <Button variant="secondary" className="flex-1" onClick={() => onRestore(job)}>
                  <RotateCcw data-icon="inline-start" strokeWidth={1.5} />
                  Pulihkan
                </Button>
              ) : (
                <Button variant="destructive" className="flex-1" onClick={() => onDismiss(job)}>
                  <Ban data-icon="inline-start" strokeWidth={1.5} />
                  Tandai &amp; Lewati
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="secondary" className="shrink-0" onClick={() => onToggleSave(job)}>
                {job.saved ? (
                  <>
                    <BookmarkCheck data-icon="inline-start" strokeWidth={1.5} />
                    Tersimpan
                  </>
                ) : (
                  <>
                    <Bookmark data-icon="inline-start" strokeWidth={1.5} />
                    Simpan
                  </>
                )}
              </Button>
              <Button
                variant="ai"
                className="flex-1"
                onClick={() => navigate(`/seeker/apply/${job.id}`)}
              >
                <Sparkles data-icon="inline-start" strokeWidth={1.5} />
                Siapkan Paket Lamaran
              </Button>
            </>
          )}
        </div>

        {/* Disclaimer Netral Wajib (FR-GJR-02 & FR-GJR-04) */}
        <p className="mt-2.5 text-center text-[11px] leading-4 text-slate-400">
          {job.riskDisclaimer}
        </p>
      </div>
    </div>
  );
}
