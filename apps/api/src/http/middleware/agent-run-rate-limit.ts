import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type { AgentRunRateLimiter } from '@bridge/core/agent';

export const AGENT_RUN_RATE_LIMIT_ERROR_MESSAGE =
  'Terlalu banyak permintaan sesi agen. Silakan coba lagi nanti.';

/**
 * Middleware fixed-window rate limit endpoint `POST /agent/runs` per pengguna
 * (TRD-12 §7, NFR-SEC-05). Melampaui batas → 429 `RATE_LIMITED` dengan header
 * `Retry-After` dan `details[0].reset_at`.
 */
export function createAgentRunRateLimitMiddleware(limiter: AgentRunRateLimiter) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user;
      if (!user) {
        next(AppError.unauthorized('Autentikasi diperlukan'));
        return;
      }
      const decision = await limiter.consume(user.id);
      if (!decision.allowed) {
        const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterSeconds));
        const resetAt = decision.resetAt.toISOString();
        next(
          AppError.rateLimited(
            AGENT_RUN_RATE_LIMIT_ERROR_MESSAGE,
            [
              {
                field: 'agent_runs',
                code: 'AGENT_RUN_RATE_LIMITED',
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
