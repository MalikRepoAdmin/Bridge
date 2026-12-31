import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import { CSRF_COOKIE } from '../../modules/auth/cookies.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const DEFAULT_EXEMPT_PATHS = new Set([
  '/api/v1/auth/register',
  '/api/v1/auth/login',
  '/api/v1/auth/refresh',
  '/api/v1/auth/password/forgot',
  '/api/v1/auth/password/reset',
]);

export interface CsrfProtectionOptions {
  exemptPaths?: string[];
  /** Awalan path yang dikecualikan (mis. endpoint publik tanpa cookie). */
  exemptPathPrefixes?: string[];
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function csrfProtection(options: CsrfProtectionOptions = {}) {
  const exemptPaths = new Set(options.exemptPaths ?? DEFAULT_EXEMPT_PATHS);
  const exemptPrefixes = options.exemptPathPrefixes ?? [];

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    if (
      exemptPaths.has(req.path) ||
      exemptPrefixes.some((prefix) => req.path.startsWith(prefix))
    ) {
      next();
      return;
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE];
    const headerToken = req.header('x-csrf-token');

    if (
      typeof cookieToken !== 'string' ||
      typeof headerToken !== 'string' ||
      !safeEqual(cookieToken, headerToken)
    ) {
      next(AppError.forbidden('Token CSRF tidak valid atau tidak ada'));
      return;
    }

    next();
  };
}
