import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type {
  PublicJobsRateLimiter,
  PublicJobsRateLimitScope,
} from '@bridge/core/jobs';
import { getClientIp } from './auth-rate-limit.js';

export const PUBLIC_JOBS_RATE_LIMIT_ERROR_MESSAGE =
  'Terlalu banyak permintaan ke endpoint publik. Silakan coba lagi nanti.';

/**
 * Middleware fixed-window rate limit untuk endpoint lowongan publik
 * (`GET /public/jobs` dan `GET /public/jobs/{id}` — TRD-04 §5.7).
 * Melampaui batas → 429 `RATE_LIMITED` dengan header `Retry-After` dan
 * `details[0].reset_at`.
 */
export function createPublicJobsRateLimitMiddleware(
  limiter: PublicJobsRateLimiter,
  scope: PublicJobsRateLimitScope,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const decision = await limiter.consume(scope, getClientIp(req));
      if (!decision.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterSeconds));
        const resetAt = decision.resetAt.toISOString();

        next(
          AppError.rateLimited(
            PUBLIC_JOBS_RATE_LIMIT_ERROR_MESSAGE,
            [
              {
                field: scope,
                code: 'PUBLIC_JOBS_RATE_LIMITED',
                message: `Coba lagi setelah ${resetAt}`,
                reset_at: resetAt,
              },
            ],
            retryAfterSeconds,
          ),
        );
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
