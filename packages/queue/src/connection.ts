import type { ConnectionOptions } from 'bullmq';

export const DEFAULT_REDIS_URL = 'redis://localhost:6379';

export interface RedisConnectionConfig {
  /** URL Redis, misalnya `redis://localhost:6379`. */
  redisUrl?: string;
  /** Opsi koneksi BullMQ/ioredis kustom (cluster, TLS, dsb). */
  connection?: ConnectionOptions;
}

/**
 * Menghasilkan opsi koneksi untuk BullMQ. Bila `connection` diberikan, objek
 * tersebut dipakai apa adanya; selain itu BullMQ membuat koneksi ioredis
 * sendiri dari URL (termasuk `maxRetriesPerRequest: null` untuk worker).
 */
export function resolveRedisConnection(config: RedisConnectionConfig = {}): ConnectionOptions {
  if (config.connection) {
    return config.connection;
  }

  return { url: config.redisUrl ?? DEFAULT_REDIS_URL };
}
