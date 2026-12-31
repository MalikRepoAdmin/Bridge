import { AppError } from '@bridge/shared';
import { buildMatchSummary, computeWeightedScore } from './scoring.js';
import { resolveMatchScope } from './triggers.js';
import {
  DEFAULT_PRESELECT_N,
  DEFAULT_SIMILARITY_THRESHOLD,
} from './preselection.js';
import {
  DEFAULT_MANDATORY_THRESHOLD,
  type EligibleCandidateRecord,
  type MatchCandidateEligibilityRecord,
  type MatchJobSummary,
  type MatchPair,
  type MatchingRepository,
  type MatchScope,
  type MatchTriggerPayload,
  type PersistedMatchResult,
  type ResolveMatchPairsResult,
  type ScoreInput,
} from './types.js';

export interface MatchingServiceConfig {
  thresholdMandatory?: number;
  preselectN?: number;
  similarityThreshold?: number;
  now?: () => Date;
}

export interface PersistMatchResultInput {
  jobId: string;
  seekerId: string;
  modelVersion: string;
  items: ScoreInput[];
}

export interface MatchingService {
  resolveMatchScope(payload: MatchTriggerPayload): MatchScope;
  /** Implementasi 5.1.1–5.1.5, termasuk pra-seleksi pgvector/HNSW (T-MAT-03). */
  selectPairs(payload: MatchTriggerPayload): Promise<ResolveMatchPairsResult>;
  /** Implementasi 5.3: hitung skor + upsert hasil & rincian (T-MAT-06). */
  computeAndPersist(input: PersistMatchResultInput): Promise<PersistedMatchResult>;
}

function isEligibleCandidate(candidate: EligibleCandidateRecord): boolean {
  return candidate.isApplicant || (candidate.isSearchable && candidate.hasSuccessfulCv);
}

function isOpenJob(job: MatchJobSummary): boolean {
  return job.status === 'open';
}

function dedupeAndSortPairs(pairs: MatchPair[]): MatchPair[] {
  const seen = new Set<string>();
  const unique: MatchPair[] = [];
  for (const pair of pairs) {
    const key = `${pair.jobId}:${pair.seekerId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(pair);
  }
  return unique.sort(
    (a, b) => a.jobId.localeCompare(b.jobId) || a.seekerId.localeCompare(b.seekerId),
  );
}

function requireNonEmpty(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw AppError.validation('Validasi input matching gagal', [
      { field, code: 'required', message: `${field} wajib diisi` },
    ]);
  }
  return value.trim();
}

function assertPositiveInteger(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw AppError.validation('Konfigurasi pra-seleksi matching tidak valid', [
      { field, code: 'invalid_value', message: `${field} harus bilangan bulat positif` },
    ]);
  }
}

function assertThreshold(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw AppError.validation('Konfigurasi pra-seleksi matching tidak valid', [
      {
        field: 'similarityThreshold',
        code: 'invalid_value',
        message: 'similarityThreshold harus berada pada rentang 0–1',
      },
    ]);
  }
}

export function createMatchingService(
  repository: MatchingRepository,
  config: MatchingServiceConfig = {},
): MatchingService {
  const now = config.now ?? (() => new Date());
  const defaultThreshold = config.thresholdMandatory ?? DEFAULT_MANDATORY_THRESHOLD;
  const preselectN = config.preselectN ?? DEFAULT_PRESELECT_N;
  const similarityThreshold =
    config.similarityThreshold ?? DEFAULT_SIMILARITY_THRESHOLD;
  assertPositiveInteger(preselectN, 'preselectN');
  assertThreshold(similarityThreshold);

  async function selectPairsForCandidate(
    scope: Extract<MatchScope, { kind: 'candidate_open_jobs' }>,
  ): Promise<ResolveMatchPairsResult> {
    const openJobs = (await repository.listOpenJobs()).filter(isOpenJob);
    const candidate = await repository.findCandidateEligibility(scope.seekerId);
    if (!candidate) {
      return {
        trigger: scope.trigger,
        scope,
        pairs: [],
        skippedReason: 'candidate_not_found',
      };
    }

    const appliedJobIds = new Set(candidate.appliedJobIds);
    const searchableWithCv = candidate.isSearchable && candidate.hasSuccessfulCv;
    const pairs: MatchPair[] = [];

    for (const job of openJobs) {
      const isApplicant = appliedJobIds.has(job.id);
      if (!isApplicant && !searchableWithCv) continue;
      const selected = await repository.preselectCandidates({
        jobId: job.id,
        eligibleSeekerIds: [candidate.seekerId],
        applicantSeekerIds: isApplicant ? [candidate.seekerId] : [],
        limit: preselectN,
        similarityThreshold,
      });
      if (!selected.embeddingReady || !selected.seekerIds.includes(candidate.seekerId)) {
        continue;
      }
      pairs.push({ jobId: job.id, seekerId: candidate.seekerId, isApplicant });
    }

    return {
      trigger: scope.trigger,
      scope,
      pairs: dedupeAndSortPairs(pairs),
    };
  }

  async function selectPairsForJob(
    scope: Extract<MatchScope, { kind: 'job_eligible_candidates' }>,
  ): Promise<ResolveMatchPairsResult> {
    const job = await repository.findJobById(scope.jobId);
    if (!job) {
      return { trigger: scope.trigger, scope, pairs: [], skippedReason: 'job_not_found' };
    }
    if (!isOpenJob(job)) {
      return { trigger: scope.trigger, scope, pairs: [], skippedReason: 'job_not_open' };
    }

    const candidates = (await repository.listEligibleCandidates(scope.jobId)).filter(
      isEligibleCandidate,
    );
    const selected = await repository.preselectCandidates({
      jobId: scope.jobId,
      eligibleSeekerIds: candidates.map((candidate) => candidate.seekerId),
      applicantSeekerIds: candidates
        .filter((candidate) => candidate.isApplicant)
        .map((candidate) => candidate.seekerId),
      limit: preselectN,
      similarityThreshold,
    });
    if (!selected.embeddingReady) {
      return {
        trigger: scope.trigger,
        scope,
        pairs: [],
        skippedReason: 'job_embedding_not_ready',
      };
    }
    const selectedIds = new Set(selected.seekerIds);
    const pairs = candidates
      .filter((candidate) => selectedIds.has(candidate.seekerId))
      .map((candidate) => ({
        jobId: scope.jobId,
        seekerId: candidate.seekerId,
        isApplicant: candidate.isApplicant,
      }));

    return {
      trigger: scope.trigger,
      scope,
      pairs: dedupeAndSortPairs(pairs),
    };
  }

  async function selectPairsForSinglePair(
    scope: Extract<MatchScope, { kind: 'single_pair' }>,
  ): Promise<ResolveMatchPairsResult> {
    const job = await repository.findJobById(scope.jobId);
    if (!job) {
      return { trigger: scope.trigger, scope, pairs: [], skippedReason: 'job_not_found' };
    }
    if (!isOpenJob(job)) {
      return { trigger: scope.trigger, scope, pairs: [], skippedReason: 'job_not_open' };
    }

    const candidate: MatchCandidateEligibilityRecord | null =
      await repository.findCandidateEligibility(scope.seekerId);
    if (!candidate) {
      return {
        trigger: scope.trigger,
        scope,
        pairs: [],
        skippedReason: 'candidate_not_found',
      };
    }

    const isApplicant = candidate.appliedJobIds.includes(scope.jobId);
    const searchableWithCv = candidate.isSearchable && candidate.hasSuccessfulCv;
    if (!isApplicant && !searchableWithCv) {
      return { trigger: scope.trigger, scope, pairs: [] };
    }

    const selected = await repository.preselectCandidates({
      jobId: scope.jobId,
      eligibleSeekerIds: [candidate.seekerId],
      applicantSeekerIds: isApplicant ? [candidate.seekerId] : [],
      limit: preselectN,
      similarityThreshold,
    });
    if (!selected.embeddingReady) {
      return {
        trigger: scope.trigger,
        scope,
        pairs: [],
        skippedReason: 'job_embedding_not_ready',
      };
    }
    if (!selected.seekerIds.includes(candidate.seekerId)) {
      return { trigger: scope.trigger, scope, pairs: [] };
    }

    return {
      trigger: scope.trigger,
      scope,
      pairs: [{ jobId: scope.jobId, seekerId: candidate.seekerId, isApplicant }],
    };
  }

  return {
    resolveMatchScope,

    async selectPairs(payload: MatchTriggerPayload): Promise<ResolveMatchPairsResult> {
      const scope = resolveMatchScope(payload);
      if (scope.kind === 'candidate_open_jobs') {
        return selectPairsForCandidate(scope);
      }
      if (scope.kind === 'job_eligible_candidates') {
        return selectPairsForJob(scope);
      }
      return selectPairsForSinglePair(scope);
    },

    async computeAndPersist(input: PersistMatchResultInput): Promise<PersistedMatchResult> {
      const jobId = requireNonEmpty(input.jobId, 'jobId');
      const seekerId = requireNonEmpty(input.seekerId, 'seekerId');
      const modelVersion = requireNonEmpty(input.modelVersion, 'modelVersion');
      const items = Array.isArray(input.items) ? input.items : [];
      if (items.length === 0) {
        throw AppError.validation('Daftar indikator penilaian wajib diisi', [
          {
            field: 'items',
            code: 'too_small',
            message: 'Minimal satu indikator penilaian diperlukan',
          },
        ]);
      }

      const weighted = computeWeightedScore(items, {
        thresholdMandatory: defaultThreshold,
      });
      const summary = buildMatchSummary(items, weighted, {
        thresholdMandatory: defaultThreshold,
      });

      return repository.upsertMatchResult({
        jobId,
        seekerId,
        totalScore: weighted.totalScore,
        coverage: weighted.coverage,
        mandatoryStatus: weighted.mandatoryStatus,
        summary,
        missingInfo: weighted.missingInfo,
        modelVersion,
        computedAt: now(),
        criteriaScores: items.map((item) => ({
          criterionId: item.criterionId,
          score: item.score,
          reason: item.reason,
          evidence: item.evidence,
        })),
      });
    },
  };
}
