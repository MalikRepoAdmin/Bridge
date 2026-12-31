import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  JobCriteriaUpdateSchema,
  JobIdParamsSchema,
  JobInputSchema,
  JobSkillsUpdateSchema,
  ListMyJobsQuerySchema,
  SearchPublicJobsQuerySchema,
  type JobAnalyzeRateLimiter,
  type JobCriteriaUpdate,
  type JobIdParams,
  type JobInput,
  type JobSkillsUpdate,
  type JobsService,
  type ListMyJobsQuery,
  type PublicJobsRateLimiter,
  type SearchPublicJobsQuery,
} from '@bridge/core/jobs';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { createJobAnalyzeRateLimitMiddleware } from '../../http/middleware/job-analyze-rate-limit.js';
import { createPublicJobsRateLimitMiddleware } from '../../http/middleware/public-jobs-rate-limit.js';

type BodyValidated<T> = { validated?: { body?: T } };
type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated<T> = { validated?: { params?: T } };

function getBody<T>(req: Request): T {
  const body = (req as Request & BodyValidated<T>).validated?.body;
  if (!body) throw AppError.validation('Validasi input gagal');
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

function requireUser(req: Request): { id: string; role: string } {
  if (!req.user) {
    throw AppError.unauthorized('Autentikasi diperlukan');
  }
  return { id: req.user.id, role: req.user.role };
}

export interface JobsRouterOptions {
  publicJobsRateLimiter?: PublicJobsRateLimiter;
  jobAnalyzeRateLimiter?: JobAnalyzeRateLimiter;
}

export function createJobsRouter(
  jobsService: JobsService,
  authService: AuthService,
  options: JobsRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const employer = requireRole('employer');
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const analyzeRateLimit = options.jobAnalyzeRateLimiter
    ? createJobAnalyzeRateLimitMiddleware(options.jobAnalyzeRateLimiter)
    : passThrough;
  const publicSearchRateLimit = options.publicJobsRateLimiter
    ? createPublicJobsRateLimitMiddleware(options.publicJobsRateLimiter, 'search')
    : passThrough;
  const publicDetailRateLimit = options.publicJobsRateLimiter
    ? createPublicJobsRateLimitMiddleware(options.publicJobsRateLimiter, 'detail')
    : passThrough;

  // ---------- T-LOW-02: CRUD lowongan draf, skills & criteria ----------

  router.post(
    '/jobs',
    authenticate,
    employer,
    validate({ body: JobInputSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const body = getBody<JobInput>(req);
        const result = await jobsService.createJob(user.id, body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/jobs',
    authenticate,
    employer,
    validate({ query: ListMyJobsQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const query = getQuery<ListMyJobsQuery>(req);
        const result = await jobsService.listMyJobs(user.id, query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/jobs/criteria-template',
    authenticate,
    employer,
    async (_req, res, next) => {
      try {
        res.status(200).json(jobsService.getCriteriaTemplate());
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/jobs/:id',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const result = await jobsService.getMyJob(user.id, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/jobs/:id',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema, body: JobInputSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const body = getBody<JobInput>(req);
        const result = await jobsService.updateJob(user.id, params.id, body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/jobs/:id/skills',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema, body: JobSkillsUpdateSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const body = getBody<JobSkillsUpdate>(req);
        const result = await jobsService.replaceJobSkills(user.id, params.id, body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/jobs/:id/criteria',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema, body: JobCriteriaUpdateSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const body = getBody<JobCriteriaUpdate>(req);
        const result = await jobsService.replaceJobCriteria(user.id, params.id, body, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-LOW-05: Analisis lowongan dengan AI ----------

  router.post(
    '/jobs/:id/analyze',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema }),
    analyzeRateLimit,
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const result = await jobsService.analyzeJob(user.id, params.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-LOW-03: Publikasi lowongan ----------

  router.post(
    '/jobs/:id/publish',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const result = await jobsService.publishJob(user.id, params.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-LOW-07: Penutupan lowongan ----------

  router.post(
    '/jobs/:id/close',
    authenticate,
    employer,
    validate({ params: JobIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<JobIdParams>(req);
        const result = await jobsService.closeJob(user.id, params.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-LOW-06: Pencarian & detail lowongan publik ----------

  router.get(
    '/public/jobs',
    publicSearchRateLimit,
    validate({ query: SearchPublicJobsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<SearchPublicJobsQuery>(req);
        const result = await jobsService.searchPublicJobs(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/public/jobs/:id',
    publicDetailRateLimit,
    validate({ params: JobIdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<JobIdParams>(req);
        const result = await jobsService.getPublicJob(params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
