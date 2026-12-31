import type { Logger } from 'pino';
import type { EmbedJobPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
  type TaskQueuePort,
} from '@bridge/shared';
import { enqueueMatchTrigger } from '@bridge/core/matching';
import { recordAiFailure, recordAiSuccess } from './errors.js';
import type { WorkerTaskRepository } from './ports.js';
import { composeJobText } from './text.js';
import { embeddingsResponseSchema, parseAiPayload } from './validation.js';

export interface EmbedJobHandlerDeps {
  repo: Pick<WorkerTaskRepository, 'findJobDetailById' | 'saveJobEmbedding'>;
  aiClient: AiClient;
  taskQueue?: TaskQueuePort;
  logger?: Logger;
}

/**
 * Handler `embed_job` (T-LOW-04, TRD-04 §5.4):
 * susun teks lowongan → `POST /internal/v1/embeddings` (`purpose: 'job'`) →
 * simpan `jobs.embedding` + `embedding_model_version` → enqueue `match`
 * (`job_published`) dan `assess_job_risk` (`publish`).
 */
export async function runEmbedJob(
  payload: EmbedJobPayload,
  context: TaskContext<'embed_job'>,
  deps: EmbedJobHandlerDeps,
): Promise<Record<string, unknown>> {
  const jobId = typeof payload.jobId === 'string' ? payload.jobId.trim() : '';
  if (!jobId) {
    throw AppError.validation('Validasi payload embed_job gagal', [
      { field: 'jobId', code: 'required', message: 'jobId wajib diisi' },
    ]);
  }

  const job = await deps.repo.findJobDetailById(jobId);
  if (!job) {
    throw AppError.notFound('Lowongan tidak ditemukan');
  }
  if (job.status !== 'open') {
    return {
      job_id: jobId,
      skipped: job.status === 'closed' ? 'job_closed' : 'job_not_open',
    };
  }

  const text = composeJobText(job);
  if (!text) {
    throw AppError.validation('Teks lowongan kosong untuk embedding', [
      {
        field: 'jobId',
        code: 'JOB_TEXT_EMPTY',
        message: 'Lowongan tidak memiliki teks yang dapat di-embed',
      },
    ]);
  }

  let response;
  try {
    response = await deps.aiClient.post<unknown>(
      AI_ENDPOINTS.embeddings,
      { purpose: 'job', text },
      {
        task: 'embeddings',
        requestId: context.requestId,
        signal: context.signal,
      },
    );
    recordAiSuccess(context, response);
  } catch (error) {
    recordAiFailure(context, error);
    throw error;
  }

  const parsed = parseAiPayload(embeddingsResponseSchema, response.data, 'embeddings_job');

  // Lowongan bisa ditutup saat panggilan AI berlangsung; batalkan penyimpanan
  // embedding dan pemicu match/risk bila status sudah bukan open (TRD-04 §5.4).
  const latestJob = await deps.repo.findJobDetailById(job.id);
  if (!latestJob) {
    throw AppError.notFound('Lowongan tidak ditemukan');
  }
  if (latestJob.status !== 'open') {
    return {
      job_id: jobId,
      skipped: latestJob.status === 'closed' ? 'job_closed' : 'job_not_open',
    };
  }

  await deps.repo.saveJobEmbedding(job.id, parsed.embedding, parsed.model_version);

  let matchTaskId: string | null = null;
  let riskTaskId: string | null = null;

  if (deps.taskQueue) {
    const actor = {
      userId: context.userId,
      role: context.role,
      requestId: context.requestId,
    };
    const matchTask = await enqueueMatchTrigger(
      deps.taskQueue,
      {
        jobId: job.id,
        trigger: 'job_published',
        triggerHash: parsed.model_version,
      },
      actor,
    );
    matchTaskId = matchTask.taskId;

    const riskTask = await deps.taskQueue.enqueue({
      name: 'assess_job_risk',
      payload: { jobId: job.id, trigger: 'publish' },
      userId: actor.userId,
      role: actor.role,
      requestId: actor.requestId,
      idempotencyKey: `assess_job_risk:${job.id}:publish`,
    });
    riskTaskId = riskTask.taskId;
  }

  deps.logger?.info(
    {
      event: 'embed_job_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      job_id: job.id,
      model_version: parsed.model_version,
      match_task_id: matchTaskId,
      risk_task_id: riskTaskId,
    },
    'embed_job selesai',
  );

  return {
    job_id: job.id,
    model_version: parsed.model_version,
    embedding_model_version: parsed.model_version,
    dimension: parsed.dimension,
    match_task_id: matchTaskId,
    risk_task_id: riskTaskId,
  };
}
