import { Redis } from 'ioredis';
import type { EmailDedupeStore } from '@bridge/notifications';

export interface RedisEmailDedupeStoreOptions {
  redisUrl: string;
  onError?: (error: unknown) => void;
}

export interface RedisEmailDedupeStore extends EmailDedupeStore {
  /** Menutup koneksi Redis bila sudah dibuat. */
  close(): Promise<void>;
}

/**
 * Adapter Redis `EmailDedupeStore` (TRD-14 §4, dedupe jendela singkat berbasis
 * `idempotencyKey`). `acquire` memakai `SET key 1 EX ttl NX` atomik.
 * Koneksi dibuat malas saat operasi pertama; bila Redis bermasalah, dedupe
 * bersifat fail-open agar email transaksional tidak terblokir.
 */
export function createRedisEmailDedupeStore(
  options: RedisEmailDedupeStoreOptions,
): RedisEmailDedupeStore {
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
    async acquire(key: string, ttlSeconds: number): Promise<boolean> {
      try {
        const result = await getClient().set(key, '1', 'EX', Math.max(1, Math.ceil(ttlSeconds)), 'NX');
        return result === 'OK';
      } catch (error) {
        options.onError?.(error);
        return true;
      }
    },

    async release(key: string): Promise<void> {
      try {
        await getClient().del(key);
      } catch (error) {
        options.onError?.(error);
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
