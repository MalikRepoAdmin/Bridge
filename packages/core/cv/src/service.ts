import { createHash } from 'node:crypto';
import {
  AppError,
  validateCvUpload,
  type FileStorage,
  type TaskQueuePort,
} from '@bridge/shared';
import type {
  CvFileResponse,
  CvRepository,
  CvTaskAccepted,
  CvUploadContext,
  CvUploadInput,
} from './types.js';

const DEFAULT_SIGNED_URL_TTL_SECONDS = 300;

export interface CvServiceConfig {
  storage: FileStorage;
  taskQueue: TaskQueuePort;
  signedUrlTtlSeconds?: number;
  now?: () => Date;
}

export interface CvService {
  uploadCv(
    userId: string,
    input: CvUploadInput,
    context?: CvUploadContext,
  ): Promise<CvTaskAccepted>;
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

/**
 * Layanan modul CV (T-CV-02, TRD-03 §5.1):
 * - validasi berkas (ukuran/MIME/ekstensi/magic bytes) sebelum baris dibuat;
 * - buat baris `cvs` berstatus `pending` lalu unggah ke storage privat;
 * - simpan key opaque pada `cvs.file_url` (tidak pernah dikirim ke frontend);
 * - enqueue `parse_cv` dengan `idempotencyKey` deterministik dari `cvId` + hash isi;
 * - bila storage/antrean gagal, bersihkan baris/berkas dan kembalikan `503`.
 */
export function createCvService(repository: CvRepository, config: CvServiceConfig): CvService {
  const now = config.now ?? (() => new Date());
  const signedUrlTtlSeconds =
    config.signedUrlTtlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS;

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
