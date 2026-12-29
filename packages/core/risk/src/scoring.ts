import {
  resolveRiskSignalConfig,
  type RiskLevel,
  type RiskSignalConfig,
  type RiskSignalKey,
} from '../config/risk-signals.js';
import type {
  ComputeJobRiskOptions,
  JobRiskApplicationInput,
  JobRiskInput,
  RiskAssessmentResult,
  RiskSignal,
} from './types.js';

const DAY_MS = 86_400_000;
const UNKNOWN_DATA_REASON = 'data belum cukup';

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function normalizeText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeRepostCount(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

/**
 * Usia tayang lowongan dalam hari berdasarkan `created_at` (atau `published_at`
 * sebagai fallback). Nilai tidak pernah negatif.
 */
function resolveJobAgeDays(
  input: Pick<JobRiskInput, 'createdAt' | 'publishedAt'>,
  now: Date,
): number {
  const reference = toValidDate(input.createdAt) ?? toValidDate(input.publishedAt);
  if (!reference) return 0;
  return Math.max(0, (now.getTime() - reference.getTime()) / DAY_MS);
}

/** Sinyal `posting_age`: linear 0→bobot penuh selama `linearDays`, lalu mentok. */
export function computePostingAgeSignal(
  input: Pick<JobRiskInput, 'createdAt' | 'publishedAt'>,
  now: Date,
  config: RiskSignalConfig,
): RiskSignal {
  const ageDays = resolveJobAgeDays(input, now);
  const wholeDays = Math.floor(ageDays);
  const maxPoints = config.weights.posting_age;
  const fraction =
    config.postingAge.linearDays <= 0
      ? 1
      : Math.min(1, ageDays / config.postingAge.linearDays);
  const points = round2(Math.max(0, fraction * maxPoints));

  let reason: string;
  if (wholeDays <= 0) {
    reason = 'Lowongan baru tayang hari ini';
  } else if (wholeDays >= config.postingAge.maxDays) {
    reason = `Lowongan telah tayang ${wholeDays} hari tanpa aktivitas seleksi`;
  } else {
    reason = `Lowongan telah tayang ${wholeDays} hari`;
  }

  return {
    key: 'posting_age',
    value: wholeDays,
    points,
    reason,
  };
}

/** Sinyal `repost_count`: 0x=0, 1x=poin satu repost, >=2x=maks (konfigurasi). */
export function computeRepostCountSignal(
  repostCount: number | undefined,
  config: RiskSignalConfig,
): RiskSignal {
  const count = normalizeRepostCount(repostCount);
  const maxPoints = config.weights.repost_count;
  let points = 0;
  let reason = 'Tidak ada riwayat publikasi ulang';

  if (count > 0) {
    const threshold = Math.max(2, Math.floor(config.repostCount.maxCountedReposts));
    points =
      count >= threshold
        ? maxPoints
        : Math.min(maxPoints, config.repostCount.oneRepostPoints);
    reason =
      count === 1
        ? 'Lowongan pernah dipublikasikan ulang 1 kali'
        : `Lowongan dipublikasikan ulang ${count} kali`;
  }

  return {
    key: 'repost_count',
    value: count,
    points: round2(points),
    reason,
  };
}

/**
 * Sinyal `stale_applicants`: proporsi lamaran `status='submitted'` yang
 * `applied_at`-nya lebih tua dari batas hari (Lampiran B: 30 hari).
 */
export function computeStaleApplicantsSignal(
  applications: readonly JobRiskApplicationInput[] | undefined,
  now: Date,
  config: RiskSignalConfig,
): RiskSignal {
  const list = Array.isArray(applications) ? applications : [];
  const total = list.length;
  const staleThresholdMs = config.staleApplicants.staleDays * DAY_MS;
  let staleCount = 0;

  for (const application of list) {
    if (!application || application.status !== 'submitted') continue;
    const appliedAt = toValidDate(application.appliedAt);
    if (!appliedAt) continue;
    if (now.getTime() - appliedAt.getTime() > staleThresholdMs) {
      staleCount += 1;
    }
  }

  const maxPoints = config.weights.stale_applicants;
  const points =
    total === 0 || staleCount === 0
      ? 0
      : round2((staleCount / total) * maxPoints);

  let reason: string;
  if (total === 0) {
    reason = 'Belum ada pelamar';
  } else if (staleCount === 0) {
    reason = `Tidak ada pelamar yang stagnan lebih dari ${config.staleApplicants.staleDays} hari`;
  } else {
    reason = `${staleCount} dari ${total} pelamar belum berubah status lebih dari ${config.staleApplicants.staleDays} hari`;
  }

  return {
    key: 'stale_applicants',
    value: staleCount,
    points,
    reason,
  };
}

/** Sinyal `missing_salary`: keduanya kosong = bobot penuh; satu kosong = 5 poin. */
export function computeMissingSalarySignal(
  input: Pick<JobRiskInput, 'salaryMin' | 'salaryMax'>,
  config: RiskSignalConfig,
): RiskSignal {
  const missingMin = input.salaryMin === null || input.salaryMin === undefined;
  const missingMax = input.salaryMax === null || input.salaryMax === undefined;
  const maxPoints = config.weights.missing_salary;

  if (missingMin && missingMax) {
    return {
      key: 'missing_salary',
      value: true,
      points: round2(maxPoints),
      reason: 'Rentang gaji tidak dicantumkan',
    };
  }

  if (missingMin || missingMax) {
    return {
      key: 'missing_salary',
      value: true,
      points: round2(Math.min(maxPoints, config.missingSalary.oneMissingPoints)),
      reason: 'Hanya satu batas gaji dicantumkan',
    };
  }

  return {
    key: 'missing_salary',
    value: false,
    points: 0,
    reason: 'Rentang gaji dicantumkan',
  };
}

/**
 * Sinyal `generic_description`: heuristik deterministik dari panjang teks
 * (responsibilities + qualifications), jumlah job skill, rasio kata unik, dan
 * frasa generik. Maksimum = bobot `generic_description`.
 */
export function computeGenericDescriptionSignal(
  input: Pick<JobRiskInput, 'responsibilities' | 'qualifications' | 'skills'>,
  config: RiskSignalConfig,
): RiskSignal {
  const responsibilities = normalizeText(input.responsibilities);
  const qualifications = normalizeText(input.qualifications);
  const combined = [responsibilities, qualifications].filter(Boolean).join(' ');
  const characterCount = combined.length;
  const words = combined.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const uniqueRatio =
    words.length === 0 ? 0 : new Set(words).size / words.length;
  const skillCount = Array.isArray(input.skills) ? input.skills.length : 0;

  const isTooShort = characterCount < config.genericDescription.minCharacters;
  const lacksSkills = skillCount < config.genericDescription.minSkills;
  const lowerCombined = combined.toLowerCase();
  const hasGenericPhrase = config.genericDescription.genericPhrases.some(
    (phrase) => phrase.trim().length > 0 && lowerCombined.includes(phrase.trim().toLowerCase()),
  );
  const lowUniqueRatio =
    words.length === 0 ||
    uniqueRatio < config.genericDescription.minUniqueWordRatio;
  const genericPhrasing =
    hasGenericPhrase || lowUniqueRatio || characterCount === 0;

  let points = 0;
  const reasons: string[] = [];
  if (isTooShort) {
    points += config.genericDescription.tooShortPoints;
    reasons.push('terlalu pendek');
  }
  if (lacksSkills) {
    points += config.genericDescription.noSkillsPoints;
    reasons.push('tidak mencantumkan keterampilan spesifik');
  }
  if (genericPhrasing) {
    points += config.genericDescription.genericPhrasingPoints;
    reasons.push('kalimat terlalu umum');
  }

  const maxPoints = config.weights.generic_description;
  const finalPoints = round2(Math.min(maxPoints, Math.max(0, points)));
  const reason =
    finalPoints === 0
      ? 'Deskripsi lowongan cukup spesifik dan memuat keterampilan'
      : `Deskripsi lowongan ${reasons.join(', ')}`;

  return {
    key: 'generic_description',
    value: finalPoints > 0,
    points: finalPoints,
    reason,
  };
}

/**
 * Mengklasifikasikan Risk Score ke level (TRD-10 §4.1):
 * low (< lowMaxExclusive), medium, high (>= highMinInclusive).
 */
export function classifyRiskLevel(
  score: number,
  config: RiskSignalConfig,
): RiskLevel {
  if (score >= config.levelThresholds.highMinInclusive) return 'high';
  if (score >= config.levelThresholds.lowMaxExclusive) return 'medium';
  return 'low';
}

/**
 * Aturan AC-20: lowongan baru tayang < 3 hari DAN belum memiliki pelamar /
 * riwayat publikasi ulang yang cukup → data belum cukup (bukan risiko rendah).
 */
export function isInsufficientRiskData(
  input: JobRiskInput,
  now: Date,
  config: RiskSignalConfig,
): boolean {
  const ageDays = resolveJobAgeDays(input, now);
  const applicationCount = Array.isArray(input.applications)
    ? input.applications.length
    : 0;
  const repostCount = normalizeRepostCount(input.repostCount);

  const isTooNew = ageDays < config.insufficientData.minPostingAgeDays;
  const hasEnoughHistory =
    applicationCount >= config.insufficientData.minApplicants ||
    repostCount >= config.insufficientData.minReposts;

  return isTooNew && !hasEnoughHistory;
}

/**
 * Kalkulator Risk Score deterministik (FR-GJR-01/02/03, TRD-10 §4.1).
 *
 * - Murni kode backend; tidak memanggil AI/LLM.
 * - Tidak membaca atau menulis tabel hasil matching maupun bobot kriteria
 *   lowongan (FR-GJR-01, AC-19).
 * - `risk_score = min(100, Σ poin sinyal yang tersedia)`.
 * - Data belum cukup → `risk_score = null`, `risk_level = 'insufficient_data'`
 *   dengan sinyal yang belum dapat dinilai beralasan "data belum cukup".
 */
export function computeJobRiskAssessment(
  input: JobRiskInput,
  options: ComputeJobRiskOptions = {},
): RiskAssessmentResult {
  const now = toValidDate(options.now) ?? new Date();
  const config = resolveRiskSignalConfig(options.config);
  const insufficient = isInsufficientRiskData(input, now, config);

  const baseSignals: RiskSignal[] = [
    computePostingAgeSignal(input, now, config),
    computeRepostCountSignal(input.repostCount, config),
    computeStaleApplicantsSignal(input.applications, now, config),
    computeMissingSalarySignal(input, config),
    computeGenericDescriptionSignal(input, config),
  ];

  const signals = insufficient
    ? baseSignals.map((signal) =>
        signal.key === 'missing_salary' ||
        signal.key === 'generic_description'
          ? signal
          : {
              ...signal,
              points: 0,
              reason: UNKNOWN_DATA_REASON,
            },
      )
    : baseSignals;

  if (insufficient) {
    return {
      riskScore: null,
      riskLevel: 'insufficient_data',
      signals,
      computedAt: now,
      disclaimer: config.disclaimer,
    };
  }

  const rawScore = signals.reduce((total, signal) => total + signal.points, 0);
  const riskScore = round2(Math.min(config.maxScore, Math.max(0, rawScore)));
  const riskLevel = classifyRiskLevel(riskScore, config);

  return {
    riskScore,
    riskLevel,
    signals,
    computedAt: now,
    disclaimer: config.disclaimer,
  };
}

/** Alias eksplisit untuk kalkulator Risk Score (T-GJR-02). */
export const computeRiskScore = computeJobRiskAssessment;
export const calculateRiskScore = computeJobRiskAssessment;

/** Pastikan seluruh kunci sinyal resmi dipakai oleh kalkulator. */
export const CALCULATED_RISK_SIGNAL_KEYS: readonly RiskSignalKey[] = [
  'posting_age',
  'repost_count',
  'stale_applicants',
  'missing_salary',
  'generic_description',
];
