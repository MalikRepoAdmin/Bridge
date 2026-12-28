import type { DatabaseClient, Prisma } from '@bridge/database';
import { NotificationError } from './errors.js';
import type {
  CreateEmailNotificationRecordInput,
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
 * channel email). Dipakai backend-api (API maupun worker) untuk mencatat status
 * pengiriman email Brevo (pending → sent/failed) sesuai TRD-14 §3–§4.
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
  };
}
