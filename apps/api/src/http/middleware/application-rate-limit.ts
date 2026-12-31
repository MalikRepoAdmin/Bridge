import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type {
  ApplicationRateLimitScope,
  ApplicationRateLimiter,
} from '@bridge/core/applications';

export function createApplicationRateLimitMiddleware(
  limiter: ApplicationRateLimiter,
  scope: ApplicationRateLimitScope,
) {
  const message =
    scope === 'submit'
      ? 'Terlalu banyak pengiriman lamaran. Silakan coba lagi nanti.'
      : 'Terlalu banyak permintaan surat lamaran. Silakan coba lagi nanti.';
  const code =
    scope === 'submit'
      ? 'APPLICATION_SUBMIT_RATE_LIMITED'
      : 'COVER_LETTER_RATE_LIMITED';

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user;
      if (!user) {
        next(AppError.unauthorized('Autentikasi diperlukan'));
        return;
      }
      const decision = await limiter.consume(scope, user.id);
      if (!decision.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterSeconds));
        const resetAt = decision.resetAt.toISOString();
        next(
          AppError.rateLimited(
            message,
            [
              {
                field: scope,
                code,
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
