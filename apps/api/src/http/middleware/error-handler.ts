import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError, buildErrorResponse, type ErrorCode, type ErrorDetail } from '@bridge/shared';

interface BodyParserError {
  type?: string;
  status?: number;
  statusCode?: number;
}

function isBodyParserError(err: unknown): err is SyntaxError & BodyParserError {
  return err instanceof SyntaxError;
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = req.requestId ?? String(res.getHeader('X-Request-ID') ?? 'unknown');

  let status = 500;
  let code: ErrorCode = 'INTERNAL_ERROR';
  let message = 'Terjadi kesalahan internal.';
  let details: ErrorDetail[] = [];

  if (err instanceof AppError) {
    status = err.status;
    code = err.code;
    message = err.message;
    details = err.details;
    if (err.retryAfterSeconds !== undefined) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil(err.retryAfterSeconds))));
    }
  } else if (err instanceof ZodError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Validasi input gagal';
    details = err.issues.map((issue) => ({
      field: issue.path.map(String).join('.'),
      code: issue.code,
      message: issue.message,
    }));
  } else if (isBodyParserError(err)) {
    const type = err.type;

    if (type === 'entity.too.large') {
      status = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'Ukuran permintaan melebihi batas.';
    } else if (type === 'entity.parse.failed' || err.status === 400) {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = 'Body JSON tidak valid.';
    } else {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = 'Permintaan tidak dapat diproses.';
    }
  } else {
    // Hanya log kesalahan tak terduga; detail internal tidak dikirim ke klien (NFR-SEC-11).
    req.log?.error(
      {
        event: 'unhandled_error',
        request_id: requestId,
        ...(req.user?.id ? { user_id: req.user.id } : {}),
        duration_ms: Math.max(0, Date.now() - (req.receivedAt ?? Date.now())),
        error_code: code,
        err,
      },
      'unhandled_error',
    );
  }

  res.locals.errorCode = code;
  res.setHeader('X-Request-ID', requestId);
  res.status(status).json(buildErrorResponse(code, message, requestId, details));
}
