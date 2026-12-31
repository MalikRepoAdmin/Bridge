import {
  DEFAULT_EVIDENCE_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_EVIDENCE_RATE_LIMIT_WINDOW_SECONDS,
  buildEvidenceRateLimitKey,
  type EvidenceRateLimitDecision,
  type EvidenceRateLimiter,
} from '@bridge/core/claims';

export interface InMemoryEvidenceRateLimiterOptions {
  maxRequests?: number;
  windowSeconds?: number;
  now?: () => Date;
}

interface Entry {
  count: number;
  expiresAtMs: number;
}

export class InMemoryEvidenceRateLimiter implements EvidenceRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxRequests: number;
  private readonly windowSeconds: number;
  private readonly now: () => Date;

  constructor(options: InMemoryEvidenceRateLimiterOptions = {}) {
    this.maxRequests =
      options.maxRequests ?? DEFAULT_EVIDENCE_RATE_LIMIT_MAX_REQUESTS;
    this.windowSeconds =
      options.windowSeconds ?? DEFAULT_EVIDENCE_RATE_LIMIT_WINDOW_SECONDS;
    this.now = options.now ?? (() => new Date());
  }

  async consume(ipAddress: string): Promise<EvidenceRateLimitDecision> {
    const key = buildEvidenceRateLimitKey(ipAddress);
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

export function createInMemoryEvidenceRateLimiter(
  options: InMemoryEvidenceRateLimiterOptions = {},
): InMemoryEvidenceRateLimiter {
  return new InMemoryEvidenceRateLimiter(options);
}
