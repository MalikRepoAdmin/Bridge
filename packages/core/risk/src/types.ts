import type {
  RiskLevel,
  RiskSignalKey,
  RiskSignalConfigOverrides,
} from '../config/risk-signals.js';

export {
  RISK_LEVELS,
  RISK_SIGNAL_KEYS,
  type RiskLevel,
  type RiskSignalKey,
} from '../config/risk-signals.js';

/** Satu sinyal yang dapat dijelaskan pada assessment risiko (TRD-10 §4.1). */
export interface RiskSignal {
  key: RiskSignalKey;
  value: unknown;
  points: number;
  reason: string;
}

export interface JobRiskSkillInput {
  id?: string;
  name?: string;
  isRequired?: boolean;
  minLevel?: number | null;
}

export interface JobRiskApplicationInput {
  id?: string;
  status?: string;
  /** Tanggal lamaran dikirim (applications.applied_at). */
  appliedAt: Date | string;
}

export interface JobRiskInput {
  jobId?: string;
  title?: string;
  responsibilities?: string | null;
  qualifications?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  /** Tanggal lowongan dibuat (TRD-10 §4.1: jobs.created_at). */
  createdAt: Date | string;
  /** Fallback bila createdAt tidak tersedia (jobs.published_at). */
  publishedAt?: Date | string | null;
  skills?: readonly JobRiskSkillInput[];
  /** Jumlah publikasi ulang lowongan dalam jendela konfigurasi (default 90 hari). */
  repostCount?: number;
  /** Daftar lamaran lowongan untuk sinyal pelamar stagnan. */
  applications?: readonly JobRiskApplicationInput[];
}

export interface RiskAssessmentResult {
  /** 0..100; null bila risk_level = insufficient_data (AC-20). */
  riskScore: number | null;
  riskLevel: RiskLevel;
  signals: RiskSignal[];
  computedAt: Date;
  disclaimer: string;
}

export interface ComputeJobRiskOptions {
  now?: Date | string;
  config?: RiskSignalConfigOverrides;
}
