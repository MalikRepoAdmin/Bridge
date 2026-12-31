import {
  AI_DAILY_QUOTA_LIMIT,
  buildAiQuotaKey,
  getAiQuotaResetAt,
  type AiQuotaDecision,
  type AiQuotaService,
} from '@bridge/core/assistant';

export interface InMemoryAiQuotaOptions {
  limit?: number;
  now?: () => Date;
}

/**
 * Kuota AI harian 20 permintaan/pengguna/hari (UTC+7) untuk test/lokal.
 */
export function createInMemoryAiQuota(options: InMemoryAiQuotaOptions = {}): AiQuotaService {
  const limit = options.limit ?? AI_DAILY_QUOTA_LIMIT;
  const now = options.now ?? (() => new Date());
  const counts = new Map<string, number>();

  return {
    async consume(userId: string): Promise<AiQuotaDecision> {
      const currentTime = now();
      const key = buildAiQuotaKey(userId, currentTime);
      const resetAt = getAiQuotaResetAt(currentTime);
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetAt.getTime() - currentTime.getTime()) / 1000),
      );
      const count = counts.get(key) ?? 0;
      if (count >= limit) {
        return { allowed: false, limit, remaining: 0, resetAt, retryAfterSeconds };
      }
      const next = count + 1;
      counts.set(key, next);
      return {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - next),
        resetAt,
        retryAfterSeconds,
      };
    },
  };
}
