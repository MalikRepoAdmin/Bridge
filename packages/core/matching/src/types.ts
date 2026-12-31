import type {
  MatchPreselectionInput,
  MatchPreselectionResult,
} from './preselection.js';

export const MATCH_TRIGGERS = [
  'cv_ready',
  'job_published',
  'application_created',
  'seeker_request',
  'hr_request',
] as const;

export type MatchTrigger = (typeof MATCH_TRIGGERS)[number];

/** Payload job `match` dari `packages/queue/src/job-types.ts` (FR-MAT-01/02). */
export interface MatchTriggerPayload {
  jobId?: string;
  seekerId?: string;
  cvId?: string;
  trigger?: string;
  triggerHash?: string;
}

export type MatchJobStatus = 'draft' | 'open' | 'closed';

export interface MatchJobSummary {
  id: string;
  status: MatchJobStatus | string;
}

export interface MatchCandidateEligibilityRecord {
  seekerId: string;
  isSearchable: boolean;
  hasSuccessfulCv: boolean;
  appliedJobIds: string[];
}

export interface EligibleCandidateRecord {
  seekerId: string;
  isApplicant: boolean;
  isSearchable: boolean;
  hasSuccessfulCv: boolean;
}

export type MatchScope =
  | {
      kind: 'candidate_open_jobs';
      trigger: 'cv_ready' | 'seeker_request';
      seekerId: string;
    }
  | {
      kind: 'job_eligible_candidates';
      trigger: 'job_published' | 'hr_request';
      jobId: string;
    }
  | {
      kind: 'single_pair';
      trigger: 'application_created';
      jobId: string;
      seekerId: string;
    };

export interface MatchPair {
  jobId: string;
  seekerId: string;
  isApplicant: boolean;
}

export type MatchSkippedReason =
  | 'job_not_found'
  | 'job_not_open'
  | 'job_embedding_not_ready'
  | 'candidate_not_found';

export interface ResolveMatchPairsResult {
  trigger: MatchTrigger;
  scope: MatchScope;
  pairs: MatchPair[];
  skippedReason?: MatchSkippedReason;
}

export const MANDATORY_STATUSES = ['all_met', 'not_met', 'unknown'] as const;

export type MandatoryStatus = (typeof MANDATORY_STATUSES)[number];

/** Ambang terpenuhi untuk syarat wajib (SRS Lampiran B, FR-MAT-11). */
export const DEFAULT_MANDATORY_THRESHOLD = 50;

export interface ScoreInput {
  criterionId: string;
  description: string;
  /** Bobot 0..100; total semua kriteria pada lowongan = 100. */
  weight: number;
  isMandatory: boolean;
  /** 0..100 atau null (null = belum ada data/bukti, bukan nol). */
  score: number | null;
  reason: string;
  evidence: string | null;
  /** Default 50 (Lampiran B). */
  thresholdMandatory?: number;
}

export interface MissingInfoItem {
  criterion_id: string;
  description: string;
  reason: string;
}

export interface WeightedScoreResult {
  totalScore: number;
  coverage: number;
  mandatoryStatus: MandatoryStatus;
  missingInfo: MissingInfoItem[];
}

export interface MatchCriterionScoreWriteData {
  criterionId: string;
  score: number | null;
  reason: string;
  evidence: string | null;
}

export interface MatchResultWriteData {
  jobId: string;
  seekerId: string;
  totalScore: number;
  coverage: number;
  mandatoryStatus: MandatoryStatus;
  summary: string;
  missingInfo: MissingInfoItem[];
  modelVersion: string;
  computedAt: Date;
  criteriaScores: MatchCriterionScoreWriteData[];
}

export interface PersistedMatchCriterionScore {
  id: string;
  matchResultId: string;
  criterionId: string;
  score: number | null;
  reason: string;
  evidence: string | null;
}

export interface PersistedMatchResult {
  id: string;
  jobId: string;
  seekerId: string;
  totalScore: number;
  coverage: number;
  mandatoryStatus: MandatoryStatus;
  summary: string | null;
  missingInfo: MissingInfoItem[];
  modelVersion: string;
  computedAt: Date;
  criteriaScores: PersistedMatchCriterionScore[];
}

/**
 * Port repository matching (T-MAT-02 seleksi 5.1 & T-MAT-06 persistensi 5.3).
 * Implementasi Prisma berada di `apps/api/src/modules/matching/prisma-repository.ts`.
 */
export interface MatchingRepository {
  findJobById(jobId: string): Promise<MatchJobSummary | null>;
  listOpenJobs(): Promise<MatchJobSummary[]>;
  findCandidateEligibility(seekerId: string): Promise<MatchCandidateEligibilityRecord | null>;
  listEligibleCandidates(jobId: string): Promise<EligibleCandidateRecord[]>;
  /**
   * Pra-seleksi 5.1.4 (FR-MAT-05): N kandidat terdekat berdasarkan cosine
   * similarity embedding CV–lowongan; pelamar selalu dipertahankan.
   */
  preselectCandidates(input: MatchPreselectionInput): Promise<MatchPreselectionResult>;
  upsertMatchResult(input: MatchResultWriteData): Promise<PersistedMatchResult>;
}
