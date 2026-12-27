import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(AppError.notFound(`Endpoint tidak ditemukan: ${req.method} ${req.path}`));
}
