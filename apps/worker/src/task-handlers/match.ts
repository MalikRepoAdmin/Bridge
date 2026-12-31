import type { Logger } from 'pino';
import type { MatchPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AiClientError,
  AiOutputInvalidError,
  AppError,
} from '@bridge/shared';
import {
  buildIndicatorScoringPayload,
  createMatchingService,
  type MatchingService,
  type ScoreInput,
} from '@bridge/core/matching';
import {
  errorCodeOf,
  errorMessageOf,
  permanentTaskError,
  recordAiFailure,
  recordAiSuccess,
} from './errors.js';
import type { WorkerJobRecord, WorkerSeekerProfile, WorkerTaskRepository } from './ports.js';
import { composeCandidateForAi } from './text.js';
import { evaluateIndicatorsResponseSchema, parseAiPayload } from './validation.js';

const PAIR_FAILURE_CODES = new Set(['AI_OUTPUT_INVALID', 'VALIDATION_ERROR']);

export interface MatchHandlerDeps {
  repo: WorkerTaskRepository;
  aiClient: AiClient;
  matchingService?: MatchingService;
  logger?: Logger;
  now?: () => Date;
  thresholdMandatory?: number;
  preselectN?: number;
  similarityThreshold?: number;
}

interface IndicatorResult {
  criterion_id: string;
  score: number | null;
  reason: string;
  evidence: string | null;
}

function isPerPairFailure(error: unknown): boolean {
  if (error instanceof AiOutputInvalidError) return true;
  if (error instanceof AiClientError) {
    if (error.classification !== 'permanent') return false;
    return (
      error.httpStatus === 422 ||
      (error.backendCode !== undefined && PAIR_FAILURE_CODES.has(error.backendCode))
    );
  }
  return false;
}

function assertIndicatorsComplete(
  indicators: IndicatorResult[],
  criteria: WorkerJobRecord['criteria'],
): Map<string, IndicatorResult> {
  const allowedIds = new Set(criteria.map((criterion) => criterion.id));
  const map = new Map<string, IndicatorResult>();
  for (const indicator of indicators) {
    if (!allowedIds.has(indicator.criterion_id)) {
      throw new AiOutputInvalidError(
        `Indikator untuk criterion_id ${indicator.criterion_id} tidak dikenal pada lowongan`,
      );
    }
    if (map.has(indicator.criterion_id)) {
      throw new AiOutputInvalidError(
        `Indikator duplikat untuk criterion_id ${indicator.criterion_id}`,
      );
    }
    map.set(indicator.criterion_id, indicator);
  }

  for (const criterion of criteria) {
    if (!map.has(criterion.id)) {
      throw new AiOutputInvalidError(
        `Indikator untuk criterion_id ${criterion.id} tidak dikembalikan layanan AI`,
      );
    }
  }

  return map;
}

/**
 * Handler `match` (T-MAT-07, T-ORC-05, TRD-05 §4):
 * seleksi pasangan (5.1) → sanitasi kandidat tanpa bobot (5.2) → panggil
 * `POST /internal/v1/match/evaluate-indicators` per pasangan → hitung skor
 * berbobot & upsert `match_results` (5.3). Kegagalan satu pasangan dicatat di
 * `match_failures` tanpa menggagalkan pasangan lain; galat transient membuat
 * job di-retry oleh antrean.
 */
export async function runMatch(
  payload: MatchPayload,
  context: TaskContext<'match'>,
  deps: MatchHandlerDeps,
): Promise<Record<string, unknown>> {
  const matchingService =
    deps.matchingService ??
    createMatchingService(deps.repo, {
      ...(deps.now ? { now: deps.now } : {}),
      ...(deps.thresholdMandatory !== undefined
        ? { thresholdMandatory: deps.thresholdMandatory }
        : {}),
      ...(deps.preselectN !== undefined ? { preselectN: deps.preselectN } : {}),
      ...(deps.similarityThreshold !== undefined
        ? { similarityThreshold: deps.similarityThreshold }
        : {}),
    });

  if (!deps.repo.findJobDetailById || !deps.repo.findSeekerProfileById) {
    throw permanentTaskError(
      'MATCH_REPOSITORY_INCOMPLETE',
      'Repository worker tidak menyediakan data detail lowongan/kandidat untuk matching',
    );
  }

  const scope = matchingService.resolveMatchScope(payload);

  if (scope.kind === 'job_eligible_candidates' && deps.repo.isJobEmbeddingReady) {
    const jobExists = await deps.repo.findJobById(scope.jobId);
    if (jobExists && jobExists.status === 'open') {
      const ready = await deps.repo.isJobEmbeddingReady(scope.jobId);
      if (ready === false) {
        deps.logger?.info(
          {
            event: 'match_skipped_embedding_not_ready',
            task_id: context.taskId,
            request_id: context.requestId,
            job_id: scope.jobId,
            trigger: scope.trigger,
          },
          'match menunggu embedding lowongan',
        );
        return {
          trigger: scope.trigger,
          scope_kind: scope.kind,
          pairs: 0,
          scored: 0,
          failed: 0,
          skipped_reason: 'job_embedding_not_ready',
        };
      }
    }
  }

  const selection = await matchingService.selectPairs(payload);
  if (selection.skippedReason) {
    return {
      trigger: selection.trigger,
      scope_kind: selection.scope.kind,
      pairs: 0,
      scored: 0,
      failed: 0,
      skipped_reason: selection.skippedReason,
    };
  }

  const pairs = selection.pairs;
  if (pairs.length === 0) {
    return {
      trigger: selection.trigger,
      scope_kind: selection.scope.kind,
      pairs: 0,
      scored: 0,
      failed: 0,
    };
  }

  const jobCache = new Map<string, WorkerJobRecord | null>();
  const profileCache = new Map<string, WorkerSeekerProfile | null>();
  const embeddingReadyCache = new Map<string, boolean>();

  async function getJob(jobId: string): Promise<WorkerJobRecord | null> {
    if (jobCache.has(jobId)) return jobCache.get(jobId) ?? null;
    const job = await deps.repo.findJobDetailById(jobId);
    jobCache.set(jobId, job);
    return job;
  }

  async function getProfile(seekerId: string): Promise<WorkerSeekerProfile | null> {
    if (profileCache.has(seekerId)) return profileCache.get(seekerId) ?? null;
    const profile = await deps.repo.findSeekerProfileById(seekerId);
    profileCache.set(seekerId, profile);
    return profile;
  }

  async function isEmbeddingReady(jobId: string): Promise<boolean | undefined> {
    if (!deps.repo.isJobEmbeddingReady) return undefined;
    if (embeddingReadyCache.has(jobId)) return embeddingReadyCache.get(jobId);
    const ready = await deps.repo.isJobEmbeddingReady(jobId);
    embeddingReadyCache.set(jobId, ready);
    return ready;
  }

  async function recordPairFailure(
    jobId: string,
    seekerId: string,
    error: unknown,
  ): Promise<void> {
    const errorCode = errorCodeOf(error, 'MATCH_FAILED');
    const errorMsg = errorMessageOf(error, 'Penilaian pasangan gagal').slice(0, 1000);
    await deps.repo.upsertMatchFailure({
      jobId,
      seekerId,
      errorCode,
      errorMsg,
      attempts: Math.max(1, context.attempt),
      failedAt: (deps.now ?? (() => new Date()))(),
    });
    deps.logger?.warn(
      {
        event: 'match_pair_failed',
        task_id: context.taskId,
        request_id: context.requestId,
        job_id: jobId,
        seeker_id: seekerId,
        error_code: errorCode,
      },
      'Penilaian pasangan matching gagal',
    );
  }

  let scored = 0;
  let failed = 0;

  for (const pair of pairs) {
    const job = await getJob(pair.jobId);
    if (!job || job.status !== 'open') {
      continue;
    }

    if ((await isEmbeddingReady(job.id)) === false) {
      continue;
    }

    if (job.criteria.length === 0) {
      await recordPairFailure(
        job.id,
        pair.seekerId,
        new AppError('VALIDATION_ERROR', 'Lowongan tidak memiliki indikator penilaian', {
          status: 422,
        }),
      );
      failed += 1;
      continue;
    }

    const profile = await getProfile(pair.seekerId);
    if (!profile) {
      await recordPairFailure(
        job.id,
        pair.seekerId,
        new AppError('NOT_FOUND', 'Profil kandidat tidak ditemukan', { status: 404 }),
      );
      failed += 1;
      continue;
    }

    const candidate = composeCandidateForAi(profile, payload.cvId);
    const scoringPayload = buildIndicatorScoringPayload({
      jobId: job.id,
      criteria: job.criteria.map((criterion) => ({
        criterionId: criterion.id,
        type: criterion.type,
        description: criterion.description,
        isMandatory: criterion.isMandatory,
        weight: criterion.weight,
      })),
      candidate,
    });

    let response;
    try {
      response = await deps.aiClient.post<unknown>(
        AI_ENDPOINTS.evaluateIndicators,
        scoringPayload,
        {
          task: 'indicator_scoring',
          requestId: context.requestId,
          signal: context.signal,
        },
      );
      recordAiSuccess(context, response);
    } catch (error) {
      recordAiFailure(context, error);
      if (isPerPairFailure(error)) {
        await recordPairFailure(job.id, pair.seekerId, error);
        failed += 1;
        continue;
      }
      throw error;
    }

    let indicatorMap: Map<string, IndicatorResult>;
    let modelVersion: string;
    try {
      const parsed = parseAiPayload(
        evaluateIndicatorsResponseSchema,
        response.data,
        'evaluate_indicators',
      );
      indicatorMap = assertIndicatorsComplete(parsed.indicators, job.criteria);
      modelVersion = parsed.model_version;
    } catch (error) {
      if (isPerPairFailure(error)) {
        await recordPairFailure(job.id, pair.seekerId, error);
        failed += 1;
        continue;
      }
      throw error;
    }

    const items: ScoreInput[] = job.criteria.map((criterion) => {
      const indicator = indicatorMap.get(criterion.id)!;
      return {
        criterionId: criterion.id,
        description: criterion.description,
        weight: criterion.weight,
        isMandatory: criterion.isMandatory,
        score: indicator.score,
        reason: indicator.reason,
        evidence: indicator.evidence,
      };
    });

    const persisted = await matchingService.computeAndPersist({
      jobId: job.id,
      seekerId: pair.seekerId,
      modelVersion,
      items,
    });
    scored += 1;

    deps.logger?.info(
      {
        event: 'match_pair_scored',
        task_id: context.taskId,
        request_id: context.requestId,
        job_id: job.id,
        seeker_id: pair.seekerId,
        total_score: persisted.totalScore,
        coverage: persisted.coverage,
        mandatory_status: persisted.mandatoryStatus,
        model_version: persisted.modelVersion,
      },
      'Pasangan matching dinilai',
    );
  }

  deps.logger?.info(
    {
      event: 'match_finished',
      task_id: context.taskId,
      request_id: context.requestId,
      trigger: selection.trigger,
      pairs: pairs.length,
      scored,
      failed,
    },
    'Proses matching selesai',
  );

  return {
    trigger: selection.trigger,
    scope_kind: selection.scope.kind,
    pairs: pairs.length,
    scored,
    failed,
  };
}
