import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  EvidenceRequestCreateSchema,
  EvidenceRespondRequestSchema,
  EvidenceTokenParamsSchema,
  ProofUpdateRequestSchema,
  type ClaimsService,
  type EvidenceRateLimiter,
  type EvidenceRequestCreateRequest,
  type EvidenceRespondRequest,
  type ProofUpdateRequest,
} from '@bridge/core/claims';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { validate } from '../../http/middleware/validate.js';
import { createEvidenceRateLimitMiddleware } from '../../http/middleware/evidence-rate-limit.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const IdParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID harus berupa UUID yang valid'),
});

type BodyValidated<T> = { validated?: { body?: T } };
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

function getParams<T>(req: Request): T {
  const params = (req as Request & ParamsValidated<T>).validated?.params;
  if (!params) throw AppError.validation('Validasi input gagal');
  return params;
}

export interface ClaimsRouterOptions {
  rateLimiter?: EvidenceRateLimiter;
}

export function createClaimsRouter(
  claimsService: ClaimsService,
  authService: AuthService,
  options: ClaimsRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const seeker = requireRole('seeker');
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const evidenceRateLimit = options.rateLimiter
    ? createEvidenceRateLimitMiddleware(options.rateLimiter)
    : passThrough;

  // T-CLM-03: daftar klaim CV (pemilik CV atau HR pelamar).
  router.get(
    '/cvs/:id/claims',
    authenticate,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await claimsService.listCvClaims(user.id, user.role, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CLM-03: tambah tautan bukti (seeker pemilik klaim) → PROOF_LINK.
  router.put(
    '/claims/:id/proof',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: ProofUpdateRequestSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<ProofUpdateRequest>(req);
        const result = await claimsService.updateClaimProof(user.id, params.id, body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CLM-04: buat draf permintaan bukti (belum mengirim email).
  router.post(
    '/claims/:id/evidence-requests',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: EvidenceRequestCreateSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const body = getBody<EvidenceRequestCreateRequest>(req);
        const result = await claimsService.createEvidenceRequest(user.id, params.id, body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CLM-04: setujui & kirim permintaan bukti (token sekali pakai).
  router.post(
    '/evidence-requests/:id/approve',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = requireUser(req);
        const params = getParams<{ id: string }>(req);
        const result = await claimsService.approveEvidenceRequest(user.id, params.id, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
          role: user.role,
        });
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CLM-05: halaman referensi publik (tanpa akun, rate-limited).
  router.get(
    '/evidence/:token',
    evidenceRateLimit,
    validate({ params: EvidenceTokenParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<{ token: string }>(req);
        const result = await claimsService.getEvidenceByToken(params.token);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-CLM-05: jawaban referensi (sekali pakai).
  router.post(
    '/evidence/:token',
    evidenceRateLimit,
    validate({ params: EvidenceTokenParamsSchema, body: EvidenceRespondRequestSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<{ token: string }>(req);
        const body = getBody<EvidenceRespondRequest>(req);
        const result = await claimsService.respondEvidenceByToken(params.token, body, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
