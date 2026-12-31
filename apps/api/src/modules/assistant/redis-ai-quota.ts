import { Redis } from 'ioredis';
import {
  AI_DAILY_QUOTA_LIMIT,
  buildAiQuotaKey,
  getAiQuotaResetAt,
  type AiQuotaDecision,
  type AiQuotaService,
} from '@bridge/core/assistant';
import { createInMemoryAiQuota } from './in-memory-ai-quota.js';

const CONSUME_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('EXPIREAT', KEYS[1], ARGV[1])
end
return current
`;

export interface RedisAiQuotaOptions {
  redisUrl: string;
  limit?: number;
  now?: () => Date;
  onError?: (error: unknown) => void;
}

export interface RedisAiQuota extends AiQuotaService {
  close(): Promise<void>;
}

/**
 * Kuota harian asisten AI memakai Redis `ai_quota:{userId}:{YYYY-MM-DD}`
 * dengan EXPIREAT tengah malam UTC+7 (TRD-07 §3.5, T-AST-05, T-ORC-09).
 */
export function createRedisAiQuota(options: RedisAiQuotaOptions): RedisAiQuota {
  const limit = options.limit ?? AI_DAILY_QUOTA_LIMIT;
  const now = options.now ?? (() => new Date());
  const fallback = createInMemoryAiQuota({ limit, now });
  let client: Redis | null = null;

  function getClient(): Redis {
    if (!client) {
      const redis = new Redis(options.redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2_000,
      });
      redis.on('error', (error) => {
        options.onError?.(error);
      });
      client = redis;
    }
    return client;
  }

  return {
    async consume(userId: string): Promise<AiQuotaDecision> {
      try {
        const currentTime = now();
        const key = buildAiQuotaKey(userId, currentTime);
        const resetAt = getAiQuotaResetAt(currentTime);
        const expireAt = Math.floor(resetAt.getTime() / 1000);
        const raw = await getClient().eval(CONSUME_SCRIPT, 1, key, String(expireAt));
        const count = Number(raw);
        const effectiveCount = Number.isFinite(count) ? count : 0;
        return {
          allowed: effectiveCount <= limit,
          limit,
          remaining: Math.max(0, limit - effectiveCount),
          resetAt,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((resetAt.getTime() - currentTime.getTime()) / 1000),
          ),
        };
      } catch (error) {
        options.onError?.(error);
        return fallback.consume(userId);
      }
    },

    async close(): Promise<void> {
      if (!client) return;
      const current = client;
      client = null;
      await current.quit().catch(() => {
        current.disconnect();
      });
    },
  };
}
