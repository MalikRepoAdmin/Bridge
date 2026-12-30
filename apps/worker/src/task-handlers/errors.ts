import { UnrecoverableError, isUnrecoverableError, type TaskContext } from '@bridge/queue';
import {
  AiClientError,
  AppError,
  type AiResponse,
} from '@bridge/shared';

export function permanentTaskError(
  code: string,
  message: string,
): UnrecoverableError & { code: string } {
  const error = new UnrecoverableError(message) as UnrecoverableError & { code: string };
  error.code = code;
  return error;
}

export function isPermanentTaskError(err: unknown): boolean {
  if (isUnrecoverableError(err)) return true;
  if (err instanceof AiClientError) return err.classification === 'permanent';
  if (err instanceof AppError) {
    return err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
  }
  return false;
}

export function isFinalAttempt(context: Pick<TaskContext, 'attempt' | 'maxAttempts'>): boolean {
  return context.attempt >= context.maxAttempts;
}

export function recordAiSuccess<T>(
  context: TaskContext,
  response: AiResponse<T>,
): void {
  context.recordAiUsage({
    ...response.usage,
    latencyMs: response.durationMs,
    success: true,
  });
}

export function recordAiFailure(context: TaskContext, err: unknown): void {
  if (err instanceof AiClientError) {
    context.recordAiUsage({
      ...(err.durationMs !== undefined ? { latencyMs: err.durationMs } : {}),
      success: false,
      errorCode: err.code,
    });
    return;
  }
  context.recordAiUsage({
    success: false,
    errorCode: 'TASK_FAILED',
  });
}

export function errorCodeOf(err: unknown, fallback = 'TASK_FAILED'): string {
  if (err instanceof AiClientError) return err.code;
  if (err instanceof AppError) return err.code;
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim().length > 0) return code;
  }
  if (isUnrecoverableError(err)) return 'UNRECOVERABLE';
  return fallback;
}

export function errorMessageOf(err: unknown, fallback = 'Tugas gagal'): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  if (typeof err === 'string' && err.trim().length > 0) return err;
  return fallback;
}
