import {
  DEFAULT_LOGIN_FAILURE_WINDOW_SECONDS,
  DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS,
  type LoginRateLimitBlock,
  type LoginRateLimiter,
} from '@bridge/auth';

export interface InMemoryLoginRateLimiterOptions {
  maxFailures?: number;
  windowSeconds?: number;
  now?: () => Date;
}

interface Entry {
  count: number;
  expiresAtMs: number;
}

/**
 * Implementasi in-memory port `LoginRateLimiter` untuk test unit (bukan untuk produksi).
 * Meniru perilaku Redis: INCR dengan TTL fixed-window, blokir saat mencapai batas, DEL saat reset.
 */
export class InMemoryLoginRateLimiter implements LoginRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxFailures: number;
  private readonly windowSeconds: number;
  private readonly now: () => Date;

  constructor(options: InMemoryLoginRateLimiterOptions = {}) {
    this.maxFailures = options.maxFailures ?? DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS;
    this.windowSeconds = options.windowSeconds ?? DEFAULT_LOGIN_FAILURE_WINDOW_SECONDS;
    this.now = options.now ?? (() => new Date());
  }

  private activeEntry(key: string): Entry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs <= this.now().getTime()) {
      this.entries.delete(key);
      return null;
    }
    return entry;
  }

  private toBlock(entry: Entry): LoginRateLimitBlock | null {
    if (entry.count < this.maxFailures) return null;
    const remainingMs = entry.expiresAtMs - this.now().getTime();
    return {
      resetAt: new Date(entry.expiresAtMs),
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
    };
  }

  async checkBlocked(key: string): Promise<LoginRateLimitBlock | null> {
    const entry = this.activeEntry(key);
    return entry ? this.toBlock(entry) : null;
  }

  async recordFailure(key: string): Promise<LoginRateLimitBlock | null> {
    const existing = this.activeEntry(key);
    const entry: Entry = existing ?? {
      count: 0,
      expiresAtMs: this.now().getTime() + this.windowSeconds * 1000,
    };
    entry.count += 1;
    this.entries.set(key, entry);
    return this.toBlock(entry);
  }

  async resetFailures(key: string): Promise<void> {
    this.entries.delete(key);
  }
}
