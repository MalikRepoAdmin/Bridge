import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type { UserRole } from '@bridge/auth';

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Autentikasi diperlukan'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(AppError.forbidden('Anda tidak memiliki akses untuk peran ini'));
      return;
    }

    next();
  };
}
