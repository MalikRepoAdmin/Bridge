import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import type { MatchingRankingService } from '@bridge/core/matching';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { validate } from '../../http/middleware/validate.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MatchingJobIdParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID harus berupa UUID yang valid'),
});

const JobActionParamsSchema = z.object({
  jobId: z.string().regex(UUID_PATTERN, 'jobId harus berupa UUID yang valid'),
});

const MatchingCandidateDetailParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID harus berupa UUID yang valid'),
  seekerId: z.string().regex(UUID_PATTERN, 'seekerId harus berupa UUID yang valid'),
});

const MatchingPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const CandidateListQuerySchema = MatchingPaginationSchema.extend({
  mandatory_status: z.enum(['all_met', 'not_met', 'unknown']).optional(),
});

const CompareQuerySchema = z.object({
  seekers: z
    .string()
    .trim()
    .min(1, 'seekers wajib diisi')
    .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean))
    .refine((ids) => ids.length > 0, { message: 'seekers wajib diisi' })
    .refine((ids) => ids.every((id) => UUID_PATTERN.test(id)), {
      message: 'Setiap seeker ID harus berupa UUID yang valid',
    }),
});

type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated<T> = { validated?: { params?: T } };

function requireUser(req: Request): { id: string; role: string } {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
  return { id: req.user.id, role: req.user.role };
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

export function createMatchingRouter(
  matchingService: MatchingRankingService,
  authService: AuthService,
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const seeker = requireRole('seeker');
  const employer = requireRole('employer');

  // ---------- T-MAT-08: rekomendasi lowongan seeker ----------

  router.get(
    '/me/recommendations',
    authenticate,
    seeker,
    validate({ query: MatchingPaginationSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const result = await matchingService.getMyRecommendations(
          user.id,
          getQuery<{ page: number; limit: number }>(req),
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/me/recommendations/refresh',
    authenticate,
    seeker,
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const result = await matchingService.refreshMyRecommendations(user.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- Bookmark (Simpan) & Dismiss (Lewati) lowongan ----------

  router.post(
    '/me/saved-jobs/:jobId',
    authenticate,
    seeker,
    validate({ params: JobActionParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ jobId: string }>(req);
        const result = await matchingService.saveJob(user.id, params.jobId);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/me/saved-jobs/:jobId',
    authenticate,
    seeker,
    validate({ params: JobActionParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ jobId: string }>(req);
        const result = await matchingService.unsaveJob(user.id, params.jobId);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/me/dismissed-jobs/:jobId',
    authenticate,
    seeker,
    validate({ params: JobActionParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ jobId: string }>(req);
        const result = await matchingService.dismissJob(user.id, params.jobId);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/me/dismissed-jobs/:jobId',
    authenticate,
    seeker,
    validate({ params: JobActionParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ jobId: string }>(req);
        const result = await matchingService.undismissJob(user.id, params.jobId);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-MAT-08: ranking & detail kandidat HR ----------

  router.get(
    '/jobs/:id/candidates',
    authenticate,
    employer,
    validate({ params: MatchingJobIdParamsSchema, query: CandidateListQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await matchingService.listJobCandidates(
          user.id,
          params.id,
          getQuery<{ page: number; limit: number; mandatory_status?: 'all_met' | 'not_met' | 'unknown' }>(req),
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/jobs/:id/candidates/:seekerId',
    authenticate,
    employer,
    validate({ params: MatchingCandidateDetailParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string; seekerId: string }>(req);
        const result = await matchingService.getJobCandidateDetail(
          user.id,
          params.id,
          params.seekerId,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/jobs/:id/compare',
    authenticate,
    employer,
    validate({ params: MatchingJobIdParamsSchema, query: CompareQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const query = getQuery<{ seekers: string[] }>(req);
        const result = await matchingService.compareJobCandidates(
          user.id,
          params.id,
          query.seekers,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/jobs/:id/rematch',
    authenticate,
    employer,
    validate({ params: MatchingJobIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await matchingService.rematchJob(user.id, params.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
