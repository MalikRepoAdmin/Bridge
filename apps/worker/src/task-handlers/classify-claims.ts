import type { Logger } from 'pino';
import type { ClassifyClaimsPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
  sanitizeCandidateForAi,
  type FileStorage,
} from '@bridge/shared';
import { recordAiFailure, recordAiSuccess } from './errors.js';
import { CvTextExtractionError, extractCvText } from './extract-cv-text.js';
import type { WorkerTaskRepository } from './ports.js';
import {
  asRecord,
  composeCvTextFromParsedData,
  composeCvTextFromProfile,
  prepareTextForAi,
} from './text.js';
import { claimSplitResponseSchema, parseAiPayload } from './validation.js';

export interface ClassifyClaimsHandlerDeps {
  repo: Pick<WorkerTaskRepository, 'findCvById' | 'listCvClaims' | 'createCvClaim'> &
    Partial<Pick<WorkerTaskRepository, 'findSeekerProfileById'>>;
  aiClient: AiClient;
  storage?: FileStorage;
  logger?: Logger;
}

function normalizeClaimKey(claimType: string, claimText: string): string {
  return `${claimType}:${claimText.trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

/**
 * Handler `classify_claims` (T-CLM-02, TRD-11 §4.1): pecah CV menjadi klaim
 * lewat `POST /internal/v1/claims/split`. Status dari LLM diabaikan — semua
 * klaim baru selalu `UNVERIFIED_CLAIM` (FR-CLM-02, AC-21), dengan deduplikasi
 * per `(cvId, claim_type, normalized claim_text)`.
 */
export async function runClassifyClaims(
  payload: ClassifyClaimsPayload,
  context: TaskContext<'classify_claims'>,
  deps: ClassifyClaimsHandlerDeps,
): Promise<Record<string, unknown>> {
  const cvId = typeof payload.cvId === 'string' ? payload.cvId.trim() : '';
  if (!cvId) {
    throw AppError.validation('Validasi payload classify_claims gagal', [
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
    throw AppError.validation('Teks CV kosong untuk pemecahan klaim', [
      {
        field: 'cvId',
        code: 'CV_TEXT_EMPTY',
        message: 'Teks CV yang disetujui tidak tersedia',
      },
    ]);
  }

  const parsedDataRecord = asRecord(cv.parsedData);
  const body: Record<string, unknown> = { cv_text: cvText };
  if (parsedDataRecord) {
    body.parsed_data = sanitizeCandidateForAi(parsedDataRecord);
  }

  let response;
  try {
    response = await deps.aiClient.post<unknown>(
      AI_ENDPOINTS.claimsSplit,
      body,
      {
        task: 'claim_split',
        requestId: context.requestId,
        signal: context.signal,
      },
    );
    recordAiSuccess(context, response);
  } catch (error) {
    recordAiFailure(context, error);
    throw error;
  }

  const parsed = parseAiPayload(claimSplitResponseSchema, response.data, 'classify_claims');

  const existingClaims = await deps.repo.listCvClaims(cvId);
  const seen = new Set(
    existingClaims.map((claim) => normalizeClaimKey(claim.claimType, claim.claimText)),
  );

  let inserted = 0;
  let skipped = 0;

  for (const claim of parsed.claims) {
    const claimText = claim.claim_text.trim();
    const key = normalizeClaimKey(claim.claim_type, claimText);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    await deps.repo.createCvClaim({
      cvId,
      claimType: claim.claim_type,
      claimText,
      status: 'UNVERIFIED_CLAIM',
      sourceQuote: claim.source_quote.trim(),
    });
    inserted += 1;
  }

  deps.logger?.info(
    {
      event: 'classify_claims_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      cv_id: cvId,
      model_version: parsed.model_version,
      total: parsed.claims.length,
      inserted,
      skipped,
    },
    'classify_claims selesai',
  );

  return {
    cv_id: cvId,
    model_version: parsed.model_version,
    total: parsed.claims.length,
    inserted,
    skipped,
  };
}
