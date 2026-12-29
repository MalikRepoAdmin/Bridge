import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createEmailDeliveryProducer,
  createEmailDeliveryWorker,
  type EmailDeliveryWorkerHandle,
} from '@bridge/queue';
import {
  EmailDeliveryError,
  createEmailDeliveryProcessor,
  createInMemoryEmailDedupeStore,
  createNotificationService,
  type EmailProvider,
  type OutgoingEmail,
} from '@bridge/notifications';
import type { SendEmailInput } from '@bridge/shared';
import { createRedisEmailDedupeStore } from '../src/modules/notifications/redis-email-dedupe-store.js';
import {
  InMemoryNotificationRepository,
  createCapturingNotificationLogger,
} from './helpers/in-memory-notifications.js';

const redisUrl = process.env.TEST_REDIS_URL;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  description: string,
  timeoutMs = 8_000,
  intervalMs = 20,
): Promise<T> {
  const startedAt = Date.now();
  let lastError: unknown;

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }

  throw new Error(
    `waitFor timeout: ${description}${lastError ? ` (${String(lastError)})` : ''}`,
  );
}

function registrationEmailInput(overrides: Partial<SendEmailInput> = {}): SendEmailInput {
  const userId = randomUUID();
  return {
    to: 'budi@example.com',
    toName: 'Budi',
    template: 'registration_confirmation' as const,
    params: { role: 'seeker', loginUrl: 'https://app.bridge.id/login' },
    userId,
    type: 'auth.registration_confirmation',
    entityId: userId,
    idempotencyKey: `auth.registration_confirmation:${userId}:budi@example.com`,
    requestId: 'req-outbox-int-1',
    ...overrides,
  };
}

describe.skipIf(!redisUrl)('T-NOT-02 integrasi Redis dedupe email & outbox retry', () => {
  const url = redisUrl ?? '';

  it('RedisEmailDedupeStore: acquire atomik SET NX EX, release, dan kedaluwarsa TTL', async () => {
    const store = createRedisEmailDedupeStore({ redisUrl: url });
    const key = `bridge:test:email_dedupe:${randomUUID()}`;

    try {
      await expect(store.acquire(key, 30)).resolves.toBe(true);
      await expect(store.acquire(key, 30)).resolves.toBe(false);

      await store.release(key);
      await expect(store.acquire(key, 1)).resolves.toBe(true);
      await expect(store.acquire(key, 1)).resolves.toBe(false);

      await sleep(1_200);
      await expect(store.acquire(key, 1)).resolves.toBe(true);
      await store.release(key);
    } finally {
      await store.close();
    }
  });

  async function createHarness(options: {
    provider: EmailProvider;
    attempts?: number;
    backoffMs?: number;
  }) {
    const queueName = `bridge-email-test-${randomUUID().slice(0, 8)}`;
    const repository = new InMemoryNotificationRepository(() => new Date('2026-12-29T12:00:00.000Z'));
    const { logs, logger } = createCapturingNotificationLogger();
    const producer = createEmailDeliveryProducer({
      redisUrl: url,
      queueName,
      attempts: options.attempts ?? 4,
      backoffMs: options.backoffMs ?? 20,
      logger,
    });
    const deliver = createEmailDeliveryProcessor({
      provider: options.provider,
      repository,
      logger,
      now: () => new Date('2026-12-29T12:00:00.000Z'),
    });
    const worker: EmailDeliveryWorkerHandle = createEmailDeliveryWorker({
      redisUrl: url,
      queueName,
      concurrency: 1,
      deliver,
      logger,
    });
    const service = createNotificationService({
      provider: options.provider,
      repository,
      logger,
      dedupe: { store: createInMemoryEmailDedupeStore(), windowSeconds: 60 },
      outbox: producer,
    });

    return {
      queueName,
      repository,
      logs,
      producer,
      worker,
      service,
      async cleanup() {
        await worker.close().catch(() => undefined);
        await producer.queue.obliterate({ force: true }).catch(() => undefined);
        await producer.close().catch(() => undefined);
      },
    };
  }

  it('sendEmail → outbox Redis → worker mengirim Brevo, menandai sent, dan dedupe mencegah job ganda', async () => {
    const emailCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push(message);
        return { providerMessageId: `<redis-msg-${emailCalls.length}@brevo>` };
      },
    };
    const harness = await createHarness({ provider });

    try {
      await harness.worker.waitUntilReady();
      const input = registrationEmailInput();
      const queued = await harness.service.sendEmail(input);

      expect(queued).toMatchObject({
        status: 'pending',
        providerMessageId: null,
        error: null,
      });
      expect(harness.repository.records).toHaveLength(1);
      const record = harness.repository.records[0];
      expect(record).toMatchObject({
        id: queued.id,
        userId: input.userId,
        type: 'auth.registration_confirmation',
        channel: 'email',
      });

      await waitFor(
        () => record.status === 'sent' && record.sentAt !== null,
        'email notification sent',
      );
      await waitFor(
        () => harness.logs.some((entry) => entry.data.event === 'email_job_completed'),
        'email_job_completed log',
      );
      expect(emailCalls).toHaveLength(1);
      expect(emailCalls[0]).toMatchObject({
        to: 'budi@example.com',
        template: 'registration_confirmation',
      });
      expect(record.errorMessage).toBeNull();

      const events = harness.logs.map((entry) => entry.data.event);
      expect(events).toEqual(
        expect.arrayContaining(['email_enqueued', 'email_sent', 'email_job_completed']),
      );
      const sentLog = harness.logs.find((entry) => entry.data.event === 'email_sent');
      expect(sentLog?.data).toMatchObject({
        notification_id: record.id,
        channel: 'email',
        status: 'sent',
        provider_message_id: '<redis-msg-1@brevo>',
        attempt: 1,
        max_attempts: 4,
      });

      // Duplikat dalam jendela dedupe tidak membuat job/email baru.
      const duplicate = await harness.service.sendEmail({
        ...input,
        requestId: 'req-outbox-int-dup',
      });
      expect(duplicate).toMatchObject({
        id: record.id,
        status: 'sent',
        deduplicated: true,
      });
      await sleep(100);
      expect(emailCalls).toHaveLength(1);
      expect(harness.repository.records).toHaveLength(1);
      expect(
        harness.logs.some((entry) => entry.data.event === 'email_deduplicated'),
      ).toBe(true);
    } finally {
      await harness.cleanup();
    }
  }, 20_000);

  it('galat sementara (500) di-retry singkat dengan backoff lalu berhasil menandai sent', async () => {
    let attempts = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        attempts += 1;
        if (attempts <= 2) {
          throw new EmailDeliveryError('Brevo API HTTP 500 untuk budi@example.com', {
            providerStatus: 500,
            retryable: true,
          });
        }
        return { providerMessageId: `<retry-${attempts}@brevo>` };
      },
    };
    const harness = await createHarness({ provider, attempts: 4, backoffMs: 20 });

    try {
      await harness.worker.waitUntilReady();
      const queued = await harness.service.sendEmail(registrationEmailInput());
      const record = harness.repository.records[0];
      expect(record.id).toBe(queued.id);

      await waitFor(() => record.status === 'sent', 'retry eventually sent', 8_000);
      await waitFor(
        () => harness.logs.some((entry) => entry.data.event === 'email_job_completed'),
        'email_job_completed log',
      );
      expect(attempts).toBe(3);
      expect(record.errorMessage).toBeNull();

      const retryLogs = harness.logs.filter(
        (entry) => entry.data.event === 'email_retry_scheduled',
      );
      expect(retryLogs.length).toBeGreaterThanOrEqual(2);
      expect(retryLogs[0].data).toMatchObject({
        notification_id: record.id,
        channel: 'email',
        status: 'pending',
        will_retry: true,
        attempt: 1,
        max_attempts: 4,
        error_code: 'EMAIL_PROVIDER_ERROR',
      });
      const finalSent = harness.logs.find((entry) => entry.data.event === 'email_sent');
      expect(finalSent?.data).toMatchObject({
        notification_id: record.id,
        status: 'sent',
        attempt: 3,
        max_attempts: 4,
        provider_message_id: '<retry-3@brevo>',
      });
      expect(JSON.stringify(harness.logs)).not.toContain('budi@example.com');
    } finally {
      await harness.cleanup();
    }
  }, 20_000);

  it('galat sementara yang habis percobaan (3x) menandai notifikasi failed dengan error tersanitasi', async () => {
    let attempts = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        attempts += 1;
        throw new EmailDeliveryError('Brevo API HTTP 503 untuk budi@example.com', {
          providerStatus: 503,
          retryable: true,
        });
      },
    };
    const harness = await createHarness({ provider, attempts: 3, backoffMs: 20 });

    try {
      await harness.worker.waitUntilReady();
      await harness.service.sendEmail(registrationEmailInput());
      const record = harness.repository.records[0];

      await waitFor(() => record.status === 'failed', 'retries exhausted → failed', 8_000);
      const jobFailed = await waitFor(
        () =>
          harness.logs.find(
            (entry) => entry.data.event === 'email_job_failed' && entry.data.status === 'failed',
          ),
        'email_job_failed log',
      );
      expect(attempts).toBe(3);
      expect(record.errorMessage).toContain('HTTP 503');
      expect(record.errorMessage).toContain('[REDACTED_EMAIL]');
      expect(record.errorMessage).not.toContain('budi@example.com');

      const failedLog = harness.logs.find(
        (entry) => entry.data.event === 'email_failed' && entry.data.will_retry === false,
      );
      expect(failedLog?.level).toBe('error');
      expect(failedLog?.data).toMatchObject({
        event: 'email_failed',
        notification_id: record.id,
        channel: 'email',
        status: 'failed',
        will_retry: false,
        attempt: 3,
        max_attempts: 3,
        error_code: 'EMAIL_PROVIDER_ERROR',
      });
      expect(jobFailed).toBeDefined();
      expect(JSON.stringify(harness.logs)).not.toContain('budi@example.com');
    } finally {
      await harness.cleanup();
    }
  }, 20_000);

  it('galat permanen (400) tidak di-retry: 1 percobaan lalu failed', async () => {
    let attempts = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        attempts += 1;
        throw new EmailDeliveryError('Brevo API menolak email (HTTP 400)', {
          providerStatus: 400,
          retryable: false,
        });
      },
    };
    const harness = await createHarness({ provider, attempts: 4, backoffMs: 20 });

    try {
      await harness.worker.waitUntilReady();
      await harness.service.sendEmail(registrationEmailInput());
      const record = harness.repository.records[0];

      await waitFor(() => record.status === 'failed', 'permanent failure → failed', 5_000);
      await waitFor(
        () => harness.logs.some((entry) => entry.data.event === 'email_job_failed'),
        'email_job_failed log',
      );
      await sleep(150);
      expect(attempts).toBe(1);
      expect(record.errorMessage).toContain('HTTP 400');

      const failedLog = harness.logs.find((entry) => entry.data.event === 'email_failed');
      expect(failedLog?.data).toMatchObject({
        notification_id: record.id,
        status: 'failed',
        will_retry: false,
        retryable: false,
        attempt: 1,
        max_attempts: 4,
      });
      const jobFailed = harness.logs.find((entry) => entry.data.event === 'email_job_failed');
      expect(jobFailed?.data).toMatchObject({
        status: 'failed',
        attempts_made: 1,
        max_attempts: 4,
        error_code: 'EMAIL_PROVIDER_ERROR',
      });
    } finally {
      await harness.cleanup();
    }
  }, 20_000);
});
