import { randomUUID } from 'node:crypto';
import type {
  CreateEmailNotificationRecordInput,
  CreateInAppNotificationRecordInput,
  ListInAppNotificationsRepositoryOptions,
  ListInAppNotificationsResult,
  NotificationLogger,
  NotificationRecord,
  NotificationRepository,
} from '@bridge/notifications';
import type {
  NotificationPort,
  NotifyInAppInput,
  SendEmailInput,
  SendEmailResult,
} from '@bridge/shared';

export class InMemoryNotificationRepository implements NotificationRepository {
  records: NotificationRecord[] = [];
  private readonly clock: () => Date;

  constructor(clock?: () => Date) {
    this.clock = clock ?? (() => new Date('2026-12-28T12:00:00.000Z'));
  }

  async createPendingEmail(
    input: CreateEmailNotificationRecordInput,
  ): Promise<NotificationRecord> {
    const record: NotificationRecord = {
      id: randomUUID(),
      userId: input.userId,
      type: input.type,
      channel: 'email',
      title: input.title,
      body: input.body,
      data: input.data ?? null,
      status: 'pending',
      readAt: null,
      sentAt: null,
      errorMessage: null,
      createdAt: new Date('2026-12-28T12:00:00.000Z'),
    };
    this.records.push(record);
    return record;
  }

  async markSent(id: string, input: { sentAt: Date }): Promise<void> {
    const record = this.records.find((item) => item.id === id);
    if (!record) return;
    record.status = 'sent';
    record.sentAt = input.sentAt;
    record.errorMessage = null;
  }

  async markFailed(id: string, input: { errorMessage: string }): Promise<void> {
    const record = this.records.find((item) => item.id === id);
    if (!record) return;
    record.status = 'failed';
    record.errorMessage = input.errorMessage;
  }

  async findEmailByIdempotencyKey(idempotencyKey: string): Promise<NotificationRecord | null> {
    for (let index = this.records.length - 1; index >= 0; index -= 1) {
      const record = this.records[index];
      if (record.channel === 'email' && record.data?.idempotency_key === idempotencyKey) {
        return record;
      }
    }
    return null;
  }

  async createInApp(input: CreateInAppNotificationRecordInput): Promise<NotificationRecord> {
    const sentAt = input.sentAt ?? this.clock();
    const record: NotificationRecord = {
      id: randomUUID(),
      userId: input.userId,
      type: input.type,
      channel: 'in_app',
      title: input.title,
      body: input.body,
      data: input.data ?? null,
      status: 'sent',
      readAt: null,
      sentAt,
      errorMessage: null,
      createdAt: sentAt,
    };
    this.records.push(record);
    return record;
  }

  async listInApp(
    userId: string,
    options: ListInAppNotificationsRepositoryOptions,
  ): Promise<ListInAppNotificationsResult> {
    const inApp = this.records.filter(
      (record) => record.userId === userId && record.channel === 'in_app',
    );
    const unreadCount = inApp.filter((record) => record.readAt === null).length;
    const filtered = options.unreadOnly
      ? inApp.filter((record) => record.readAt === null)
      : inApp;
    const sorted = [...filtered].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
    const start = (options.page - 1) * options.limit;
    const data = sorted.slice(start, start + options.limit);

    return {
      data,
      total: filtered.length,
      unreadCount,
    };
  }

  async findInAppById(id: string): Promise<NotificationRecord | null> {
    return (
      this.records.find((record) => record.id === id && record.channel === 'in_app') ?? null
    );
  }

  async markRead(id: string, userId: string, readAt: Date): Promise<NotificationRecord | null> {
    const record = this.records.find(
      (item) => item.id === id && item.userId === userId && item.channel === 'in_app',
    );
    if (!record) return null;
    if (record.readAt === null) {
      record.readAt = readAt;
    }
    return record;
  }

  async markAllRead(userId: string, readAt: Date): Promise<number> {
    let updated = 0;
    for (const record of this.records) {
      if (
        record.userId === userId &&
        record.channel === 'in_app' &&
        record.readAt === null
      ) {
        record.readAt = readAt;
        updated += 1;
      }
    }
    return updated;
  }
}

export interface CapturedNotificationLog {
  level: 'info' | 'warn' | 'error';
  data: Record<string, unknown>;
  message?: string;
}

export function createCapturingNotificationLogger(): {
  logs: CapturedNotificationLog[];
  logger: NotificationLogger;
} {
  const logs: CapturedNotificationLog[] = [];

  return {
    logs,
    logger: {
      info(data, message) {
        logs.push({ level: 'info', data, message });
      },
      warn(data, message) {
        logs.push({ level: 'warn', data, message });
      },
      error(data, message) {
        logs.push({ level: 'error', data, message });
      },
    },
  };
}

export interface RecordingNotificationPort extends NotificationPort {
  emails: SendEmailInput[];
  inApp: NotifyInAppInput[];
}

/** Port notifikasi sync untuk pengujian integrasi yang tidak menguji email. */
export function createRecordingNotificationPort(): RecordingNotificationPort {
  const emails: SendEmailInput[] = [];
  const inApp: NotifyInAppInput[] = [];

  return {
    emails,
    inApp,
    async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
      emails.push(input);
      return {
        id: randomUUID(),
        status: 'sent',
        providerMessageId: null,
        error: null,
      };
    },
    async notifyInApp(input: NotifyInAppInput): Promise<{ id: string }> {
      inApp.push(input);
      return { id: randomUUID() };
    },
  };
}
