import { AppError } from '@bridge/shared';

export const AI_DAILY_QUOTA_LIMIT = 20;
export const AI_DISCLAIMER = 'Jawaban AI dapat keliru dan tidak menjamin hasil seleksi.';
export const AI_QUOTA_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface AiQuotaDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export interface AiQuotaService {
  consume(userId: string): Promise<AiQuotaDecision>;
}

/** Tanggal harian UTC+7 (YYYY-MM-DD) untuk kunci Redis `ai_quota:{userId}:{tanggal}`. */
export function getAiQuotaDateKey(now: Date): string {
  const shifted = new Date(now.getTime() + AI_QUOTA_UTC_OFFSET_MS);
  return shifted.toISOString().slice(0, 10);
}

/** Waktu reset berikutnya: tengah malam UTC+7 (dikonversi ke Date UTC). */
export function getAiQuotaResetAt(now: Date): Date {
  const shifted = new Date(now.getTime() + AI_QUOTA_UTC_OFFSET_MS);
  const nextMidnightShiftedUtc = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  return new Date(nextMidnightShiftedUtc - AI_QUOTA_UTC_OFFSET_MS);
}

export function buildAiQuotaKey(userId: string, now: Date): string {
  return `ai_quota:${userId}:${getAiQuotaDateKey(now)}`;
}

export function createQuotaExceededError(decision: AiQuotaDecision): AppError {
  const resetAt = decision.resetAt.toISOString();
  return AppError.rateLimited(
    'Kuota harian asisten AI telah habis. Silakan coba lagi setelah batas harian direset.',
    [
      {
        field: 'quota',
        code: 'AI_QUOTA_EXCEEDED',
        message: `Kuota harian ${decision.limit} permintaan AI habis; reset pada ${resetAt}`,
        reset_at: resetAt,
      },
    ],
    Math.max(1, decision.retryAfterSeconds),
  );
}
