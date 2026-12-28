export * from './task-queue.js';
export * from './file-storage.js';
export * from './notifications.js';
export * from './observability/index.js';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'TASK_FAILED'
  | 'AI_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  | 'AI_OUTPUT_INVALID'
  | 'DRAFT_NOT_APPROVED'
  | 'INVALID_STATUS_TRANSITION'
  | 'APPROVAL_EXPIRED'
  | 'ACCOUNT_DISABLED';

export interface ErrorDetail {
  field?: string;
  code?: string;
  message?: string;
  /** Waktu reset (ISO 8601) untuk galat RATE_LIMITED. */
  reset_at?: string;
}

export interface ErrorResponseBody {
  error: {
    code: ErrorCode;
    message: string;
    details: ErrorDetail[];
    request_id: string;
  };
}

export interface AppErrorOptions {
  status: number;
  details?: ErrorDetail[];
  /** Sisa waktu (detik) untuk header HTTP Retry-After pada 429. */
  retryAfterSeconds?: number;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: ErrorDetail[];
  readonly retryAfterSeconds?: number;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = options.status;
    this.details = options.details ?? [];
    if (options.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }

  static validation(message = 'Validasi input gagal', details: ErrorDetail[] = []): AppError {
    return new AppError('VALIDATION_ERROR', message, { status: 422, details });
  }

  static unauthorized(message = 'Autentikasi diperlukan'): AppError {
    return new AppError('UNAUTHORIZED', message, { status: 401 });
  }

  static forbidden(message = 'Akses ditolak'): AppError {
    return new AppError('FORBIDDEN', message, { status: 403 });
  }

  static notFound(message = 'Sumber daya tidak ditemukan'): AppError {
    return new AppError('NOT_FOUND', message, { status: 404 });
  }

  static conflict(message = 'Terjadi konflik data'): AppError {
    return new AppError('CONFLICT', message, { status: 409 });
  }

  static rateLimited(
    message = 'Terlalu banyak permintaan',
    details: ErrorDetail[] = [],
    retryAfterSeconds?: number,
  ): AppError {
    return new AppError('RATE_LIMITED', message, {
      status: 429,
      details,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    });
  }

  static unsupportedMediaType(
    message = 'Tipe berkas tidak didukung.',
    details: ErrorDetail[] = [],
  ): AppError {
    return new AppError('UNSUPPORTED_MEDIA_TYPE', message, { status: 415, details });
  }

  static payloadTooLarge(
    message = 'Ukuran berkas melebihi batas.',
    details: ErrorDetail[] = [],
  ): AppError {
    return new AppError('PAYLOAD_TOO_LARGE', message, { status: 413, details });
  }

  static internal(message = 'Terjadi kesalahan internal.'): AppError {
    return new AppError('INTERNAL_ERROR', message, { status: 500 });
  }
}

export function buildErrorResponse(
  code: ErrorCode,
  message: string,
  requestId: string,
  details: ErrorDetail[] = [],
): ErrorResponseBody {
  return {
    error: {
      code,
      message,
      details,
      request_id: requestId,
    },
  };
}
