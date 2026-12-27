import pino, { type DestinationStream, type Logger, type LoggerOptions } from 'pino';
import { AppError } from '@bridge/shared';
import type { WorkerEnv } from '@bridge/config';
import type { TaskLogData, TaskLogger } from '@bridge/queue';

export type WorkerLogLevel = 'debug' | 'info' | 'warn' | 'error';

const CANONICAL_FIELDS = new Set(['timestamp', 'level', 'service']);

/**
 * Logger JSON terstruktur untuk `apps/worker` (NFR-OBS-01, TRD-00 §9).
 *
 * Setiap baris log memuat:
 * - `timestamp` ISO 8601 UTC
 * - `level` berupa label (`info`, `warn`, `error`, ...)
 * - `service` dari `APP_NAME`
 *
 * Field sensitif diredaksi dan payload tugas tidak pernah ikut dilog (NFR-SEC-11).
 */
export function createWorkerLogger(env: WorkerEnv, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: env.LOG_LEVEL,
    base: { service: env.APP_NAME },
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: {
      paths: [
        'password',
        'token',
        'secret',
        'authorization',
        'cookie',
        '*.password',
        '*.token',
        '*.secret',
        '*.authorization',
        '*.cookie',
        'req.headers.authorization',
        'req.headers.cookie',
        'headers.authorization',
        'headers.cookie',
      ],
      censor: '[REDACTED]',
    },
  };

  return destination ? pino(options, destination) : pino(options);
}

function emitLog(
  logger: Logger,
  level: WorkerLogLevel,
  data: Record<string, unknown>,
  message?: string,
): void {
  switch (level) {
    case 'debug':
      logger.debug(data, message);
      break;
    case 'info':
      logger.info(data, message);
      break;
    case 'warn':
      logger.warn(data, message);
      break;
    case 'error':
      logger.error(data, message);
      break;
  }
}

/**
 * Adapter `TaskLogger` (dipakai `packages/queue`) ke pino worker.
 * Menghapus field kanonik duplikat (`timestamp`, `level`, `service`) yang mungkin
 * dikirim dari `packages/queue` agar setiap baris JSON hanya memuat satu field tersebut.
 */
export function createTaskLoggerAdapter(logger: Logger): TaskLogger {
  const write = (level: WorkerLogLevel) => (data: TaskLogData, message?: string): void => {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (!CANONICAL_FIELDS.has(key)) {
        clean[key] = value;
      }
    }
    emitLog(logger, level, clean, message);
  };

  return {
    debug: write('debug'),
    info: write('info'),
    warn: write('warn'),
    error: write('error'),
  };
}

export interface ErrorLogFields {
  error_name: string;
  error_message: string;
  error_code: string;
}

/** Field galat standar untuk log (tanpa stack trace/payload sensitif). */
export function errorLogFields(err: unknown): ErrorLogFields {
  if (err instanceof AppError) {
    return {
      error_name: err.name,
      error_message: err.message,
      error_code: err.code,
    };
  }

  if (err instanceof Error) {
    const candidate = err as Error & { code?: unknown };
    return {
      error_name: err.name,
      error_message: err.message,
      error_code: typeof candidate.code === 'string' ? candidate.code : 'INTERNAL_ERROR',
    };
  }

  return {
    error_name: 'UnknownError',
    error_message: String(err),
    error_code: 'INTERNAL_ERROR',
  };
}
