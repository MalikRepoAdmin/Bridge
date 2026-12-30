import type { Logger } from 'pino';
import type { EmbedCvPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
  type TaskQueuePort,
} from '@bridge/shared';
import { enqueueMatchTrigger } from '@bridge/core/matching';
import { recordAiFailure, recordAiSuccess } from './errors.js';
import type { WorkerTaskRepository } from './ports.js';
import {
  composeCvTextFromProfile,
  composeCvTextFromRecord,
  prepareTextForAi,
} from './text.js';
import { embeddingsResponseSchema, parseAiPayload } from './validation.js';

export interface EmbedCvHandlerDeps {
  repo: Pick<
    WorkerTaskRepository,
    'findCvById' | 'saveCvEmbedding' | 'findSeekerProfileById'
  >;
  aiClient: AiClient;
  taskQueue?: TaskQueuePort;
  logger?: Logger;
}

/**
 * Handler `embed_cv` (T-CV-05, TRD-03 §5.4):
 * ambil teks CV tersetujui → sanitasi atribut dilindungi → panggil
 * `POST /internal/v1/embeddings` (`purpose: 'cv'`) → simpan `cvs.embedding`
 * + `embedding_model_version` → enqueue `match` (`trigger: 'cv_ready'`).
 */
export async function runEmbedCv(
  payload: EmbedCvPayload,
  context: TaskContext<'embed_cv'>,
  deps: EmbedCvHandlerDeps,
): Promise<Record<string, unknown>> {
  const cvId = typeof payload.cvId === 'string' ? payload.cvId.trim() : '';
  if (!cvId) {
    throw AppError.validation('Validasi payload embed_cv gagal', [
      { field: 'cvId', code: 'required', message: 'cvId wajib diisi' },
    ]);
  }

  const cv = await deps.repo.findCvById(cvId);
  if (!cv || cv.deletedAt) {
    throw AppError.notFound('CV tidak ditemukan');
  }
  if (cv.parseStatus !== 'success') {
    throw AppError.validation('CV belum berhasil diproses', [
      {
        field: 'cvId',
        code: 'CV_NOT_READY',
        message: 'Embedding hanya dapat dibuat untuk CV berstatus success',
      },
    ]);
  }

  let rawText = composeCvTextFromRecord(cv);
  if (!rawText && deps.repo.findSeekerProfileById) {
    const profile = await deps.repo.findSeekerProfileById(cv.seekerId);
    if (profile) rawText = composeCvTextFromProfile(profile);
  }
  const text = prepareTextForAi(rawText);
  if (!text) {
    throw AppError.validation('Teks CV kosong untuk embedding', [
      {
        field: 'cvId',
        code: 'CV_TEXT_EMPTY',
        message: 'Teks CV yang disetujui tidak tersedia',
      },
    ]);
  }

  let response;
  try {
    response = await deps.aiClient.post<unknown>(
      AI_ENDPOINTS.embeddings,
      { purpose: 'cv', text },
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

  const parsed = parseAiPayload(embeddingsResponseSchema, response.data, 'embeddings_cv');
  await deps.repo.saveCvEmbedding(cv.id, parsed.embedding, parsed.model_version);

  let matchTaskId: string | null = null;
  if (deps.taskQueue) {
    const triggerHash =
      (typeof payload.cvVersion === 'string' && payload.cvVersion.trim().length > 0
        ? payload.cvVersion.trim()
        : null) ?? parsed.model_version;
    const enqueued = await enqueueMatchTrigger(
      deps.taskQueue,
      {
        seekerId: cv.seekerId,
        cvId: cv.id,
        trigger: 'cv_ready',
        triggerHash,
      },
      {
        userId: context.userId,
        role: context.role,
        requestId: context.requestId,
      },
    );
    matchTaskId = enqueued.taskId;
  }

  deps.logger?.info(
    {
      event: 'embed_cv_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      cv_id: cv.id,
      seeker_id: cv.seekerId,
      model_version: parsed.model_version,
      match_task_id: matchTaskId,
    },
    'embed_cv selesai',
  );

  return {
    cv_id: cv.id,
    seeker_id: cv.seekerId,
    model_version: parsed.model_version,
    embedding_model_version: parsed.model_version,
    dimension: parsed.dimension,
    match_task_id: matchTaskId,
  };
}
