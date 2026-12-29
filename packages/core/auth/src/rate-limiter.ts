export const LOGIN_FAILURE_KEY_PREFIX = 'login_fail';
export const DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS = 5;
export const DEFAULT_LOGIN_FAILURE_WINDOW_SECONDS = 900;

export interface LoginRateLimitBlock {
  /** Waktu (UTC) saat blokir berakhir. */
  resetAt: Date;
  /** Sisa waktu blokir dalam detik (minimal 1). */
  retryAfterSeconds: number;
}

/**
 * Port pembatas percobaan login gagal (FR-AUT-11, NFR-SEC-05).
 * Adapter konkret (Redis) disambungkan oleh aplikasi sesuai SRS §2.7.4 #3.
 */
export interface LoginRateLimiter {
  /** Memeriksa apakah kunci sedang diblokir; null bila belum mencapai batas. */
  checkBlocked(key: string): Promise<LoginRateLimitBlock | null>;
  /** Mencatat satu kegagalan; mengembalikan info blokir bila batas tercapai. */
  recordFailure(key: string): Promise<LoginRateLimitBlock | null>;
  /** Mereset hitungan kegagalan setelah login berhasil. */
  resetFailures(key: string): Promise<void>;
}

export interface LoginContext {
  /** Alamat IP klien untuk kunci gabungan akun+IP (TRD-01 §6). */
  ipAddress?: string;
}

/** Kunci rate limit Redis: `login_fail:{emailLower}:{ip}` (TRD-01 §6). */
export function buildLoginFailureKey(email: string, ipAddress: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedIp = ipAddress.trim() || 'unknown';
  return `${LOGIN_FAILURE_KEY_PREFIX}:${normalizedEmail}:${normalizedIp}`;
}

export const AUTH_RATE_LIMIT_KEY_PREFIX = 'auth_rl';
export const DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS = 5;
export const DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS = 900;

/** Scope rate limit umum endpoint auth publik (TRD-01 §6). */
export type AuthRateLimitScope = 'register' | 'password_forgot' | 'password_reset';

export interface AuthRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Waktu (UTC) saat jendela rate limit berakhir. */
  resetAt: Date;
  /** Sisa waktu jendela/blokir dalam detik (minimal 1). */
  retryAfterSeconds: number;
}

/**
 * Port rate limit umum endpoint auth (`/register`, `/password/forgot`,
 * `/password/reset`) untuk mencegah abuse (TRD-01 §6, NFR-SEC-05).
 * Adapter konkret (Redis) disambungkan oleh aplikasi sesuai SRS §2.7.4 #3.
 */
export interface AuthRateLimiter {
  consume(scope: AuthRateLimitScope, ipAddress: string): Promise<AuthRateLimitDecision>;
}

/**
 * Kunci Redis fixed-window per endpoint & IP: `auth_rl:{scope}:{ip}`.
 * Scope terpisah agar limit `/register` tidak memblokir `/password/forgot`.
 */
export function buildAuthRateLimitKey(scope: AuthRateLimitScope, ipAddress: string): string {
  const normalizedIp = ipAddress.trim() || 'unknown';
  return `${AUTH_RATE_LIMIT_KEY_PREFIX}:${scope}:${normalizedIp}`;
}
