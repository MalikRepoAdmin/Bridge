import {
  DEFAULT_CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS,
  buildCvUploadRateLimitKey,
  type CvUploadRateLimitDecision,
  type CvUploadRateLimiter,
} from '@bridge/core/cv';

export interface InMemoryCvUploadRateLimiterOptions {
  maxRequests?: number;
  windowSeconds?: number;
  now?: () => Date;
}

interface Entry {
  count: number;
  expiresAtMs: number;
}

/**
 * Implementasi in-memory `CvUploadRateLimiter` (fixed-window) untuk pengujian
 * dan default lingkungan test agar tidak memerlukan Redis. Produksi memakai
 * `createRedisCvUploadRateLimiter`.
 */
export class InMemoryCvUploadRateLimiter implements CvUploadRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxRequests: number;
  private readonly windowSeconds: number;
  private readonly now: () => Date;

  constructor(options: InMemoryCvUploadRateLimiterOptions = {}) {
    this.maxRequests =
      options.maxRequests ?? DEFAULT_CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS;
    this.windowSeconds =
      options.windowSeconds ?? DEFAULT_CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS;
    this.now = options.now ?? (() => new Date());
  }

  async consume(userId: string): Promise<CvUploadRateLimitDecision> {
    const key = buildCvUploadRateLimitKey(userId);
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

export function createInMemoryCvUploadRateLimiter(
  options: InMemoryCvUploadRateLimiterOptions = {},
): InMemoryCvUploadRateLimiter {
  return new InMemoryCvUploadRateLimiter(options);
}
