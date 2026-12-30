import type { Logger } from 'pino';
import type { ParseCvPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
  type FileStorage,
  MAX_CV_FILE_SIZE_BYTES,
} from '@bridge/shared';
import {
  isFinalAttempt,
  isPermanentTaskError,
  recordAiFailure,
  recordAiSuccess,
} from './errors.js';
import { CvTextExtractionError, extractCvText } from './extract-cv-text.js';
import type { WorkerTaskRepository } from './ports.js';
import { prepareTextForAi } from './text.js';
import { cvParseResponseSchema, parseAiPayload } from './validation.js';

export interface ParseCvHandlerDeps {
  repo: Pick<WorkerTaskRepository, 'findCvById' | 'updateCvParseStatus' | 'saveCvParsedData'>;
  storage: FileStorage;
  aiClient: AiClient;
  logger?: Logger;
}

function extractionError(error: CvTextExtractionError): AppError {
  return AppError.validation(error.message, [
    { field: 'file', code: error.code, message: error.message },
  ]);
}

/**
 * Handler `parse_cv` (T-CV-03, TRD-03 §5.2):
 * unduh berkas privat → ekstrak teks PDF/DOCX → panggil `POST /internal/v1/cv/parse`
 * → validasi skema → simpan `parsed_data` & `parse_status`.
 */
export async function runParseCv(
  payload: ParseCvPayload,
  context: TaskContext<'parse_cv'>,
  deps: ParseCvHandlerDeps,
): Promise<Record<string, unknown>> {
  const cvId = typeof payload.cvId === 'string' ? payload.cvId.trim() : '';
  if (!cvId) {
    throw AppError.validation('Validasi payload parse_cv gagal', [
      { field: 'cvId', code: 'required', message: 'cvId wajib diisi' },
    ]);
  }

  const existing = await deps.repo.findCvById(cvId);
  if (!existing || existing.deletedAt) {
    throw AppError.notFound('CV tidak ditemukan');
  }

  if (existing.parseStatus === 'success' && existing.parsedData !== null) {
    return { cv_id: cvId, parse_status: 'success', skipped: true };
  }

  await deps.repo.updateCvParseStatus(cvId, 'processing');

  try {
    const fileKey =
      (typeof payload.fileKey === 'string' && payload.fileKey.trim().length > 0
        ? payload.fileKey.trim()
        : null) ?? existing.fileUrl;
    if (!fileKey) {
      throw AppError.validation('Berkas CV tidak tersedia', [
        { field: 'file', code: 'file_not_found', message: 'Referensi berkas CV kosong' },
      ]);
    }
    if (typeof deps.storage.downloadPrivate !== 'function') {
      throw AppError.internal('Adapter storage tidak mendukung unduhan berkas privat');
    }

    const buffer = await deps.storage.downloadPrivate(fileKey);
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw AppError.validation('Berkas CV kosong', [
        { field: 'file', code: 'empty_file', message: 'Berkas CV kosong atau tidak dapat dibaca' },
      ]);
    }
    if (buffer.length > MAX_CV_FILE_SIZE_BYTES) {
      throw AppError.validation('Ukuran berkas CV melebihi batas 5 MB', [
        { field: 'file', code: 'too_large', message: 'Ukuran berkas maksimal 5 MB' },
      ]);
    }

    let extracted: string;
    try {
      extracted = extractCvText(buffer);
    } catch (error) {
      if (error instanceof CvTextExtractionError) {
        throw extractionError(error);
      }
      throw error;
    }

    const text = prepareTextForAi(extracted);
    if (!text) {
      throw AppError.validation('Teks CV tidak dapat diekstrak', [
        {
          field: 'file',
          code: 'CV_TEXT_EMPTY',
          message: 'Tidak ada teks yang dapat diekstrak dari berkas CV',
        },
      ]);
    }

    let response;
    try {
      response = await deps.aiClient.post<unknown>(
        AI_ENDPOINTS.cvParse,
        { text },
        {
          task: 'cv_parse',
          requestId: context.requestId,
          signal: context.signal,
        },
      );
      recordAiSuccess(context, response);
    } catch (error) {
      recordAiFailure(context, error);
      throw error;
    }

    const parsed = parseAiPayload(cvParseResponseSchema, response.data, 'cv_parse');
    await deps.repo.saveCvParsedData(cvId, parsed.data, 'success');

    deps.logger?.info(
      {
        event: 'parse_cv_completed',
        task_id: context.taskId,
        request_id: context.requestId,
        cv_id: cvId,
        model_version: parsed.model_version,
      },
      'parse_cv selesai',
    );

    return {
      cv_id: cvId,
      parse_status: 'success',
      model_version: parsed.model_version,
    };
  } catch (error) {
    if (isPermanentTaskError(error) || isFinalAttempt(context)) {
      await deps.repo.updateCvParseStatus(cvId, 'failed').catch(() => undefined);
    }
    throw error;
  }
}
