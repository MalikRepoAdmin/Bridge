import type { Response } from 'express';
import type { AppEnv } from '@bridge/config';
import type { AuthSession } from '@bridge/auth';

export const ACCESS_COOKIE = 'bridge_access';
export const REFRESH_COOKIE = 'bridge_refresh';
export const CSRF_COOKIE = 'bridge_csrf';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export function setAuthCookies(res: Response, session: AuthSession, env: AppEnv): void {
  res.cookie(ACCESS_COOKIE, session.accessToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(REFRESH_COOKIE, session.refreshToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS * 1000,
  });

  res.cookie(CSRF_COOKIE, session.csrfToken, {
    httpOnly: false,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
  });

  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: REFRESH_COOKIE_PATH,
  });

  res.clearCookie(CSRF_COOKIE, {
    httpOnly: false,
    secure: true,
    sameSite: 'lax',
    path: '/',
  });
}
