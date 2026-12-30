import type { Logger } from 'pino';
import type { DraftCoverLetterPayload, TaskContext } from '@bridge/queue';
import {
  AI_ENDPOINTS,
  AiClient,
  AppError,
  sanitizeCandidateForAi,
} from '@bridge/shared';
import { recordAiFailure, recordAiSuccess } from './errors.js';
import type { WorkerSeekerProfile, WorkerTaskRepository } from './ports.js';
import {
  composeCvTextFromParsedData,
  composeCvTextFromProfile,
  composeJobForAi,
  prepareTextForAi,
  selectCandidateCv,
} from './text.js';
import { coverLetterResponseSchema, parseAiPayload } from './validation.js';

export interface DraftCoverLetterHandlerDeps {
  repo: Pick<
    WorkerTaskRepository,
    | 'findJobDetailById'
    | 'findCvById'
    | 'findSeekerProfileById'
    | 'findSeekerProfileByUserId'
  > &
    Partial<Pick<WorkerTaskRepository, 'findApplicationDraftById' | 'saveCoverLetterDraft'>>;
  aiClient: AiClient;
  logger?: Logger;
  now?: () => Date;
}

/**
 * Handler `draft_cover_letter` (T-LAM-03, TRD-06 §5.1):
 * panggil `POST /internal/v1/applications/cover-letter` dengan ringkasan CV
 * tersanitasi + detail lowongan. Hasil berupa usulan teks (tidak pernah
 * mengirim lamaran otomatis).
 */
export async function runDraftCoverLetter(
  payload: DraftCoverLetterPayload,
  context: TaskContext<'draft_cover_letter'>,
  deps: DraftCoverLetterHandlerDeps,
): Promise<Record<string, unknown>> {
  const jobId = typeof payload.jobId === 'string' ? payload.jobId.trim() : '';
  if (!jobId) {
    throw AppError.validation('Validasi payload draft_cover_letter gagal', [
      { field: 'jobId', code: 'required', message: 'jobId wajib diisi' },
    ]);
  }

  const job = await deps.repo.findJobDetailById(jobId);
  if (!job) {
    throw AppError.notFound('Lowongan tidak ditemukan');
  }
  if (job.status !== 'open') {
    throw AppError.conflict('Lowongan tidak berstatus open');
  }

  const requestedCvId =
    typeof payload.cvId === 'string' && payload.cvId.trim().length > 0
      ? payload.cvId.trim()
      : null;
  const requestedSeekerId =
    typeof payload.seekerId === 'string' && payload.seekerId.trim().length > 0
      ? payload.seekerId.trim()
      : null;

  let cvParsedData: unknown | null = null;
  let cvSeekerId: string | null = null;
  let cvId: string | null = requestedCvId;

  if (requestedCvId) {
    const cv = await deps.repo.findCvById(requestedCvId);
    if (!cv || cv.deletedAt) {
      throw AppError.notFound('CV tidak ditemukan');
    }
    cvParsedData = cv.parsedData;
    cvSeekerId = cv.seekerId;
  }

  let profile: WorkerSeekerProfile | null = null;
  const seekerId = requestedSeekerId ?? cvSeekerId;
  if (seekerId) {
    profile = await deps.repo.findSeekerProfileById(seekerId);
    if (!profile) {
      throw AppError.notFound('Profil pelamar tidak ditemukan');
    }
  } else {
    profile = await deps.repo.findSeekerProfileByUserId(context.userId);
    if (!profile) {
      throw AppError.notFound('Profil pelamar tidak ditemukan');
    }
  }

  if (requestedCvId && cvSeekerId && cvSeekerId !== profile.id) {
    throw AppError.forbidden('CV bukan milik pelamar yang meminta surat lamaran');
  }

  if (!cvId) {
    const selectedCv = selectCandidateCv(profile);
    cvId = selectedCv?.id ?? null;
  }
  if (!cvParsedData) {
    const selectedCv = cvId ? profile.cvs.find((item) => item.id === cvId) : undefined;
    cvParsedData = selectedCv?.parsedData ?? selectCandidateCv(profile)?.parsedData ?? null;
  }

  const rawSummary =
    composeCvTextFromParsedData(cvParsedData) || composeCvTextFromProfile(profile);
  const cvSummary = prepareTextForAi(rawSummary);
  if (!cvSummary) {
    throw AppError.validation('Ringkasan CV kosong untuk membuat surat lamaran', [
      {
        field: 'cv_summary',
        code: 'CV_SUMMARY_EMPTY',
        message: 'Data profil/CV pelamar belum cukup untuk membuat surat lamaran',
      },
    ]);
  }

  const jobForAi = sanitizeCandidateForAi(composeJobForAi(job)) as Record<string, unknown>;

  let response;
  try {
    response = await deps.aiClient.post<unknown>(
      AI_ENDPOINTS.coverLetter,
      { cv_summary: cvSummary, job: jobForAi },
      {
        task: 'cover_letter',
        requestId: context.requestId,
        signal: context.signal,
      },
    );
    recordAiSuccess(context, response);
  } catch (error) {
    recordAiFailure(context, error);
    throw error;
  }

  const parsed = parseAiPayload(coverLetterResponseSchema, response.data, 'cover_letter');

  const draftId =
    typeof payload.draftId === 'string' && payload.draftId.trim().length > 0
      ? payload.draftId.trim()
      : null;

  if (draftId && typeof deps.repo.findApplicationDraftById === 'function') {
    const draft = await deps.repo.findApplicationDraftById(draftId);
    if (!draft) {
      throw AppError.notFound('Draf lamaran tidak ditemukan');
    }
    if (draft.seekerId !== profile.id || draft.jobId !== job.id) {
      throw AppError.forbidden('Draf lamaran bukan milik pelamar/lowongan ini');
    }
    if (typeof deps.repo.saveCoverLetterDraft === 'function') {
      await deps.repo.saveCoverLetterDraft({
        draftId,
        text: parsed.text,
        modelVersion: parsed.model_version,
        now: (deps.now ?? (() => new Date()))(),
      });
    }
  }

  deps.logger?.info(
    {
      event: 'draft_cover_letter_completed',
      task_id: context.taskId,
      request_id: context.requestId,
      job_id: job.id,
      cv_id: cvId,
      draft_id: draftId,
      model_version: parsed.model_version,
    },
    'draft_cover_letter selesai',
  );

  return {
    job_id: job.id,
    cv_id: cvId,
    draft_id: draftId,
    model_version: parsed.model_version,
    text: parsed.text,
  };
}
