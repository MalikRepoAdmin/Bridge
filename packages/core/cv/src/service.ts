import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import {
  AppError,
  DEFAULT_CV_TEXT_MAX_CHARS,
  extractCvText,
  validateCvUpload,
  type FileStorage,
  type TaskQueuePort,
} from '@bridge/shared';
import {
  CvBuilderDraftSchema,
  CvExtractionSchema,
  CvReviewUpdateSchema,
  type CvReviewUpdate,
} from './schemas.js';
import {
  computeEmptyFields,
  validateCvForProfileMerge,
} from './review.js';
import { buildCvPdfBuffer } from './pdf-export.js';
import type {
  CvBuilderInput,
  CvExtractionData,
  CvFileResponse,
  CvListResponse,
  CvProfileMerger,
  CvRecord,
  CvRepository,
  CvResponse,
  CvReviewResponse,
  CvTaskAccepted,
  CvUploadContext,
  CvUploadInput,
} from './types.js';

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;

export interface CvServiceConfig {
  storage: FileStorage;
  taskQueue: TaskQueuePort;
  /** Port sinkronisasi hasil CV yang disetujui ke profil (TRD-02/03). */
  profileMerger?: CvProfileMerger;
  signedUrlTtlSeconds?: number;
  now?: () => Date;
}

export interface CvService {
  uploadCv(
    userId: string,
    input: CvUploadInput,
    context?: CvUploadContext,
  ): Promise<CvTaskAccepted>;
  listMyCvs(
    userId: string,
    query: { page: number; limit: number },
  ): Promise<CvListResponse>;
  getMyCv(userId: string, cvId: string): Promise<CvResponse>;
  requestCvBuilder(
    userId: string,
    input?: CvBuilderInput,
    context?: CvUploadContext,
  ): Promise<CvTaskAccepted>;
  getCvReview(userId: string, cvId: string): Promise<CvReviewResponse>;
  updateCvReview(
    userId: string,
    cvId: string,
    input: CvReviewUpdate,
  ): Promise<CvReviewResponse>;
  approveCv(
    userId: string,
    cvId: string,
    context?: CvUploadContext,
  ): Promise<{ task_id: string }>;
  exportCvPdf(userId: string, cvId: string): Promise<CvFileResponse>;
  deleteCv(
    userId: string,
    cvId: string,
  ): Promise<{ mode: 'soft' | 'hard' }>;
  getCvFileUrl(userId: string, role: string, cvId: string): Promise<CvFileResponse>;
}

function dependencyUnavailable(
  message: string,
  field: string,
  code: string,
  cause: unknown,
): AppError {
  return new AppError('INTERNAL_ERROR', message, {
    status: 503,
    details: [{ field, code, message }],
    cause,
  });
}

function zodValidationError(
  error: ZodError,
  prefix: string,
  message = 'Validasi data CV gagal',
): AppError {
  return AppError.validation(
    message,
    error.issues.map((issue) => ({
      field: [prefix, ...issue.path.map(String)].filter(Boolean).join('.'),
      code: issue.code,
      message: issue.message,
    })),
  );
}

function sanitizeCvFileName(originalName?: string): string | null {
  if (!originalName) return null;
  const base = originalName
    .split(/[\\/]/)
    .pop()
    ?.replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  if (!base) return null;
  return base.slice(0, 255);
}

function toCvResponse(record: CvRecord): CvResponse {
  return {
    id: record.id,
    seeker_id: record.seekerId,
    source: record.source,
    parse_status: record.parseStatus,
    parsed_data: record.parsedData,
    embedding_model_version: record.embeddingModelVersion,
    created_at: record.createdAt.toISOString(),
    deleted_at: record.deletedAt ? record.deletedAt.toISOString() : null,
  };
}

function toCvReviewResponse(
  cvId: string,
  parseStatus: CvRecord['parseStatus'],
  parsedData: unknown | null,
  sourceText: string | null = null,
): CvReviewResponse {
  return {
    cv_id: cvId,
    parse_status: parseStatus,
    parsed_data: (parsedData ?? null) as CvExtractionData | null,
    source_text: sourceText,
    empty_fields: computeEmptyFields(parsedData),
  };
}

function cvNotReadyError(): AppError {
  return new AppError('CONFLICT', 'CV belum siap ditinjau', {
    status: 409,
    details: [
      {
        field: 'parse_status',
        code: 'CV_NOT_READY',
        message: 'Hasil ekstraksi CV belum berstatus success',
      },
    ],
  });
}

function cvVersionHash(parsedData: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(parsedData))
    .digest('hex');
}

/**
 * Layanan modul CV (TRD-03):
 * - T-CV-02: unggah CV multipart + enqueue `parse_cv` + signed URL;
 * - T-CV-04: tinjau (`GET/PUT /cvs/{id}/review`) + approve (merge field
 *   terpilih ke profil, simpan `parsed_data`, enqueue `embed_cv` &
 *   `classify_claims`);
 * - T-CV-06: CV builder (`POST /cvs/builder`) + ekspor PDF;
 * - T-CV-07: daftar/detail CV, hapus CV (soft delete bila dipakai lamaran,
 *   hard delete + hapus berkas bila belum dipakai).
 */
export function createCvService(repository: CvRepository, config: CvServiceConfig): CvService {
  const now = config.now ?? (() => new Date());
  const signedUrlTtlSeconds =
    config.signedUrlTtlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;

  async function findOwnedCv(userId: string, cvId: string): Promise<CvRecord> {
    const cv = await repository.findCvById(cvId);
    if (!cv || cv.deletedAt) {
      throw AppError.notFound('CV tidak ditemukan');
    }
    if (cv.seekerUserId !== userId) {
      throw AppError.forbidden('Anda tidak memiliki akses ke CV ini');
    }
    return cv;
  }

  function requireSaveParsedData(): NonNullable<CvRepository['saveParsedData']> {
    if (typeof repository.saveParsedData !== 'function') {
      throw AppError.internal('Repositori CV tidak mendukung penyimpanan parsed_data');
    }
    return repository.saveParsedData.bind(repository);
  }

  async function resolveSourceText(cv: CvRecord): Promise<string | null> {
    if (!cv.fileUrl || typeof config.storage.downloadPrivate !== 'function') {
      return null;
    }
    try {
      const buffer = await config.storage.downloadPrivate(cv.fileUrl);
      const extracted = extractCvText(buffer).slice(0, DEFAULT_CV_TEXT_MAX_CHARS).trim();
      return extracted.length > 0 ? extracted : null;
    } catch {
      // Sumber teks bersifat pelengkap tampilan tinjau; kegagalan unduh tidak
      // boleh menggagalkan endpoint review.
      return null;
    }
  }

  return {
    async uploadCv(userId, input, context = {}): Promise<CvTaskAccepted> {
      const validated = validateCvUpload({
        buffer: input.buffer,
        originalName: input.originalName,
        mimeType: input.mimeType,
      });

      const seekerId = await repository.ensureSeekerProfileId(userId);
      const cv = await repository.createCv({
        seekerId,
        source: 'upload',
        parseStatus: 'pending',
        fileName: sanitizeCvFileName(input.originalName),
        createdAt: now(),
      });

      let uploaded;
      try {
        uploaded = await config.storage.uploadPrivate(input.buffer, {
          cvId: cv.id,
          originalName: input.originalName,
          mimeType: input.mimeType,
          extension: validated.extension,
        });
      } catch (error) {
        await repository.deleteCv(cv.id).catch(() => undefined);
        throw dependencyUnavailable(
          'Gagal mengunggah berkas CV. Silakan coba lagi.',
          'file',
          'storage_unavailable',
          error,
        );
      }

      try {
        await repository.updateFileUrl(cv.id, uploaded.key);
      } catch (error) {
        await config.storage.delete(uploaded.key).catch(() => undefined);
        await repository.deleteCv(cv.id).catch(() => undefined);
        throw new AppError('INTERNAL_ERROR', 'Gagal menyimpan metadata berkas CV.', {
          status: 500,
          cause: error,
        });
      }

      const uploadHash = createHash('sha256').update(input.buffer).digest('hex');
      const requestId = context.requestId?.trim() || 'cv-upload';
      const role = context.role?.trim() || 'seeker';

      let enqueued;
      try {
        enqueued = await config.taskQueue.enqueue({
          name: 'parse_cv',
          payload: {
            cvId: cv.id,
            fileKey: uploaded.key,
            uploadHash,
          },
          userId,
          role,
          requestId,
          idempotencyKey: `parse_cv_${cv.id}_${uploadHash}`,
        });
      } catch (error) {
        await config.storage.delete(uploaded.key).catch(() => undefined);
        await repository.deleteCv(cv.id).catch(() => undefined);
        throw dependencyUnavailable(
          'Gagal menjadwalkan pemrosesan CV. Silakan coba lagi.',
          'task',
          'queue_unavailable',
          error,
        );
      }

      return {
        task_id: enqueued.taskId,
        cv_id: cv.id,
      };
    },

    async listMyCvs(userId, query): Promise<CvListResponse> {
      const seekerId = await repository.ensureSeekerProfileId(userId);
      if (typeof repository.listCvsBySeekerId !== 'function') {
        return {
          data: [],
          meta: { page: query.page, limit: query.limit, total: 0 },
        };
      }
      const result = await repository.listCvsBySeekerId(seekerId, query);
      return {
        data: result.data.map(toCvResponse),
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async getMyCv(userId, cvId): Promise<CvResponse> {
      const cv = await findOwnedCv(userId, cvId);
      return toCvResponse(cv);
    },

    async requestCvBuilder(userId, _input = {}, context = {}): Promise<CvTaskAccepted> {
      const seekerId = await repository.ensureSeekerProfileId(userId);
      const cv = await repository.createCv({
        seekerId,
        source: 'builder',
        parseStatus: 'pending',
        createdAt: now(),
      });

      const requestId = context.requestId?.trim() || 'cv-builder';
      const role = context.role?.trim() || 'seeker';

      let enqueued;
      try {
        enqueued = await config.taskQueue.enqueue({
          name: 'build_cv',
          payload: { cvId: cv.id, profileId: seekerId },
          userId,
          role,
          requestId,
          idempotencyKey: `build_cv_${cv.id}`,
        });
      } catch (error) {
        await repository.deleteCv(cv.id).catch(() => undefined);
        throw dependencyUnavailable(
          'Gagal menjadwalkan penyusunan CV. Silakan coba lagi.',
          'task',
          'queue_unavailable',
          error,
        );
      }

      // Catatan: `target_role` saat ini bersifat metadata opsional kontrak;
      // worker `build_cv` menyusun CV dari data profil yang tersimpan.
      return {
        task_id: enqueued.taskId,
        cv_id: cv.id,
      };
    },

    async getCvReview(userId, cvId): Promise<CvReviewResponse> {
      const cv = await findOwnedCv(userId, cvId);
      if (cv.parseStatus !== 'success') {
        throw cvNotReadyError();
      }
      return toCvReviewResponse(
        cv.id,
        cv.parseStatus,
        cv.parsedData,
        await resolveSourceText(cv),
      );
    },

    async updateCvReview(userId, cvId, input): Promise<CvReviewResponse> {
      const cv = await findOwnedCv(userId, cvId);
      if (cv.parseStatus !== 'success') {
        throw cvNotReadyError();
      }

      const parsedInput = CvReviewUpdateSchema.safeParse(input);
      if (!parsedInput.success) {
        throw zodValidationError(parsedInput.error, '', 'Validasi hasil ekstraksi CV gagal');
      }

      const saved = await requireSaveParsedData()(cv.id, parsedInput.data.parsed_data);
      return toCvReviewResponse(
        cv.id,
        saved?.parseStatus ?? cv.parseStatus,
        parsedInput.data.parsed_data,
        await resolveSourceText(saved ?? cv),
      );
    },

    async approveCv(userId, cvId, context = {}): Promise<{ task_id: string }> {
      const cv = await findOwnedCv(userId, cvId);
      if (cv.parseStatus !== 'success') {
        throw cvNotReadyError();
      }
      if (cv.parsedData === null || cv.parsedData === undefined) {
        throw AppError.validation('Data hasil ekstraksi CV kosong', [
          {
            field: 'parsed_data',
            code: 'parsed_data_required',
            message: 'parsed_data wajib tersedia sebelum approve',
          },
        ]);
      }

      const parsed = CvExtractionSchema.safeParse(cv.parsedData);
      let extractionData: CvExtractionData | null = null;
      if (parsed.success) {
        const mergeIssues = validateCvForProfileMerge(parsed.data);
        if (mergeIssues.length > 0) {
          throw AppError.validation(
            'Data CV belum lengkap untuk disimpan ke profil',
            mergeIssues,
          );
        }
        extractionData = parsed.data;
      } else {
        // CV builder dapat menyimpan draf keluaran AI (`summary/sections/missing_info`)
        // sebelum pengguna meninjau/mengoreksi ke bentuk ekstraksi terstruktur.
        const builderDraft = CvBuilderDraftSchema.safeParse(cv.parsedData);
        if (cv.source !== 'builder' || !builderDraft.success) {
          throw zodValidationError(parsed.error, 'parsed_data', 'Validasi hasil ekstraksi CV gagal');
        }
      }

      if (!config.profileMerger) {
        throw AppError.internal('Profile merger belum dikonfigurasi untuk modul CV');
      }

      if (extractionData) {
        await config.profileMerger.mergeFromCv(userId, extractionData);
      }
      await requireSaveParsedData()(cv.id, cv.parsedData);

      const version = cvVersionHash(cv.parsedData);
      const requestId = context.requestId?.trim() || 'cv-approve';
      const role = context.role?.trim() || 'seeker';
      const actor = { userId, role, requestId };

      let embedTask;
      try {
        embedTask = await config.taskQueue.enqueue({
          name: 'embed_cv',
          payload: { cvId: cv.id, cvVersion: version },
          ...actor,
          idempotencyKey: `embed_cv_${cv.id}_${version}`,
        });
      } catch (error) {
        throw dependencyUnavailable(
          'Gagal menjadwalkan embedding CV. Silakan coba lagi.',
          'task',
          'queue_unavailable',
          error,
        );
      }

      try {
        await config.taskQueue.enqueue({
          name: 'classify_claims',
          payload: { cvId: cv.id, cvVersion: version },
          ...actor,
          idempotencyKey: `classify_claims_${cv.id}_${version}`,
        });
      } catch (error) {
        throw dependencyUnavailable(
          'Gagal menjadwalkan klasifikasi klaim CV. Silakan coba lagi.',
          'task',
          'queue_unavailable',
          error,
        );
      }

      return { task_id: embedTask.taskId };
    },

    async exportCvPdf(userId, cvId): Promise<CvFileResponse> {
      const cv = await findOwnedCv(userId, cvId);
      if (cv.source !== 'builder') {
        throw AppError.validation('Hanya CV builder yang dapat diekspor ke PDF', [
          {
            field: 'source',
            code: 'CV_NOT_BUILDER',
            message: 'Ekspor PDF hanya tersedia untuk CV hasil CV builder',
          },
        ]);
      }
      if (cv.parseStatus !== 'success' || cv.parsedData === null) {
        throw AppError.validation('CV builder belum siap diekspor', [
          {
            field: 'parse_status',
            code: 'CV_NOT_READY',
            message: 'CV builder harus berstatus success sebelum diekspor',
          },
        ]);
      }

      const parsed = CvExtractionSchema.safeParse(cv.parsedData);
      if (!parsed.success) {
        const builderDraft = CvBuilderDraftSchema.safeParse(cv.parsedData);
        if (cv.source !== 'builder' || !builderDraft.success) {
          throw zodValidationError(parsed.error, 'parsed_data', 'Validasi hasil CV gagal');
        }
      }

      const pdfBuffer = buildCvPdfBuffer(cv.parsedData);
      const previousFileUrl = cv.fileUrl;

      let uploaded;
      try {
        uploaded = await config.storage.uploadPrivate(pdfBuffer, {
          cvId: cv.id,
          originalName: 'cv-builder.pdf',
          mimeType: 'application/pdf',
          extension: 'pdf',
        });
      } catch (error) {
        throw dependencyUnavailable(
          'Gagal membuat berkas PDF CV. Silakan coba lagi.',
          'file',
          'storage_unavailable',
          error,
        );
      }

      try {
        await repository.updateFileUrl(cv.id, uploaded.key);
      } catch (error) {
        await config.storage.delete(uploaded.key).catch(() => undefined);
        throw new AppError('INTERNAL_ERROR', 'Gagal menyimpan metadata berkas PDF CV.', {
          status: 500,
          cause: error,
        });
      }

      if (previousFileUrl && previousFileUrl !== uploaded.key) {
        await config.storage.delete(previousFileUrl).catch(() => undefined);
      }

      let url: string;
      try {
        url = await config.storage.getSignedUrl(uploaded.key, signedUrlTtlSeconds);
      } catch (error) {
        throw new AppError('INTERNAL_ERROR', 'Gagal membuat signed URL berkas PDF CV.', {
          status: 500,
          cause: error,
        });
      }

      return {
        url,
        expires_at: new Date(now().getTime() + signedUrlTtlSeconds * 1000).toISOString(),
      };
    },

    async deleteCv(userId, cvId): Promise<{ mode: 'soft' | 'hard' }> {
      const cv = await findOwnedCv(userId, cvId);

      const usedInApplication =
        typeof repository.hasApplications === 'function'
          ? await repository.hasApplications(cv.id)
          : false;

      if (usedInApplication) {
        if (typeof repository.softDeleteCv !== 'function') {
          throw AppError.internal('Repositori CV tidak mendukung soft delete');
        }
        await repository.softDeleteCv(cv.id, now());
        return { mode: 'soft' };
      }

      if (cv.fileUrl) {
        try {
          await config.storage.delete(cv.fileUrl);
        } catch (error) {
          throw dependencyUnavailable(
            'Gagal menghapus berkas CV. Silakan coba lagi.',
            'file',
            'storage_unavailable',
            error,
          );
        }
      }

      await repository.deleteCv(cv.id);
      return { mode: 'hard' };
    },

    async getCvFileUrl(userId, role, cvId): Promise<CvFileResponse> {
      const cv = await repository.findCvById(cvId);
      if (!cv) {
        throw AppError.notFound('CV tidak ditemukan');
      }

      let allowed = cv.seekerUserId === userId;
      if (!allowed && role === 'employer') {
        allowed = await repository.hasHrAccessToCv(userId, cvId);
      }

      if (!allowed) {
        throw AppError.forbidden('Anda tidak memiliki akses ke berkas CV ini');
      }

      if (!cv.fileUrl) {
        throw AppError.notFound('Berkas CV tidak ditemukan');
      }

      let url: string;
      try {
        url = await config.storage.getSignedUrl(cv.fileUrl, signedUrlTtlSeconds);
      } catch (error) {
        throw new AppError('INTERNAL_ERROR', 'Gagal membuat signed URL berkas CV.', {
          status: 500,
          cause: error,
        });
      }

      return {
        url,
        expires_at: new Date(now().getTime() + signedUrlTtlSeconds * 1000).toISOString(),
      };
    },
  };
}
