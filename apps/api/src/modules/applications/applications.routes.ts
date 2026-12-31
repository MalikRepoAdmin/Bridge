import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  ApplicationPaginationQuerySchema,
  CoverLetterRequestSchema,
  CreateDraftRequestSchema,
  DraftUpdateRequestSchema,
  SubmitApplicationRequestSchema,
  UpdateApplicationStatusRequestSchema,
  type ApplicationPaginationQuery,
  type ApplicationRateLimiter,
  type ApplicationsService,
  type CoverLetterRequest,
  type CreateDraftRequest,
  type DraftUpdateRequest,
  type SubmitApplicationRequest,
  type UpdateApplicationStatusRequest,
} from '@bridge/core/applications';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { validate } from '../../http/middleware/validate.js';
import { createApplicationRateLimitMiddleware } from '../../http/middleware/application-rate-limit.js';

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

function getOptionalBody<T>(req: Request): T {
  const body = (req as Request & BodyValidated<T>).validated?.body;
  return body as T;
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

export interface ApplicationsRouterOptions {
  rateLimiter?: ApplicationRateLimiter;
}

export function createApplicationsRouter(
  applicationsService: ApplicationsService,
  authService: AuthService,
  options: ApplicationsRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const seeker = requireRole('seeker');
  const employer = requireRole('employer');
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const submitRateLimit = options.rateLimiter
    ? createApplicationRateLimitMiddleware(options.rateLimiter, 'submit')
    : passThrough;
  const coverLetterRateLimit = options.rateLimiter
    ? createApplicationRateLimitMiddleware(options.rateLimiter, 'cover_letter')
    : passThrough;

  router.post(
    '/jobs/:id/cover-letter',
    authenticate,
    seeker,
    coverLetterRateLimit,
    validate({ params: IdParamsSchema, body: CoverLetterRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getOptionalBody<CoverLetterRequest>(req) ?? {};
        const result = await applicationsService.requestCoverLetter(
          user.id,
          params.id,
          body,
          {
            ...(req.requestId ? { requestId: req.requestId } : {}),
            role: user.role,
          },
        );
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/jobs/:id/application-drafts',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: CreateDraftRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<CreateDraftRequest>(req);
        const result = await applicationsService.createDraft(user.id, params.id, body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/application-drafts/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: DraftUpdateRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<DraftUpdateRequest>(req);
        const result = await applicationsService.updateDraft(user.id, params.id, body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/jobs/:id/applications',
    authenticate,
    seeker,
    submitRateLimit,
    validate({ params: IdParamsSchema, body: SubmitApplicationRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<SubmitApplicationRequest>(req);
        const result = await applicationsService.submitApplication(
          user.id,
          params.id,
          body,
          {
            ...(req.requestId ? { requestId: req.requestId } : {}),
            role: user.role,
          },
        );
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/me/applications',
    authenticate,
    seeker,
    validate({ query: ApplicationPaginationQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const query = getQuery<ApplicationPaginationQuery>(req);
        const result = await applicationsService.listMyApplications(user.id, query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/me/applications/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await applicationsService.getMyApplicationDetail(user.id, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/jobs/:id/applications',
    authenticate,
    employer,
    validate({ params: IdParamsSchema, query: ApplicationPaginationQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const query = getQuery<ApplicationPaginationQuery>(req);
        const result = await applicationsService.listJobApplicants(
          user.id,
          params.id,
          query,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/applications/:id/status',
    authenticate,
    employer,
    validate({ params: IdParamsSchema, body: UpdateApplicationStatusRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<UpdateApplicationStatusRequest>(req);
        const result = await applicationsService.updateApplicationStatus(
          user.id,
          params.id,
          body,
          {
            ...(req.requestId ? { requestId: req.requestId } : {}),
            role: user.role,
          },
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
