import type { Logger } from 'pino';
import type { AnalyzeJobPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
} from '@bridge/shared';
import { recordAiFailure, recordAiSuccess } from './errors.js';
import type { WorkerTaskRepository } from './ports.js';
import { prepareTextForAi } from './text.js';
import { jobAnalyzeResponseSchema, parseAiPayload } from './validation.js';

export interface AnalyzeJobHandlerDeps {
  repo: Pick<WorkerTaskRepository, 'findJobDetailById'>;
  aiClient: AiClient;
  logger?: Logger;
}

/**
 * Handler `analyze_job` (T-LOW-05, TRD-04 §5.2): usulkan deskripsi rapi dan
 * indikator seleksi via `POST /internal/v1/jobs/analyze`. Hasil hanya berupa
 * usulan pada hasil task — tidak menimpa lowongan secara otomatis.
 */
export async function runAnalyzeJob(
  payload: AnalyzeJobPayload,
  context: TaskContext<'analyze_job'>,
  deps: AnalyzeJobHandlerDeps,
): Promise<Record<string, unknown>> {
  const jobId = typeof payload.jobId === 'string' ? payload.jobId.trim() : '';
  if (!jobId) {
    throw AppError.validation('Validasi payload analyze_job gagal', [
      { field: 'jobId', code: 'required', message: 'jobId wajib diisi' },
    ]);
  }

  const job = await deps.repo.findJobDetailById(jobId);
  if (!job) {
    throw AppError.notFound('Lowongan tidak ditemukan');
  }

  const requestBody: Record<string, string> = {
    title: prepareTextForAi(job.title),
  };
  if (job.responsibilities && job.responsibilities.trim().length > 0) {
    requestBody.responsibilities = prepareTextForAi(job.responsibilities);
  }
  if (job.qualifications && job.qualifications.trim().length > 0) {
    requestBody.qualifications = prepareTextForAi(job.qualifications);
  }

  let response;
  try {
    response = await deps.aiClient.post<unknown>(
      AI_ENDPOINTS.jobAnalyze,
      requestBody,
      {
        task: 'job_analysis',
        requestId: context.requestId,
        signal: context.signal,
      },
    );
    recordAiSuccess(context, response);
  } catch (error) {
    recordAiFailure(context, error);
    throw error;
  }

  const parsed = parseAiPayload(jobAnalyzeResponseSchema, response.data, 'analyze_job');

  deps.logger?.info(
    {
      event: 'analyze_job_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      job_id: job.id,
      model_version: parsed.model_version,
    },
    'analyze_job selesai',
  );

  return {
    job_id: job.id,
    model_version: parsed.model_version,
    cleaned_description: parsed.cleaned_description,
    suggested_indicators: parsed.suggested_indicators,
  };
}
