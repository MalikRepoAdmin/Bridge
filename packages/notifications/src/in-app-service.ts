import { AppError } from '@bridge/shared';
import { NotificationError, NotificationValidationError } from './errors.js';
import type {
  CreateInAppNotificationServiceOptions,
  InAppNotificationService,
  ListInAppNotificationsQuery,
  MarkAllReadResponse,
  NotificationListResponse,
  NotificationRecord,
  NotificationRepository,
  PublicNotification,
} from './types.js';

export const DEFAULT_IN_APP_NOTIFICATION_PAGE = 1;
export const DEFAULT_IN_APP_NOTIFICATION_LIMIT = 20;
export const MAX_IN_APP_NOTIFICATION_LIMIT = 100;

function repositoryMissingError(operation: string): NotificationError {
  return new NotificationError(
    operation,
    'Repository notifikasi belum mendukung operasi notifikasi in-app.',
    { code: 'NOTIFICATION_REPOSITORY_ERROR' },
  );
}

export function toPublicNotification(record: NotificationRecord): PublicNotification {
  return {
    id: record.id,
    user_id: record.userId,
    type: record.type,
    channel: record.channel,
    title: record.title,
    body: record.body,
    data: record.data ?? null,
    status: record.status,
    read_at: record.readAt ? record.readAt.toISOString() : null,
    sent_at: record.sentAt ? record.sentAt.toISOString() : null,
    error_message: record.errorMessage ?? null,
    created_at: record.createdAt.toISOString(),
  };
}

/**
 * Layanan baca & tandai-baca notifikasi in-app (T-NOT-05, TRD-14 §5).
 * Hanya mengekspos notifikasi channel `in_app` milik pengguna bersangkutan;
 * status pengiriman email tetap internal.
 */
export function createInAppNotificationService(
  repository: NotificationRepository,
  options: CreateInAppNotificationServiceOptions = {},
): InAppNotificationService {
  const now = options.now ?? (() => new Date());

  return {
    async listForUser(
      userId: string,
      query: ListInAppNotificationsQuery = {},
    ): Promise<NotificationListResponse> {
      if (!repository.listInApp) {
        throw repositoryMissingError('in_app_list');
      }

      const page = query.page ?? DEFAULT_IN_APP_NOTIFICATION_PAGE;
      const limit = query.limit ?? DEFAULT_IN_APP_NOTIFICATION_LIMIT;
      if (!Number.isInteger(page) || page < 1) {
        throw new NotificationValidationError("Parameter 'page' harus bilangan bulat >= 1", {
          code: 'INVALID_IN_APP_INPUT',
        });
      }
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_IN_APP_NOTIFICATION_LIMIT) {
        throw new NotificationValidationError(
          `Parameter 'limit' harus bilangan bulat 1..${MAX_IN_APP_NOTIFICATION_LIMIT}`,
          { code: 'INVALID_IN_APP_INPUT' },
        );
      }

      const result = await repository.listInApp(userId, {
        unreadOnly: query.unreadOnly ?? false,
        page,
        limit,
      });

      return {
        data: result.data.map(toPublicNotification),
        meta: {
          page,
          limit,
          total: result.total,
        },
        unread_count: result.unreadCount,
      };
    },

    async markRead(userId: string, notificationId: string): Promise<PublicNotification> {
      if (!repository.findInAppById || !repository.markRead) {
        throw repositoryMissingError('in_app_mark_read');
      }

      const existing = await repository.findInAppById(notificationId);
      if (!existing || existing.channel !== 'in_app') {
        throw AppError.notFound('Notifikasi tidak ditemukan');
      }
      if (existing.userId !== userId) {
        throw AppError.forbidden('Akses ditolak');
      }
      if (existing.readAt !== null) {
        return toPublicNotification(existing);
      }

      const updated = await repository.markRead(notificationId, userId, now());
      if (!updated) {
        throw AppError.notFound('Notifikasi tidak ditemukan');
      }

      return toPublicNotification(updated);
    },

    async markAllRead(userId: string): Promise<MarkAllReadResponse> {
      if (!repository.markAllRead) {
        throw repositoryMissingError('in_app_mark_all_read');
      }

      const updated = await repository.markAllRead(userId, now());
      return { updated };
    },
  };
}
