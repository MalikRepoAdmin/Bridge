import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  RiskAssessmentListQuerySchema,
  RiskClarificationRequestSchema,
  RiskReviewRequestSchema,
  type RiskAssessmentListQuery,
  type RiskClarificationRequest,
  type RiskModerationService,
  type RiskReviewRequest,
} from '@bridge/core/risk';
import type { PublicJobsRateLimiter } from '@bridge/core/jobs';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { validate } from '../../http/middleware/validate.js';
import { createPublicJobsRateLimitMiddleware } from '../../http/middleware/public-jobs-rate-limit.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IdParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID harus berupa UUID yang valid'),
});

type BodyValidated<T> = { validated?: { body?: T } };
type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated<T> = { validated?: { params?: T } };

function requireUser(req: Request): { id: string; role: string } {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
  return { id: req.user.id, role: req.user.role };
}

function getOptionalBody<T>(req: Request): T | undefined {
  return (req as Request & BodyValidated<T>).validated?.body;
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

function getParams<T>(req: Request): T {
  const params = (req as Request & ParamsValidated<T>).validated?.params;
  if (!params) throw AppError.validation('Validasi input gagal');
  return params;
}

export interface RiskRouterOptions {
  publicJobsRateLimiter?: PublicJobsRateLimiter;
}

export function createRiskRouter(
  riskService: RiskModerationService,
  authService: AuthService,
  options: RiskRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const employer = requireRole('employer');
  const admin = requireRole('admin');
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const publicDetailRateLimit = options.publicJobsRateLimiter
    ? createPublicJobsRateLimitMiddleware(options.publicJobsRateLimiter, 'detail')
    : passThrough;

  // T-GJR-04: assessment risiko terbaru untuk lowongan open.
  router.get(
    '/public/jobs/:id/risk',
    publicDetailRateLimit,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<{ id: string }>(req);
        const result = await riskService.getPublicJobRisk(params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-GJR-04: antrean tinjauan admin (filter level + paginasi).
  router.get(
    '/admin/risk-assessments',
    authenticate,
    admin,
    validate({ query: RiskAssessmentListQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<RiskAssessmentListQuery>(req);
        const result = await riskService.listAdminRiskAssessments(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-GJR-04: klarifikasi perusahaan pemilik lowongan.
  router.post(
    '/jobs/:id/risk-clarifications',
    authenticate,
    employer,
    validate({ params: IdParamsSchema, body: RiskClarificationRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<RiskClarificationRequest>(req);
        const result = await riskService.createJobRiskClarification(
          user.id,
          params.id,
          body,
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-GJR-04: tinjauan admin (catatan tindak lanjut; tidak menutup otomatis).
  router.post(
    '/admin/jobs/:id/risk-review',
    authenticate,
    admin,
    validate({ params: IdParamsSchema, body: RiskReviewRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getOptionalBody<RiskReviewRequest>(req);
        const result = await riskService.reviewJobRisk(user.id, params.id, body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
