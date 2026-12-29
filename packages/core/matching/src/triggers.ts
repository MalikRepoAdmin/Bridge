import { AppError, type EnqueueTaskInput, type TaskQueuePort } from '@bridge/shared';
import { MATCH_TRIGGERS, type MatchScope, type MatchTrigger, type MatchTriggerPayload } from './types.js';

function trimNonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function validationError(field: string, code: string, message: string): AppError {
  return AppError.validation('Validasi pemicu matching gagal', [{ field, code, message }]);
}

/**
 * Pemicu matching (FR-MAT-01/02, TRD-05 §4.1):
 * - `cv_ready` / `seeker_request` → kandidat itu × semua lowongan `open`
 * - `job_published` / `hr_request` → lowongan itu × semua kandidat berhak
 * - `application_created` → pasangan pelamar–lowongan itu saja
 */
export function resolveMatchScope(payload: MatchTriggerPayload): MatchScope {
  const trigger = trimNonEmpty(payload.trigger);
  if (!trigger || !(MATCH_TRIGGERS as readonly string[]).includes(trigger)) {
    throw validationError(
      'trigger',
      'invalid_match_trigger',
      `Pemicu matching harus salah satu dari: ${MATCH_TRIGGERS.join(', ')}`,
    );
  }

  const typedTrigger = trigger as MatchTrigger;
  const jobId = trimNonEmpty(payload.jobId);
  const seekerId = trimNonEmpty(payload.seekerId);

  if (typedTrigger === 'cv_ready' || typedTrigger === 'seeker_request') {
    if (!seekerId) {
      throw validationError('seekerId', 'missing_seeker_id', 'seekerId wajib diisi untuk pemicu ini');
    }
    return { kind: 'candidate_open_jobs', trigger: typedTrigger, seekerId };
  }

  if (typedTrigger === 'job_published' || typedTrigger === 'hr_request') {
    if (!jobId) {
      throw validationError('jobId', 'missing_job_id', 'jobId wajib diisi untuk pemicu ini');
    }
    return { kind: 'job_eligible_candidates', trigger: typedTrigger, jobId };
  }

  if (!jobId) {
    throw validationError('jobId', 'missing_job_id', 'jobId wajib diisi untuk pemicu application_created');
  }
  if (!seekerId) {
    throw validationError(
      'seekerId',
      'missing_seeker_id',
      'seekerId wajib diisi untuk pemicu application_created',
    );
  }
  return { kind: 'single_pair', trigger: 'application_created', jobId, seekerId };
}

export interface MatchEnqueueActor {
  userId: string;
  role: string;
  requestId: string;
}

/**
 * Membentuk input antrean `match` dengan `idempotencyKey` deterministik
 * berdasarkan cakupan + `triggerHash` (NFR-AND-03, TRD-05 §4.5).
 */
export function buildMatchEnqueueInput(
  payload: MatchTriggerPayload,
  actor: MatchEnqueueActor,
): EnqueueTaskInput {
  const scope = resolveMatchScope(payload);
  const hash = trimNonEmpty(payload.triggerHash) ?? 'v1';
  const cvId = trimNonEmpty(payload.cvId);

  let queuePayload: Record<string, unknown>;
  let idempotencyKey: string;

  if (scope.kind === 'candidate_open_jobs') {
    queuePayload = {
      seekerId: scope.seekerId,
      trigger: scope.trigger,
      ...(cvId && scope.trigger === 'cv_ready' ? { cvId } : {}),
      triggerHash: hash,
    };
    idempotencyKey = `match:seeker:${scope.seekerId}:${scope.trigger}:${hash}`;
  } else if (scope.kind === 'job_eligible_candidates') {
    queuePayload = {
      jobId: scope.jobId,
      trigger: scope.trigger,
      triggerHash: hash,
    };
    idempotencyKey = `match:${scope.jobId}:${scope.trigger}:${hash}`;
  } else {
    queuePayload = {
      jobId: scope.jobId,
      seekerId: scope.seekerId,
      trigger: 'application_created',
      triggerHash: hash,
    };
    idempotencyKey = `match:${scope.jobId}:${scope.seekerId}:application_created:${hash}`;
  }

  return {
    name: 'match',
    payload: queuePayload,
    userId: actor.userId,
    role: actor.role,
    requestId: actor.requestId,
    idempotencyKey,
  };
}

export async function enqueueMatchTrigger(
  taskQueue: TaskQueuePort,
  payload: MatchTriggerPayload,
  actor: MatchEnqueueActor,
): Promise<{ taskId: string }> {
  return taskQueue.enqueue(buildMatchEnqueueInput(payload, actor));
}
