import type { NextFunction, Request, Response } from 'express';
import { AppError } from '@bridge/shared';
import type { AuthService } from '@bridge/auth';
import { ACCESS_COOKIE } from '../../modules/auth/cookies.js';

export function createAuthenticate(authService: AuthService) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const accessToken = req.cookies?.[ACCESS_COOKIE] as string | undefined;

      if (!accessToken) {
        next(AppError.unauthorized('Autentikasi diperlukan'));
        return;
      }

      req.user = await authService.authenticate(accessToken);
      next();
    } catch (err) {
      next(err);
    }
  };
}
