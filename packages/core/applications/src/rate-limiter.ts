export const DEFAULT_APPLICATION_ACTION_RATE_LIMIT_MAX_REQUESTS = 10;
export const DEFAULT_APPLICATION_ACTION_RATE_LIMIT_WINDOW_SECONDS = 900;

export type ApplicationRateLimitScope = 'submit' | 'cover_letter';

export interface ApplicationRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export interface ApplicationRateLimiter {
  consume(
    scope: ApplicationRateLimitScope,
    userId: string,
  ): Promise<ApplicationRateLimitDecision>;
}

export function buildApplicationRateLimitKey(
  scope: ApplicationRateLimitScope,
  userId: string,
): string {
  const normalized = userId.trim() || 'unknown';
  return `application_rl:${scope}:${normalized}`;
}
