import { Router, type Request, type RequestHandler } from 'express';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  AgentActionIdParamsSchema,
  AgentActionListQuerySchema,
  AgentRunRequestSchema,
  type AgentActionListQuery,
  type AgentRunRateLimiter,
  type AgentRunRequest,
  type AgentService,
} from '@bridge/core/agent';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { validate } from '../../http/middleware/validate.js';
import { createAgentRunRateLimitMiddleware } from '../../http/middleware/agent-run-rate-limit.js';

type BodyValidated<T> = { validated?: { body?: T } };
type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated<T> = { validated?: { params?: T } };

function requireUser(req: Request): { id: string; role: string } {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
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

function getParams<T>(req: Request): T {
  const params = (req as Request & ParamsValidated<T>).validated?.params;
  if (!params) throw AppError.validation('Validasi input gagal');
  return params;
}

export interface AgentRouterOptions {
  rateLimiter?: AgentRunRateLimiter;
}

export function createAgentRouter(
  agentService: AgentService,
  authService: AuthService,
  options: AgentRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const runRateLimit = options.rateLimiter
    ? createAgentRunRateLimitMiddleware(options.rateLimiter)
    : passThrough;

  // T-AGT-04: mulai sesi agen (tool calling terkendali, batas 8 langkah).
  router.post(
    '/agent/runs',
    authenticate,
    runRateLimit,
    validate({ body: AgentRunRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const body = getBody<AgentRunRequest>(req);
        const result = await agentService.createRun(user.id, user.role, body, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AGT-05 / FR-AGT-06: antrean persetujuan & jejak aksi (pemilik; admin baca).
  router.get(
    '/agent/actions',
    authenticate,
    validate({ query: AgentActionListQuerySchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const query = getQuery<AgentActionListQuery>(req);
        const result = await agentService.listActions(user.id, user.role, query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AGT-05: detail satu aksi agen.
  router.get(
    '/agent/actions/:id',
    authenticate,
    validate({ params: AgentActionIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await agentService.getAction(user.id, user.role, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AGT-05: setujui aksi sensitive (hanya pemilik tindakan).
  router.post(
    '/agent/actions/:id/approve',
    authenticate,
    validate({ params: AgentActionIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await agentService.approveAction(user.id, user.role, params.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AGT-05: tolak aksi sensitive (hanya pemilik tindakan).
  router.post(
    '/agent/actions/:id/reject',
    authenticate,
    validate({ params: AgentActionIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await agentService.rejectAction(user.id, user.role, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
