export const PUBLIC_JOBS_RATE_LIMIT_KEY_PREFIX = 'public_jobs_rl';
export const DEFAULT_PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS = 60;
export const DEFAULT_PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS = 60;

export const JOB_ANALYZE_RATE_LIMIT_KEY_PREFIX = 'job_analyze_rl';
export const DEFAULT_JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS = 10;
export const DEFAULT_JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS = 900;

export type PublicJobsRateLimitScope = 'search' | 'detail';

export interface PublicJobsRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Waktu (UTC) saat jendela rate limit berakhir. */
  resetAt: Date;
  /** Sisa waktu jendela/blokir dalam detik (minimal 1). */
  retryAfterSeconds: number;
}

/**
 * Port rate limit endpoint lowongan publik (`GET /public/jobs` dan
 * `GET /public/jobs/{id}` — TRD-04 §5.7, NFR-SEC-05). Adapter konkret (Redis)
 * disambungkan oleh aplikasi sesuai SRS §2.7.4 #3.
 */
export interface PublicJobsRateLimiter {
  consume(
    scope: PublicJobsRateLimitScope,
    ipAddress: string,
  ): Promise<PublicJobsRateLimitDecision>;
}

/** Kunci Redis fixed-window per endpoint & IP: `public_jobs_rl:{scope}:{ip}`. */
export function buildPublicJobsRateLimitKey(
  scope: PublicJobsRateLimitScope,
  ipAddress: string,
): string {
  const normalizedIp = ipAddress.trim() || 'unknown';
  return `${PUBLIC_JOBS_RATE_LIMIT_KEY_PREFIX}:${scope}:${normalizedIp}`;
}

export interface JobAnalyzeRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Waktu (UTC) saat jendela rate limit berakhir. */
  resetAt: Date;
  /** Sisa waktu jendela/blokir dalam detik (minimal 1). */
  retryAfterSeconds: number;
}

/**
 * Port rate limit endpoint `POST /jobs/{id}/analyze` per pengguna/company
 * (TRD-04 §6, NFR-SEC-05). Adapter konkret (Redis) disambungkan oleh aplikasi.
 */
export interface JobAnalyzeRateLimiter {
  consume(userId: string): Promise<JobAnalyzeRateLimitDecision>;
}

/** Kunci Redis fixed-window per pengguna: `job_analyze_rl:{userId}`. */
export function buildJobAnalyzeRateLimitKey(userId: string): string {
  const normalizedUserId = userId.trim() || 'unknown';
  return `${JOB_ANALYZE_RATE_LIMIT_KEY_PREFIX}:${normalizedUserId}`;
}
