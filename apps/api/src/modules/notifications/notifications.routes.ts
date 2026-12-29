import { Router } from 'express';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import type { InAppNotificationService } from '@bridge/notifications';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';

const BOOLEAN_QUERY_VALUES = ['true', 'false', '1', '0'] as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ListMyNotificationsQuerySchema = z.object({
  unread_only: z
    .union([z.boolean(), z.enum(BOOLEAN_QUERY_VALUES)])
    .optional()
    .transform((value) => value === true || value === 'true' || value === '1'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const NotificationIdParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID notifikasi harus berupa UUID yang valid'),
});

export type ListMyNotificationsQuery = z.infer<typeof ListMyNotificationsQuerySchema>;
export type NotificationIdParams = z.infer<typeof NotificationIdParamsSchema>;

type Validated<T> = { validated?: { query?: T; params?: T } };

export function createNotificationsRouter(
  inAppNotificationService: InAppNotificationService,
  authService: AuthService,
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);

  router.get(
    '/',
    authenticate,
    validate({ query: ListMyNotificationsQuerySchema }),
    async (req, res, next) => {
      try {
        const user = req.user;
        if (!user) {
          throw AppError.unauthorized('Autentikasi diperlukan');
        }

        const query = (req as Request & Validated<ListMyNotificationsQuery>).validated?.query;
        if (!query) {
          throw AppError.validation('Validasi input gagal');
        }

        const result = await inAppNotificationService.listForUser(user.id, {
          unreadOnly: query.unread_only,
          page: query.page,
          limit: query.limit,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/read-all', authenticate, async (req, res, next) => {
    try {
      const user = req.user;
      if (!user) {
        throw AppError.unauthorized('Autentikasi diperlukan');
      }

      const result = await inAppNotificationService.markAllRead(user.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id/read',
    authenticate,
    validate({ params: NotificationIdParamsSchema }),
    async (req, res, next) => {
      try {
        const user = req.user;
        if (!user) {
          throw AppError.unauthorized('Autentikasi diperlukan');
        }

        const params = (req as Request & Validated<NotificationIdParams>).validated?.params;
        if (!params) {
          throw AppError.validation('Validasi input gagal');
        }

        const notification = await inAppNotificationService.markRead(user.id, params.id);
        res.status(200).json(notification);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
