import { randomUUID } from 'node:crypto';
import type {
  CreateEmailNotificationRecordInput,
  NotificationLogger,
  NotificationRecord,
  NotificationRepository,
} from '@bridge/notifications';

export class InMemoryNotificationRepository implements NotificationRepository {
  records: NotificationRecord[] = [];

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
