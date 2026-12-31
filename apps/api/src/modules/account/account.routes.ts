import { Router, type Request } from 'express';
import { z } from 'zod';
import { AppError } from '@bridge/shared';
import type { AccountService, AuthService } from '@bridge/auth';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';

const DeleteAccountRequestSchema = z
  .object({
    password: z.string().min(1).max(255),
  })
  .strict();

type BodyValidated<T> = { validated?: { body?: T } };

function requireUserId(req: Request): string {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
  return req.user.id;
}

export function createAccountRouter(
  accountService: AccountService,
  authService: AuthService,
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);

  // T-AUT-08 / FR-AUT-15: hapus akun (soft delete + purge + hapus file CV).
  router.delete(
    '/me',
    authenticate,
    validate({ body: DeleteAccountRequestSchema }),
    async (req, res, next) => {
      try {
        const body = (req as Request & BodyValidated<{ password: string }>).validated?.body;
        if (!body) {
          throw AppError.validation('Validasi input gagal', [
            {
              field: 'password',
              code: 'CONFIRMATION_REQUIRED',
              message: 'Kata sandi konfirmasi wajib diisi',
            },
          ]);
        }
        const result = await accountService.deleteAccount(requireUserId(req), body, {
          ...(req.requestId ? { requestId: req.requestId } : {}),
        });
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AUT-08 / NFR-PRV-02: ekspor salinan data pengguna (JSON, tanpa rahasia).
  router.get('/me/data-export', authenticate, async (req, res, next) => {
    try {
      const data = await accountService.exportData(requireUserId(req));
      res.setHeader('Content-Disposition', 'attachment; filename="bridge-data-export.json"');
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
