import { Router } from 'express';
import type { Request, RequestHandler } from 'express';
import type { AppEnv } from '@bridge/config';
import { AppError } from '@bridge/shared';
import {
  ForgotPasswordSchema,
  LoginSchema,
  RegisterSchema,
  ResetPasswordSchema,
  type AuthRateLimiter,
  type AuthService,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
} from '@bridge/auth';
import { validate } from '../../http/middleware/validate.js';
import { createAuthRateLimitMiddleware } from '../../http/middleware/auth-rate-limit.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies } from './cookies.js';

type Validated<T> = { validated?: { body?: T } };

export interface AuthRouterOptions {
  authRateLimiter?: AuthRateLimiter;
}

export function createAuthRouter(
  authService: AuthService,
  env: AppEnv,
  options: AuthRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const passThrough: RequestHandler = (_req, _res, next) => next();
  const limiter = options.authRateLimiter;
  const registerRateLimit = limiter
    ? createAuthRateLimitMiddleware(limiter, 'register')
    : passThrough;
  const forgotRateLimit = limiter
    ? createAuthRateLimitMiddleware(limiter, 'password_forgot')
    : passThrough;
  const resetRateLimit = limiter
    ? createAuthRateLimitMiddleware(limiter, 'password_reset')
    : passThrough;

  router.post(
    '/register',
    registerRateLimit,
    validate({ body: RegisterSchema }),
    async (req, res, next) => {
    try {
      const body = (req as Request & Validated<RegisterInput>).validated?.body;
      if (!body) {
        throw AppError.validation('Validasi input gagal');
      }

      const user = await authService.register(body, {
        ...(req.requestId ? { requestId: req.requestId } : {}),
      });
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', validate({ body: LoginSchema }), async (req, res, next) => {
    try {
      const body = (req as Request & Validated<LoginInput>).validated?.body;
      if (!body) {
        throw AppError.validation('Validasi input gagal');
      }

      const ipAddress = req.ip ?? req.socket.remoteAddress ?? 'unknown';
      const session = await authService.login(body, { ipAddress });
      setAuthCookies(res, session, env);
      res.status(200).json({ user: session.user });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/password/forgot',
    forgotRateLimit,
    validate({ body: ForgotPasswordSchema }),
    async (req, res, next) => {
      try {
        const body = (req as Request & Validated<ForgotPasswordInput>).validated?.body;
        if (!body) {
          throw AppError.validation('Validasi input gagal');
        }

        const result = await authService.forgotPassword(body, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
        });
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/password/reset',
    resetRateLimit,
    validate({ body: ResetPasswordSchema }),
    async (req, res, next) => {
      try {
        const body = (req as Request & Validated<ResetPasswordInput>).validated?.body;
        if (!body) {
          throw AppError.validation('Validasi input gagal');
        }

        const result = await authService.resetPassword(body, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/refresh', async (req, res, next) => {
    try {
      const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      if (!refreshToken) {
        throw AppError.unauthorized('Refresh token tidak ditemukan');
      }

      const session = await authService.refresh(refreshToken);
      setAuthCookies(res, session, env);
      res.status(200).json({ user: session.user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', authenticate, async (req, res, next) => {
    try {
      const refreshToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      await authService.logout(refreshToken);
      clearAuthCookies(res);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', authenticate, (req, res) => {
    res.status(200).json({ user: req.user });
  });

  return router;
}
