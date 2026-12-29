export const DEFAULT_CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS = 10;
export const DEFAULT_CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS = 900;

export interface CvUploadRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export interface CvUploadRateLimiter {
  consume(userId: string): Promise<CvUploadRateLimitDecision>;
}

export function buildCvUploadRateLimitKey(userId: string): string {
  const normalized = userId.trim() || 'unknown';
  return `cv_upload_rl:${normalized}`;
}
