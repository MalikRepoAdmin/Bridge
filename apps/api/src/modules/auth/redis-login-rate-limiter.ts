import { Redis } from 'ioredis';
import {
  DEFAULT_LOGIN_FAILURE_WINDOW_SECONDS,
  DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS,
  type LoginRateLimitBlock,
  type LoginRateLimiter,
} from '@bridge/auth';

const RECORD_FAILURE_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

const GET_STATUS_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current then
  return {0, -2}
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {tonumber(current), ttl}
`;

export interface RedisLoginRateLimiterOptions {
  redisUrl: string;
  maxFailures?: number;
  windowSeconds?: number;
  now?: () => Date;
  onError?: (error: unknown) => void;
}

export interface RedisLoginRateLimiter extends LoginRateLimiter {
  /** Menutup koneksi Redis bila sudah dibuat. */
  close(): Promise<void>;
}

function parseScriptResult(raw: unknown, fallbackTtl: number): [number, number] {
  if (!Array.isArray(raw)) return [0, fallbackTtl];
  const count = Number(raw[0] ?? 0);
  const ttl = Number(raw[1] ?? fallbackTtl);
  return [Number.isFinite(count) ? count : 0, Number.isFinite(ttl) ? ttl : fallbackTtl];
}

/**
 * Adapter Redis untuk port `LoginRateLimiter` (TRD-01 §5.2 & §6, FR-AUT-11).
 * Koneksi dibuat malas (lazy) saat operasi pertama agar bootstrap aplikasi dan
 * test yang tidak memanggil login tidak membuka koneksi Redis.
 */
export function createRedisLoginRateLimiter(
  options: RedisLoginRateLimiterOptions,
): RedisLoginRateLimiter {
  const maxFailures = options.maxFailures ?? DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS;
  const windowSeconds = options.windowSeconds ?? DEFAULT_LOGIN_FAILURE_WINDOW_SECONDS;
  const now = options.now ?? (() => new Date());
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

  function toBlock(count: number, ttlSeconds: number): LoginRateLimitBlock | null {
    if (count < maxFailures) return null;
    const retryAfterSeconds = Math.max(1, ttlSeconds > 0 ? ttlSeconds : windowSeconds);
    return {
      resetAt: new Date(now().getTime() + retryAfterSeconds * 1000),
      retryAfterSeconds,
    };
  }

  return {
    async checkBlocked(key: string): Promise<LoginRateLimitBlock | null> {
      const raw = await getClient().eval(GET_STATUS_SCRIPT, 1, key, String(windowSeconds));
      const [count, ttl] = parseScriptResult(raw, windowSeconds);
      if (count <= 0) return null;
      return toBlock(count, ttl);
    },

    async recordFailure(key: string): Promise<LoginRateLimitBlock | null> {
      const raw = await getClient().eval(RECORD_FAILURE_SCRIPT, 1, key, String(windowSeconds));
      const [count, ttl] = parseScriptResult(raw, windowSeconds);
      return toBlock(count, ttl);
    },

    async resetFailures(key: string): Promise<void> {
      await getClient().del(key);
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
