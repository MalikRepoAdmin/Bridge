import { AlertTriangle, BadgeCheck, Banknote, Briefcase, Clock, Info, MapPin } from "lucide-react";
import { Badge, cn } from "@bridge/ui";
import { CompanyMark } from "@/features/jobs/company-mark";
import type { DiscoveryJob, JobType, RiskLevel } from "@/mocks/mockStore";

const JOB_TYPE_LABELS: Record<JobType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Kontrak",
  internship: "Internship",
  freelance: "Freelance",
};

const RISK_PANEL_STYLE: Record<
  RiskLevel,
  { label: string; textClass: string; gradient: string }
> = {
  low: {
    label: "Risiko Rendah",
    textClass: "text-emerald-400",
    gradient: "linear-gradient(180deg, #0F172A 40%, #064E3B 100%)",
  },
  medium: {
    label: "Risiko Sedang",
    textClass: "text-amber-400",
    gradient: "linear-gradient(180deg, #0F172A 40%, #78350F 100%)",
  },
  high: {
    label: "Risiko Tinggi",
    textClass: "text-red-400",
    gradient: "linear-gradient(180deg, #0F172A 40%, #7F1D1D 100%)",
  },
  insufficient_data: {
    label: "Data belum cukup",
    textClass: "text-slate-300",
    gradient: "linear-gradient(180deg, #0F172A 45%, #1E293B 100%)",
  },
};

function FitScoreRing({ score }: { score: number }) {
  const radius = 27;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative flex size-[68px] items-center justify-center">
      <svg className="size-[68px] -rotate-90" viewBox="0 0 68 68" aria-hidden>
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="5"
        />
        <circle
          cx="34"
          cy="34"
          r={radius}
          fill="none"
          stroke="#34D399"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <span className="absolute font-mono text-base font-bold text-white tabular-nums">
        {clamped}%
      </span>
    </div>
  );
}

interface JobCardProps {
  job: DiscoveryJob;
  selected: boolean;
  onSelect: () => void;
}

export function JobCard({ job, selected, onSelect }: JobCardProps) {
  const riskStyle = RISK_PANEL_STYLE[job.riskLevel];
  const visibleSkills = [...job.skillsMatched, ...job.skillsMissing].slice(0, 4);

  return (
    <article
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      className={cn(
        "group grid cursor-pointer grid-cols-1 overflow-hidden rounded-xl border bg-card transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_184px]",
        selected
          ? "border-primary ring-1 ring-primary/20 shadow-card"
          : "border-border/80 hover:border-border-strong",
      )}
    >
      {/* Kiri Kartu: Identitas, Metadata 2x2 & Skill */}
      <div className="flex min-w-0 flex-col gap-3.5 p-4 lg:p-5">
        {selected ? (
          <div>
            <Badge variant="info" size="sm">
              <Info /> Dipilih untuk audit
            </Badge>
          </div>
        ) : null}

        <div className="flex items-start gap-3">
          <CompanyMark brand={job.companyBrand} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base leading-snug font-semibold text-foreground">
              {job.title}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-text-secondary">{job.company}</span>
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
        </div>

        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[13px] text-text-secondary sm:grid-cols-2">
          <div className="flex items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
            <span className="truncate">{job.location}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Briefcase className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
            <span className="truncate">{JOB_TYPE_LABELS[job.job_type]}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Banknote className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
            <span className="truncate font-mono text-xs tabular-nums">{job.salaryLabel}</span>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5",
              job.isStaleWarning ? "font-medium text-destructive-text" : "text-text-secondary",
            )}
          >
            <Clock
              className={cn(
                "size-3.5 shrink-0",
                job.isStaleWarning ? "text-destructive" : "text-muted-foreground",
              )}
              strokeWidth={1.5}
              aria-hidden
            />
            <span className="truncate font-mono text-xs tabular-nums">{job.postedLabel}</span>
          </div>
        </dl>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {visibleSkills.map((skill) => (
            <span
              key={skill}
              className="rounded-md border border-border bg-background px-2 py-0.5 text-xs font-medium text-text-secondary"
            >
              {skill}
            </span>
          ))}
        </div>
      </div>

      {/* Kanan Kartu: Panel Skor Gelap (#0F172A + gradasi semantik tipis, Fit vs Risk terpisah) */}
      <div
        style={{ background: riskStyle.gradient }}
        className="flex shrink-0 flex-row items-center justify-between gap-4 border-t border-border p-4 text-white sm:w-[184px] sm:flex-col sm:justify-center sm:gap-3 sm:border-t-0 sm:border-l sm:border-slate-800"
      >
        <div className="flex flex-col items-center gap-1.5">
          <FitScoreRing score={job.fitScore} />
          <span className="font-mono text-[10px] font-medium tracking-wider text-slate-400">
            FIT SCORE
          </span>
        </div>

        <div className="h-10 w-px bg-white/10 sm:h-px sm:w-full" aria-hidden />

        <div className="flex flex-col items-end gap-0.5 sm:items-center">
          <span className={cn("text-xs font-medium", riskStyle.textClass)}>
            {riskStyle.label}
          </span>
          {job.riskScore !== null ? (
            <span className="font-mono text-xs font-semibold text-white tabular-nums">
              {job.riskScore} <span className="text-slate-400">/ 100</span>
            </span>
          ) : (
            <span className="font-mono text-xs text-slate-400">—</span>
          )}
        </div>
      </div>
    </article>
  );
}
