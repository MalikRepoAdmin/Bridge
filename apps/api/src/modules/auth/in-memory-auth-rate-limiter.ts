import {
  DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS,
  buildAuthRateLimitKey,
  type AuthRateLimitDecision,
  type AuthRateLimiter,
  type AuthRateLimitScope,
} from '@bridge/auth';

export interface InMemoryAuthRateLimiterOptions {
  maxRequests?: number;
  windowSeconds?: number;
  now?: () => Date;
}

interface Entry {
  count: number;
  expiresAtMs: number;
}

/**
 * Implementasi in-memory `AuthRateLimiter` (fixed-window) untuk pengujian dan
 * default lingkungan test agar tidak memerlukan Redis. Produksi memakai
 * `createRedisAuthRateLimiter`.
 */
export class InMemoryAuthRateLimiter implements AuthRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxRequests: number;
  private readonly windowSeconds: number;
  private readonly now: () => Date;

  constructor(options: InMemoryAuthRateLimiterOptions = {}) {
    this.maxRequests = options.maxRequests ?? DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS;
    this.windowSeconds = options.windowSeconds ?? DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS;
    this.now = options.now ?? (() => new Date());
  }

  async consume(
    scope: AuthRateLimitScope,
    ipAddress: string,
  ): Promise<AuthRateLimitDecision> {
    const key = buildAuthRateLimitKey(scope, ipAddress);
    const currentMs = this.now().getTime();
    let entry = this.entries.get(key);

    if (!entry || entry.expiresAtMs <= currentMs) {
      entry = {
        count: 0,
        expiresAtMs: currentMs + this.windowSeconds * 1000,
      };
    }

    entry.count += 1;
    this.entries.set(key, entry);

    return {
      allowed: entry.count <= this.maxRequests,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - entry.count),
      resetAt: new Date(entry.expiresAtMs),
      retryAfterSeconds: Math.max(1, Math.ceil((entry.expiresAtMs - currentMs) / 1000)),
    };
  }
}

export function createInMemoryAuthRateLimiter(
  options: InMemoryAuthRateLimiterOptions = {},
): InMemoryAuthRateLimiter {
  return new InMemoryAuthRateLimiter(options);
}
