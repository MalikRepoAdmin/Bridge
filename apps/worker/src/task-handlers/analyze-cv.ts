import type { Logger } from 'pino';
import type { AnalyzeCvPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
  type FileStorage,
} from '@bridge/shared';
import { recordAiFailure, recordAiSuccess } from './errors.js';
import { CvTextExtractionError, extractCvText } from './extract-cv-text.js';
import type { WorkerTaskRepository } from './ports.js';
import {
  composeCvTextFromParsedData,
  composeCvTextFromProfile,
  prepareTextForAi,
} from './text.js';
import { cvAnalysisResponseSchema, parseAiPayload } from './validation.js';

export interface AnalyzeCvHandlerDeps {
  repo: Pick<WorkerTaskRepository, 'findCvById'> &
    Partial<Pick<WorkerTaskRepository, 'findSeekerProfileById'>>;
  aiClient: AiClient;
  storage?: FileStorage;
  logger?: Logger;
}

/**
 * Handler `analyze_cv` (T-AST-02, TRD-07 §3.1): panggil
 * `POST /internal/v1/assistant/cv-analysis` dengan teks CV tersanitasi.
 * Hasil dikembalikan lewat status task dan tidak disimpan permanen.
 */
export async function runAnalyzeCv(
  payload: AnalyzeCvPayload,
  context: TaskContext<'analyze_cv'>,
  deps: AnalyzeCvHandlerDeps,
): Promise<Record<string, unknown>> {
  const cvId = typeof payload.cvId === 'string' ? payload.cvId.trim() : '';
  if (!cvId) {
    throw AppError.validation('Validasi payload analyze_cv gagal', [
      { field: 'cvId', code: 'required', message: 'cvId wajib diisi' },
    ]);
  }

  const cv = await deps.repo.findCvById(cvId);
  if (!cv || cv.deletedAt) {
    throw AppError.notFound('CV tidak ditemukan');
  }

  let rawText = composeCvTextFromParsedData(cv.parsedData);
  if (
    !rawText &&
    cv.fileUrl &&
    deps.storage &&
    typeof deps.storage.downloadPrivate === 'function'
  ) {
    try {
      const buffer = await deps.storage.downloadPrivate(cv.fileUrl);
      rawText = extractCvText(buffer);
    } catch (error) {
      if (error instanceof CvTextExtractionError) {
        throw AppError.validation(error.message, [
          { field: 'file', code: error.code, message: error.message },
        ]);
      }
      throw error;
    }
  }
  if (!rawText && deps.repo.findSeekerProfileById) {
    const profile = await deps.repo.findSeekerProfileById(cv.seekerId);
    if (profile) rawText = composeCvTextFromProfile(profile);
  }

  const cvText = prepareTextForAi(rawText);
  if (!cvText) {
    throw AppError.validation('Teks CV kosong untuk analisis', [
      {
        field: 'cvId',
        code: 'CV_TEXT_EMPTY',
        message: 'Teks CV belum tersedia untuk dianalisis',
      },
    ]);
  }

  let response;
  try {
    response = await deps.aiClient.post<unknown>(
      AI_ENDPOINTS.cvAnalysis,
      { cv_text: cvText },
      {
        task: 'cv_analysis',
        requestId: context.requestId,
        signal: context.signal,
      },
    );
    recordAiSuccess(context, response);
  } catch (error) {
    recordAiFailure(context, error);
    throw error;
  }

  const parsed = parseAiPayload(cvAnalysisResponseSchema, response.data, 'analyze_cv');

  deps.logger?.info(
    {
      event: 'analyze_cv_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      cv_id: cv.id,
      model_version: parsed.model_version,
    },
    'analyze_cv selesai',
  );

  return {
    cv_id: cv.id,
    model_version: parsed.model_version,
    analysis: parsed.analysis,
    ...(parsed.score !== undefined ? { score: parsed.score } : {}),
    disclaimer: 'Jawaban AI dapat keliru dan tidak menjamin hasil seleksi.',
  };
}
