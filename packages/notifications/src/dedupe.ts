import { createHash } from 'node:crypto';

export const DEFAULT_EMAIL_DEDUPE_WINDOW_SECONDS = 60;
export const DEFAULT_EMAIL_DEDUPE_KEY_PREFIX = 'bridge:email_dedupe:';

/**
 * Port penyimpanan dedupe email berbasis idempotencyKey (Redis di produksi,
 * in-memory saat pengujian). `acquire` atomik: true bila key baru dibuat,
 * false bila key masih aktif dalam jendela dedupe (TRD-14 §4).
 */
export interface EmailDedupeStore {
  acquire(key: string, ttlSeconds: number): Promise<boolean>;
  release(key: string): Promise<void>;
}

export interface NotificationDedupeOptions {
  store: EmailDedupeStore;
  /** Jendela dedupe dalam detik (default 60 dtk, TRD-14 §4). */
  windowSeconds?: number;
  keyPrefix?: string;
}

/**
 * Menurunkan key dedupe aman tanpa PII (idempotencyKey bisa memuat alamat email)
 * memakai hash SHA-256.
 */
export function buildEmailDedupeKey(
  idempotencyKey: string,
  keyPrefix: string = DEFAULT_EMAIL_DEDUPE_KEY_PREFIX,
): string {
  const digest = createHash('sha256').update(idempotencyKey).digest('hex');
  return `${keyPrefix}${digest}`;
}

export interface InMemoryEmailDedupeStoreOptions {
  now?: () => Date;
}

/**
 * Implementasi in-memory `EmailDedupeStore` untuk pengujian unit atau fallback
 * satu proses. Tidak dibagi antar-instance API.
 */
export function createInMemoryEmailDedupeStore(
  options: InMemoryEmailDedupeStoreOptions = {},
): EmailDedupeStore {
  const now = options.now ?? (() => new Date());
  const entries = new Map<string, number>();

  function pruneExpired(currentMs: number): void {
    for (const [key, expiresAtMs] of entries.entries()) {
      if (expiresAtMs <= currentMs) {
        entries.delete(key);
      }
    }
  }

  return {
    async acquire(key: string, ttlSeconds: number): Promise<boolean> {
      const currentMs = now().getTime();
      pruneExpired(currentMs);

      const expiresAtMs = entries.get(key);
      if (expiresAtMs !== undefined && expiresAtMs > currentMs) {
        return false;
      }

      entries.set(key, currentMs + Math.max(1, ttlSeconds) * 1000);
      return true;
    },

    async release(key: string): Promise<void> {
      entries.delete(key);
    },
  };
}
