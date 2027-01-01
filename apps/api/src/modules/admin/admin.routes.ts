import { Router, type Request } from 'express';
import {
  AdminUsersQuerySchema,
  type AdminUserService,
  type AdminUsersQuery,
  type AuthService,
} from '@bridge/auth';
import type { JobModerationService } from '@bridge/core/jobs';
import { AppError } from '@bridge/shared';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import {
  AdminIdParamsSchema,
  AdminReasonRequestSchema,
  ReportedJobsQuerySchema,
  type AdminIdParams,
  type AdminReasonRequest,
  type ReportedJobsQuery,
} from './schemas.js';

type BodyValidated<T> = { validated?: { body?: T } };
type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated<T> = { validated?: { params?: T } };

function requireAdminId(req: Request): string {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
  return req.user.id;
}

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

export interface AdminRouterDeps {
  adminUserService: AdminUserService;
  jobModerationService: JobModerationService;
  authService: AuthService;
}

export function createAdminRouter(deps: AdminRouterDeps): Router {
  const router = Router();
  const authenticate = createAuthenticate(deps.authService);
  const admin = requireRole('admin');

  // Daftar akun pengguna untuk tab Moderasi Akun (admin).
  router.get(
    '/admin/users',
    authenticate,
    admin,
    validate({ query: AdminUsersQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<AdminUsersQuery>(req);
        const result = await deps.adminUserService.listUsers(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-ADM-02: nonaktifkan akun pengguna (admin).
  router.post(
    '/admin/users/:id/disable',
    authenticate,
    admin,
    validate({ params: AdminIdParamsSchema, body: AdminReasonRequestSchema }),
    async (req, res, next) => {
      try {
        const adminId = requireAdminId(req);
        const params = getParams<AdminIdParams>(req);
        const body = getBody<AdminReasonRequest>(req);
        const result = await deps.adminUserService.disableUser(
          adminId,
          params.id,
          body,
          { ...(req.requestId ? { requestId: req.requestId } : {}) },
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-ADM-02: aktifkan kembali akun pengguna.
  router.post(
    '/admin/users/:id/enable',
    authenticate,
    admin,
    validate({ params: AdminIdParamsSchema }),
    async (req, res, next) => {
      try {
        const adminId = requireAdminId(req);
        const params = getParams<AdminIdParams>(req);
        const result = await deps.adminUserService.enableUser(adminId, params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-ADM-03: tutup lowongan melanggar ketentuan (moderasi manual).
  router.post(
    '/admin/jobs/:id/close',
    authenticate,
    admin,
    validate({ params: AdminIdParamsSchema, body: AdminReasonRequestSchema }),
    async (req, res, next) => {
      try {
        const adminId = requireAdminId(req);
        const params = getParams<AdminIdParams>(req);
        const body = getBody<AdminReasonRequest>(req);
        const result = await deps.jobModerationService.adminCloseJob(
          adminId,
          params.id,
          body,
          { ...(req.requestId ? { requestId: req.requestId } : {}) },
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Antrean lowongan perlu ditinjau (risiko tinggi terbaru, TRD-09 §2).
  router.get(
    '/admin/jobs/reported',
    authenticate,
    admin,
    validate({ query: ReportedJobsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<ReportedJobsQuery>(req);
        const result = await deps.jobModerationService.listReportedJobs(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
