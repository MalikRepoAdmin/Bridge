import type { DatabaseClient, Prisma } from '@bridge/database';
import { NotificationError } from './errors.js';
import type {
  CreateEmailNotificationRecordInput,
  CreateInAppNotificationRecordInput,
  ListInAppNotificationsRepositoryOptions,
  ListInAppNotificationsResult,
  NotificationRecord,
  NotificationRepository,
  NotificationChannel,
  NotificationStatus,
} from './types.js';

interface PrismaNotificationShape {
  id: string;
  userId: string;
  type: string;
  channel: string;
  title: string;
  body: string;
  data: unknown;
  status: string;
  readAt: Date | null;
  sentAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}

function toDataRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function toNotificationRecord(row: PrismaNotificationShape): NotificationRecord {
  return {
    id: row.id,
    userId: row.userId,
    type: row.type,
    channel: row.channel as NotificationChannel,
    title: row.title,
    body: row.body,
    data: toDataRecord(row.data),
    status: row.status as NotificationStatus,
    readAt: row.readAt ?? null,
    sentAt: row.sentAt ?? null,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt,
  };
}

function repositoryError(message: string, cause: unknown): NotificationError {
  return new NotificationError('repository', message, {
    code: 'NOTIFICATION_REPOSITORY_ERROR',
    cause,
  });
}

/**
 * Adapter Prisma untuk port `NotificationRepository` (tabel `notifications`,
 * channel email & in_app) sesuai TRD-14 §3–§5.
 */
export function createPrismaNotificationRepository(
  prisma: DatabaseClient,
): NotificationRepository {
  return {
    async createPendingEmail(
      input: CreateEmailNotificationRecordInput,
    ): Promise<NotificationRecord> {
      try {
        const created = await prisma.notification.create({
          data: {
            userId: input.userId,
            type: input.type,
            channel: 'email',
            title: input.title,
            body: input.body,
            ...(input.data !== undefined && input.data !== null
              ? { data: input.data as Prisma.InputJsonValue }
              : {}),
            status: 'pending',
          },
        });
        return toNotificationRecord(created);
      } catch (error) {
        throw repositoryError('Gagal menyimpan notifikasi email', error);
      }
    },

    async markSent(id: string, input: { sentAt: Date }): Promise<void> {
      try {
        await prisma.notification.update({
          where: { id },
          data: {
            status: 'sent',
            sentAt: input.sentAt,
            errorMessage: null,
          },
        });
      } catch (error) {
        throw repositoryError('Gagal memperbarui status notifikasi terkirim', error);
      }
    },

    async markFailed(id: string, input: { errorMessage: string }): Promise<void> {
      try {
        await prisma.notification.update({
          where: { id },
          data: {
            status: 'failed',
            errorMessage: input.errorMessage,
          },
        });
      } catch (error) {
        throw repositoryError('Gagal memperbarui status notifikasi gagal', error);
      }
    },

    async findEmailByIdempotencyKey(idempotencyKey: string): Promise<NotificationRecord | null> {
      try {
        const row = await prisma.notification.findFirst({
          where: {
            channel: 'email',
            data: {
              path: ['idempotency_key'],
              equals: idempotencyKey,
            },
          },
          orderBy: { createdAt: 'desc' },
        });
        return row ? toNotificationRecord(row) : null;
      } catch (error) {
        throw repositoryError('Gagal mencari notifikasi email berdasarkan idempotency key', error);
      }
    },

    async createInApp(input: CreateInAppNotificationRecordInput): Promise<NotificationRecord> {
      try {
        const sentAt = input.sentAt ?? new Date();
        const created = await prisma.notification.create({
          data: {
            userId: input.userId,
            type: input.type,
            channel: 'in_app',
            title: input.title,
            body: input.body,
            ...(input.data !== undefined && input.data !== null
              ? { data: input.data as Prisma.InputJsonValue }
              : {}),
            status: 'sent',
            sentAt,
            readAt: null,
          },
        });
        return toNotificationRecord(created);
      } catch (error) {
        throw repositoryError('Gagal menyimpan notifikasi in-app', error);
      }
    },

    async listInApp(
      userId: string,
      options: ListInAppNotificationsRepositoryOptions,
    ): Promise<ListInAppNotificationsResult> {
      try {
        const where = {
          userId,
          channel: 'in_app' as const,
          ...(options.unreadOnly ? { readAt: null } : {}),
        };
        const skip = (options.page - 1) * options.limit;

        const [rows, total, unreadCount] = await prisma.$transaction([
          prisma.notification.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip,
            take: options.limit,
          }),
          prisma.notification.count({ where }),
          prisma.notification.count({
            where: { userId, channel: 'in_app', readAt: null },
          }),
        ]);

        return {
          data: rows.map(toNotificationRecord),
          total,
          unreadCount,
        };
      } catch (error) {
        throw repositoryError('Gagal mengambil daftar notifikasi in-app', error);
      }
    },

    async findInAppById(id: string): Promise<NotificationRecord | null> {
      try {
        const row = await prisma.notification.findFirst({
          where: { id, channel: 'in_app' },
        });
        return row ? toNotificationRecord(row) : null;
      } catch (error) {
        throw repositoryError('Gagal mencari notifikasi in-app', error);
      }
    },

    async markRead(
      id: string,
      userId: string,
      readAt: Date,
    ): Promise<NotificationRecord | null> {
      try {
        const existing = await prisma.notification.findFirst({
          where: { id, userId, channel: 'in_app' },
        });
        if (!existing) return null;
        if (existing.readAt !== null) return toNotificationRecord(existing);

        const updated = await prisma.notification.update({
          where: { id },
          data: { readAt },
        });
        return toNotificationRecord(updated);
      } catch (error) {
        throw repositoryError('Gagal menandai notifikasi in-app sudah dibaca', error);
      }
    },

    async markAllRead(userId: string, readAt: Date): Promise<number> {
      try {
        const result = await prisma.notification.updateMany({
          where: { userId, channel: 'in_app', readAt: null },
          data: { readAt },
        });
        return result.count;
      } catch (error) {
        throw repositoryError('Gagal menandai semua notifikasi in-app sudah dibaca', error);
      }
    },
  };
}
