import { Router } from 'express';
import type { Request } from 'express';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  ListAuditLogsQuerySchema,
  type AuditLogQueryService,
  type ListAuditLogsQuery,
} from '@bridge/core/audit';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';

type QueryValidated<T> = { validated?: { query?: T } };

function getQuery<T>(req: Request): T {
  const query = (req as Request & QueryValidated<T>).validated?.query;
  if (!query) throw AppError.validation('Validasi input gagal');
  return query;
}

export function createAuditRouter(
  auditLogQueryService: AuditLogQueryService,
  authService: AuthService,
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const admin = requireRole('admin');

  // ---------- T-ANA-03: Tampilan log audit admin (FR-ANA-05, FR-ANA-07) ----------
  // Hanya baca; tidak ada endpoint mutasi untuk audit_logs (append-only).
  router.get(
    '/admin/audit-logs',
    authenticate,
    admin,
    validate({ query: ListAuditLogsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<ListAuditLogsQuery>(req);
        const result = await auditLogQueryService.list(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
