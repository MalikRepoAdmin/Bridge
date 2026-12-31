import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  CvBuilderRequestSchema,
  CvReviewUpdateSchema,
  ListMyCvsQuerySchema,
  type CvBuilderRequest,
  type CvReviewUpdate,
  type CvService,
  type CvUploadContext,
  type CvUploadRateLimiter,
  type ListMyCvsQuery,
} from '@bridge/core/cv';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { validate } from '../../http/middleware/validate.js';
import { createCvUploadRateLimitMiddleware } from '../../http/middleware/cv-upload-rate-limit.js';
import { uploadCvSingle } from './upload.middleware.js';

const CV_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CvIdParamsSchema = z.object({
  id: z.string().regex(CV_ID_PATTERN, 'ID harus berupa UUID yang valid'),
});

type CvIdParams = z.infer<typeof CvIdParamsSchema>;

type BodyValidated<T> = { validated?: { body?: T } };
type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated = { validated?: { params?: CvIdParams } };

interface MulterRequestFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

function requireUser(req: Request): { id: string; role: string } {
  if (!req.user) {
    throw AppError.unauthorized('Autentikasi diperlukan');
  }
  return { id: req.user.id, role: req.user.role };
}

function getBody<T>(req: Request): T {
  const body = (req as Request & BodyValidated<T>).validated?.body;
  if (body === undefined) throw AppError.validation('Validasi input gagal');
  return body;
}

function getQuery<T>(req: Request): T {
  const query = (req as Request & QueryValidated<T>).validated?.query;
  if (!query) throw AppError.validation('Validasi input gagal');
  return query;
}

function getParams(req: Request): CvIdParams {
  const params = (req as Request & ParamsValidated).validated?.params;
  if (!params) throw AppError.validation('Validasi input gagal');
  return params;
}

export interface CvRouterOptions {
  cvUploadRateLimiter?: CvUploadRateLimiter;
}

export function createCvRouter(
  cvService: CvService,
  authService: AuthService,
  options: CvRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const seeker = requireRole('seeker');
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const uploadRateLimit = options.cvUploadRateLimiter
    ? createCvUploadRateLimitMiddleware(options.cvUploadRateLimiter)
    : passThrough;

  // T-CV-02: unggah CV multipart (PDF/DOCX, maks 5 MB) — proses async parse_cv.
  router.post(
    '/cvs',
    authenticate,
    seeker,
    uploadRateLimit,
    uploadCvSingle,
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const file = (req as Request & { file?: MulterRequestFile }).file;
        if (!file) {
          throw AppError.validation('Berkas CV wajib diunggah', [
            {
              field: 'file',
              code: 'required',
              message: 'Unggah satu berkas PDF atau DOCX pada field "file"',
            },
          ]);
        }

        const startedAt = Date.now();
        const result = await cvService.uploadCv(
          user.id,
          {
            buffer: file.buffer,
            originalName: file.originalname,
            mimeType: file.mimetype,
          },
          {
            requestId: req.requestId,
            role: user.role,
          } satisfies CvUploadContext,
        );

        req.log?.info(
          {
            event: 'cv_uploaded',
            cv_id: result.cv_id,
            task_id: result.task_id,
            request_id: req.requestId ?? 'unknown',
            user_id: user.id,
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'cv_uploaded',
        );

        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-07: daftar CV milik pencari kerja (exclude soft-deleted).
  router.get(
    '/cvs',
    authenticate,
    seeker,
    validate({ query: ListMyCvsQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const query = getQuery<ListMyCvsQuery>(req);
        const result = await cvService.listMyCvs(user.id, query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-06: minta CV builder AI — proses async build_cv.
  router.post(
    '/cvs/builder',
    authenticate,
    seeker,
    uploadRateLimit,
    validate({ body: CvBuilderRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const body = getBody<CvBuilderRequest>(req);
        const result = await cvService.requestCvBuilder(user.id, body, {
          requestId: req.requestId,
          role: user.role,
        });
        req.log?.info(
          {
            event: 'cv_builder_requested',
            cv_id: result.cv_id,
            task_id: result.task_id,
            request_id: req.requestId ?? 'unknown',
            user_id: user.id,
          },
          'cv_builder_requested',
        );
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-07: metadata & status parsing CV milik sendiri.
  router.get(
    '/cvs/:id',
    authenticate,
    seeker,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const result = await cvService.getMyCv(user.id, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-07: hapus CV (soft delete bila dipakai lamaran; hard delete + berkas bila tidak).
  router.delete(
    '/cvs/:id',
    authenticate,
    seeker,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const result = await cvService.deleteCv(user.id, params.id);
        req.log?.info(
          {
            event: 'cv_deleted',
            cv_id: params.id,
            mode: result.mode,
            request_id: req.requestId ?? 'unknown',
            user_id: user.id,
          },
          'cv_deleted',
        );
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-04: lihat hasil ekstraksi CV untuk ditinjau.
  router.get(
    '/cvs/:id/review',
    authenticate,
    seeker,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const result = await cvService.getCvReview(user.id, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-04: simpan koreksi hasil ekstraksi sebelum approve (belum ke profil).
  router.put(
    '/cvs/:id/review',
    authenticate,
    seeker,
    validate({ params: CvIdParamsSchema, body: CvReviewUpdateSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const body = getBody<CvReviewUpdate>(req);
        const result = await cvService.updateCvReview(user.id, params.id, body);
        req.log?.info(
          {
            event: 'cv_review_updated',
            cv_id: params.id,
            request_id: req.requestId ?? 'unknown',
            user_id: user.id,
          },
          'cv_review_updated',
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-04: setujui CV, simpan ke profil, picu embedding & klasifikasi klaim.
  router.post(
    '/cvs/:id/approve',
    authenticate,
    seeker,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const result = await cvService.approveCv(user.id, params.id, {
          requestId: req.requestId,
          role: user.role,
        });
        req.log?.info(
          {
            event: 'cv_approved',
            cv_id: params.id,
            task_id: result.task_id,
            request_id: req.requestId ?? 'unknown',
            user_id: user.id,
          },
          'cv_approved',
        );
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-06: ekspor CV builder ke PDF.
  router.post(
    '/cvs/:id/export-pdf',
    authenticate,
    seeker,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const result = await cvService.exportCvPdf(user.id, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CV-02: signed URL berumur pendek untuk berkas privat (pemilik / HR pelamar).
  router.get(
    '/cvs/:id/file',
    authenticate,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams(req);
        const result = await cvService.getCvFileUrl(user.id, user.role, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
