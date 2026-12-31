import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type { EvidenceRateLimiter } from '@bridge/core/claims';
import { getClientIp } from './auth-rate-limit.js';

export const EVIDENCE_RATE_LIMIT_ERROR_MESSAGE =
  'Terlalu banyak permintaan ke endpoint permintaan bukti. Silakan coba lagi nanti.';

/**
 * Middleware fixed-window rate limit endpoint publik `/evidence/{token}`
 * (TRD-11 §6, NFR-SEC-05). Melampaui batas → 429 `RATE_LIMITED` dengan header
 * `Retry-After` dan `details[0].reset_at`.
 */
export function createEvidenceRateLimitMiddleware(limiter: EvidenceRateLimiter) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const decision = await limiter.consume(getClientIp(req));
      if (!decision.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterSeconds));
        const resetAt = decision.resetAt.toISOString();

        next(
          AppError.rateLimited(
            EVIDENCE_RATE_LIMIT_ERROR_MESSAGE,
            [
              {
                field: 'token',
                code: 'EVIDENCE_RATE_LIMITED',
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
