export const DEFAULT_EVIDENCE_RATE_LIMIT_MAX_REQUESTS = 60;
export const DEFAULT_EVIDENCE_RATE_LIMIT_WINDOW_SECONDS = 60;

export interface EvidenceRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export interface EvidenceRateLimiter {
  consume(ipAddress: string): Promise<EvidenceRateLimitDecision>;
}

export function buildEvidenceRateLimitKey(ipAddress: string): string {
  const normalized = ipAddress.trim() || 'unknown';
  return `evidence_rl:${normalized}`;
}
