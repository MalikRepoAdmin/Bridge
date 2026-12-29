import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createEmailDeliveryProducer,
} from '@bridge/queue';
import type {
  CreateEmailNotificationRecordInput,
  EmailProvider,
  NotificationRecord,
  NotificationRepository,
} from '@bridge/notifications';
import { createEmailWorkerRuntime } from '../src/email-runtime.js';
import { createWorkerLogger } from '../src/logger.js';
import { createLogCapture } from './helpers/log-capture.js';
import { makeWorkerEnv } from './helpers/worker-env.js';

const redisUrl = process.env.TEST_REDIS_URL;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  check: () => T | null | undefined | false,
  description: string,
  timeoutMs = 8_000,
  intervalMs = 20,
): Promise<T> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const value = check();
    if (value) return value;
    await sleep(intervalMs);
  }
  throw new Error(`waitFor timeout: ${description}`);
}

class SimpleEmailRepository implements NotificationRepository {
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
      createdAt: new Date('2026-12-29T12:00:00.000Z'),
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

describe.skipIf(!redisUrl)('T-NOT-02 integrasi email worker runtime + Redis/BullMQ', () => {
  const url = redisUrl ?? '';

  it('memproses job email dari outbox dengan retry singkat dan menandai notifikasi sent', async () => {
    const queueName = `bridge-email-worker-test-${randomUUID().slice(0, 8)}`;
    const env = makeWorkerEnv({
      APP_NAME: 'bridge-email-worker-integ',
      LOG_LEVEL: 'info',
      REDIS_URL: url,
    });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);
    const repository = new SimpleEmailRepository();
    let providerCalls = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        providerCalls += 1;
        if (providerCalls === 1) {
          throw new Error('gangguan jaringan sementara');
        }
        return { providerMessageId: '<worker-int@brevo>' };
      },
    };

    const producer = createEmailDeliveryProducer({
      redisUrl: url,
      queueName,
      attempts: 3,
      backoffMs: 20,
      logger: {
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
    });
    const runtime = createEmailWorkerRuntime({
      env,
      logger,
      queueName,
      concurrency: 1,
      provider,
      repository,
    });

    try {
      runtime.start();
      const pending = await repository.createPendingEmail({
        userId: randomUUID(),
        type: 'auth.registration_confirmation',
        title: 'Judul',
        body: 'Ringkasan',
      });

      const enqueued = await producer.enqueue({
        id: pending.id,
        notificationId: pending.id,
        userId: pending.userId,
        type: 'auth.registration_confirmation',
        template: 'registration_confirmation',
        requestId: 'req-worker-email-1',
        message: {
          to: 'budi@example.com',
          subject: 'Selamat datang di Bridge',
          html: '<!doctype html><p>Halo</p>',
          text: 'Halo',
          type: 'auth.registration_confirmation',
          template: 'registration_confirmation',
        },
      });
      expect(enqueued.jobId).toBeTruthy();

      await waitFor(() => pending.status === 'sent', 'notifikasi terkirim setelah retry');
      await waitFor(
        () => capture.lines().some((line) => line.event === 'email_job_completed'),
        'log email_job_completed',
      );
      expect(providerCalls).toBe(2);
      expect(pending.sentAt).not.toBeNull();
      expect(pending.errorMessage).toBeNull();

      const events = capture.lines().map((line) => line.event);
      expect(events).toEqual(
        expect.arrayContaining([
          'email_worker_started',
          'email_retry_scheduled',
          'email_sent',
          'email_job_completed',
        ]),
      );
      expect(capture.raw()).not.toContain('budi@example.com');
    } finally {
      await runtime.stop('cleanup');
      await producer.queue.obliterate({ force: true }).catch(() => undefined);
      await producer.close().catch(() => undefined);
    }

    expect(capture.lines().some((line) => line.event === 'email_worker_stopped')).toBe(true);
  }, 20_000);
});
