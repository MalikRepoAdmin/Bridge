import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import type { CvService, CvUploadContext, CvUploadRateLimiter } from '@bridge/core/cv';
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

  // T-CV-02: signed URL berumur pendek untuk berkas privat (pemilik / HR pelamar).
  router.get(
    '/cvs/:id/file',
    authenticate,
    validate({ params: CvIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = (req as Request & ParamsValidated).validated?.params;
        if (!params) {
          throw AppError.validation('Validasi input gagal');
        }
        const result = await cvService.getCvFileUrl(user.id, user.role, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
