import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type { AuthRateLimiter, AuthRateLimitScope } from '@bridge/auth';

export const AUTH_RATE_LIMIT_ERROR_MESSAGE =
  'Terlalu banyak permintaan. Silakan coba lagi nanti.';

export function getClientIp(req: Request): string {
  const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
  return ip.trim() || 'unknown';
}

/**
 * Middleware fixed-window rate limit untuk endpoint auth publik
 * (`/register`, `/password/forgot`, `/password/reset` — TRD-01 §6).
 * Melampaui batas → 429 `RATE_LIMITED` dengan header `Retry-After` dan
 * `details[0].reset_at` (OpenAPI RateLimited).
 */
export function createAuthRateLimitMiddleware(
  limiter: AuthRateLimiter,
  scope: AuthRateLimitScope,
) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const decision = await limiter.consume(scope, getClientIp(req));
      if (!decision.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterSeconds));
        const resetAt = decision.resetAt.toISOString();

        next(
          AppError.rateLimited(
            AUTH_RATE_LIMIT_ERROR_MESSAGE,
            [
              {
                field: scope,
                code: 'AUTH_RATE_LIMITED',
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
