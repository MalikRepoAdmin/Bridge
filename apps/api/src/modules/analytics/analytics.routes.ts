import { Router, type Request } from 'express';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  RecruitmentAnalyticsQuerySchema,
  type AnalyticsService,
  type RecruitmentAnalyticsQuery,
} from '@bridge/core/analytics';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';

type QueryValidated<T> = { validated?: { query?: T } };

function requireUserId(req: Request): string {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
  return req.user.id;
}

function getQuery<T>(req: Request): T {
  const query = (req as Request & QueryValidated<T>).validated?.query;
  if (!query) throw AppError.validation('Validasi input gagal');
  return query;
}

export function createAnalyticsRouter(
  analyticsService: AnalyticsService,
  authService: AuthService,
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);

  // T-ANA-04 / FR-ANA-01..03: ringkasan rekrutmen perusahaan sendiri.
  router.get(
    '/analytics/recruitment',
    authenticate,
    requireRole('employer'),
    validate({ query: RecruitmentAnalyticsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<RecruitmentAnalyticsQuery>(req);
        const result = await analyticsService.getRecruitmentAnalytics(
          requireUserId(req),
          query,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-ANA-05 / FR-ANA-04: agregat skill lowongan open, ambang minimum 5.
  router.get(
    '/analytics/market-skills',
    authenticate,
    requireRole('employer', 'admin'),
    async (_req, res, next) => {
      try {
        const result = await analyticsService.getMarketSkillsAnalytics();
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
