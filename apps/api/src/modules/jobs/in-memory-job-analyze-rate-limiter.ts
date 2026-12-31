import {
  DEFAULT_JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS,
  buildJobAnalyzeRateLimitKey,
  type JobAnalyzeRateLimitDecision,
  type JobAnalyzeRateLimiter,
} from '@bridge/core/jobs';

export interface InMemoryJobAnalyzeRateLimiterOptions {
  maxRequests?: number;
  windowSeconds?: number;
  now?: () => Date;
}

interface Entry {
  count: number;
  expiresAtMs: number;
}

/**
 * Implementasi in-memory `JobAnalyzeRateLimiter` (fixed-window) untuk pengujian
 * dan default lingkungan test agar tidak memerlukan Redis. Produksi memakai
 * `createRedisJobAnalyzeRateLimiter`.
 */
export class InMemoryJobAnalyzeRateLimiter implements JobAnalyzeRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxRequests: number;
  private readonly windowSeconds: number;
  private readonly now: () => Date;

  constructor(options: InMemoryJobAnalyzeRateLimiterOptions = {}) {
    this.maxRequests =
      options.maxRequests ?? DEFAULT_JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS;
    this.windowSeconds =
      options.windowSeconds ?? DEFAULT_JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS;
    this.now = options.now ?? (() => new Date());
  }

  async consume(userId: string): Promise<JobAnalyzeRateLimitDecision> {
    const key = buildJobAnalyzeRateLimitKey(userId);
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

export function createInMemoryJobAnalyzeRateLimiter(
  options: InMemoryJobAnalyzeRateLimiterOptions = {},
): InMemoryJobAnalyzeRateLimiter {
  return new InMemoryJobAnalyzeRateLimiter(options);
}
