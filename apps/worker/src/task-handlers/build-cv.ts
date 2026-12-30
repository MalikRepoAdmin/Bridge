import type { Logger } from 'pino';
import type { BuildCvPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
} from '@bridge/shared';
import {
  isFinalAttempt,
  isPermanentTaskError,
  recordAiFailure,
  recordAiSuccess,
} from './errors.js';
import type { WorkerTaskRepository } from './ports.js';
import { composeProfileForCvBuild } from './text.js';
import { cvBuildResponseSchema, parseAiPayload } from './validation.js';

export interface BuildCvHandlerDeps {
  repo: Pick<
    WorkerTaskRepository,
    'findCvById' | 'updateCvParseStatus' | 'saveCvParsedData' | 'findSeekerProfileById'
  >;
  aiClient: AiClient;
  logger?: Logger;
}

/**
 * Handler `build_cv` (T-CV-06, TRD-03 §5.5): susun draf CV terstruktur dari
 * profil pelamar lewat `POST /internal/v1/cv/build` tanpa menambah fakta baru.
 * Hasil disimpan sebagai draf `parsed_data` untuk ditinjau sebelum approve.
 */
export async function runBuildCv(
  payload: BuildCvPayload,
  context: TaskContext<'build_cv'>,
  deps: BuildCvHandlerDeps,
): Promise<Record<string, unknown>> {
  const cvId = typeof payload.cvId === 'string' ? payload.cvId.trim() : '';
  if (!cvId) {
    throw AppError.validation('Validasi payload build_cv gagal', [
      { field: 'cvId', code: 'required', message: 'cvId wajib diisi' },
    ]);
  }

  const cv = await deps.repo.findCvById(cvId);
  if (!cv || cv.deletedAt) {
    throw AppError.notFound('CV tidak ditemukan');
  }

  const profileId =
    (typeof payload.profileId === 'string' && payload.profileId.trim().length > 0
      ? payload.profileId.trim()
      : null) ?? cv.seekerId;
  const profile = await deps.repo.findSeekerProfileById(profileId);
  if (!profile) {
    throw AppError.notFound('Profil pelamar tidak ditemukan');
  }

  await deps.repo.updateCvParseStatus(cvId, 'processing');

  try {
    const profilePayload = composeProfileForCvBuild(profile);

    let response;
    try {
      response = await deps.aiClient.post<unknown>(
        AI_ENDPOINTS.cvBuild,
        { profile: profilePayload },
        {
          task: 'cv_build',
          requestId: context.requestId,
          signal: context.signal,
        },
      );
      recordAiSuccess(context, response);
    } catch (error) {
      recordAiFailure(context, error);
      throw error;
    }

    const parsed = parseAiPayload(cvBuildResponseSchema, response.data, 'cv_build');
    await deps.repo.saveCvParsedData(cvId, parsed.cv, 'success');

    deps.logger?.info(
      {
        event: 'build_cv_completed',
        task_id: context.taskId,
        request_id: context.requestId,
        cv_id: cvId,
        model_version: parsed.model_version,
      },
      'build_cv selesai',
    );

    return {
      cv_id: cvId,
      parse_status: 'success',
      model_version: parsed.model_version,
      cv: parsed.cv,
    };
  } catch (error) {
    if (isPermanentTaskError(error) || isFinalAttempt(context)) {
      await deps.repo.updateCvParseStatus(cvId, 'failed').catch(() => undefined);
    }
    throw error;
  }
}
