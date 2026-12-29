import { Redis } from 'ioredis';
import {
  DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS,
  buildAuthRateLimitKey,
  type AuthRateLimitDecision,
  type AuthRateLimiter,
  type AuthRateLimitScope,
} from '@bridge/auth';

const CONSUME_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if current == 1 or ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

export interface RedisAuthRateLimiterOptions {
  redisUrl: string;
  maxRequests?: number;
  windowSeconds?: number;
  now?: () => Date;
  onError?: (error: unknown) => void;
}

export interface RedisAuthRateLimiter extends AuthRateLimiter {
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
 * Adapter Redis untuk port `AuthRateLimiter` (TRD-01 §6, NFR-SEC-05):
 * fixed-window INCR + TTL per scope endpoint dan alamat IP di kunci
 * `auth_rl:{scope}:{ip}`. Koneksi dibuat malas saat pemakaian pertama.
 */
export function createRedisAuthRateLimiter(
  options: RedisAuthRateLimiterOptions,
): RedisAuthRateLimiter {
  const maxRequests = options.maxRequests ?? DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS;
  const windowSeconds = options.windowSeconds ?? DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS;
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

  return {
    async consume(
      scope: AuthRateLimitScope,
      ipAddress: string,
    ): Promise<AuthRateLimitDecision> {
      const key = buildAuthRateLimitKey(scope, ipAddress);
      const raw = await getClient().eval(CONSUME_SCRIPT, 1, key, String(windowSeconds));
      const [count, ttl] = parseScriptResult(raw, windowSeconds);
      const effectiveTtl = ttl > 0 ? ttl : windowSeconds;

      return {
        allowed: count <= maxRequests,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - count),
        resetAt: new Date(now().getTime() + effectiveTtl * 1000),
        retryAfterSeconds: Math.max(1, effectiveTtl),
      };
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
