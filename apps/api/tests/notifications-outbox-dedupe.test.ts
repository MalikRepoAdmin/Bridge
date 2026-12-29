import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  EMAIL_DELIVERY_DEFAULT_ATTEMPTS,
  EMAIL_DELIVERY_DEFAULT_BACKOFF_MS,
  EMAIL_DELIVERY_QUEUE_NAME,
  LazyEmailDeliveryOutbox,
  createEmailDeliveryProducer,
} from '@bridge/queue';
import {
  isRetryableEmailError,
  type EmailDeliveryJobPayload,
  type EmailDeliveryOutbox,
  type SendEmailInput,
} from '@bridge/shared';
import {
  EmailDeliveryError,
  NotificationConfigError,
  NotificationValidationError,
  createEmailDeliveryProcessor,
  createEmailProviderFromEnv,
  createInMemoryEmailDedupeStore,
  createNotificationService,
  buildEmailDedupeKey,
  type EmailProvider,
  type OutgoingEmail,
} from '@bridge/notifications';
import {
  InMemoryNotificationRepository,
  createCapturingNotificationLogger,
} from './helpers/in-memory-notifications.js';

const FIXED_NOW = new Date('2026-12-29T12:00:00.000Z');

function buildRegistrationInput(overrides: Partial<SendEmailInput> = {}): SendEmailInput {
  const userId = randomUUID();
  return {
    to: 'budi@example.com',
    toName: 'Budi',
    template: 'registration_confirmation',
    params: { role: 'seeker', loginUrl: 'https://app.bridge.id/login' },
    userId,
    type: 'auth.registration_confirmation',
    entityId: userId,
    idempotencyKey: `auth.registration_confirmation:${userId}:budi@example.com`,
    requestId: 'req-dedupe-1',
    ...overrides,
  };
}

function buildDeliveryPayload(
  notificationId: string | null,
  overrides: Partial<EmailDeliveryJobPayload> = {},
): EmailDeliveryJobPayload {
  const userId = randomUUID();
  return {
    id: notificationId ?? randomUUID(),
    notificationId,
    userId,
    type: 'auth.registration_confirmation',
    template: 'registration_confirmation',
    requestId: 'req-deliver-1',
    message: {
      to: 'budi@example.com',
      toName: 'Budi',
      subject: 'Selamat datang di Bridge',
      html: '<!doctype html><html lang="id"><body>Halo Budi</body></html>',
      text: 'Halo Budi',
      type: 'auth.registration_confirmation',
      template: 'registration_confirmation',
    },
    ...overrides,
  };
}

describe('T-NOT-02 dedupe email berbasis idempotencyKey (TRD-14 §4)', () => {
  it('in-memory dedupe store: acquire atomik, release, dan kedaluwarsa sesuai TTL', async () => {
    let currentMs = FIXED_NOW.getTime();
    const store = createInMemoryEmailDedupeStore({ now: () => new Date(currentMs) });

    await expect(store.acquire('key-a', 60)).resolves.toBe(true);
    await expect(store.acquire('key-a', 60)).resolves.toBe(false);
    await expect(store.acquire('key-b', 60)).resolves.toBe(true);

    await store.release('key-a');
    await expect(store.acquire('key-a', 60)).resolves.toBe(true);

    currentMs += 60_001;
    await expect(store.acquire('key-b', 60)).resolves.toBe(true);
  });

  it('buildEmailDedupeKey memakai hash SHA-256 tanpa membocorkan idempotencyKey/PII', () => {
    const key = buildEmailDedupeKey('auth.registration_confirmation:u1:budi@example.com');
    expect(key).toMatch(/^bridge:email_dedupe:[0-9a-f]{64}$/);
    expect(key).not.toContain('budi@example.com');
    expect(key).toBe(
      buildEmailDedupeKey('auth.registration_confirmation:u1:budi@example.com'),
    );
    expect(key).not.toBe(buildEmailDedupeKey('auth.password_reset:u1:budi@example.com'));
  });

  it('sendEmail mencegah kirim email ganda dalam jendela dedupe dan mengirim lagi setelah kedaluwarsa', async () => {
    let currentMs = FIXED_NOW.getTime();
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    const providerCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        providerCalls.push(message);
        return { providerMessageId: `<msg-${providerCalls.length}@brevo>` };
      },
    };
    const dedupeStore = createInMemoryEmailDedupeStore({ now: () => new Date(currentMs) });
    const service = createNotificationService({
      provider,
      repository,
      logger,
      now: () => new Date(currentMs),
      dedupe: { store: dedupeStore, windowSeconds: 60 },
    });

    const input = buildRegistrationInput();
    const first = await service.sendEmail(input);
    expect(first).toMatchObject({
      status: 'sent',
      providerMessageId: '<msg-1@brevo>',
      error: null,
    });
    expect(first.deduplicated).toBeUndefined();
    expect(providerCalls).toHaveLength(1);
    expect(repository.records).toHaveLength(1);

    const second = await service.sendEmail({ ...input, requestId: 'req-dedupe-2' });
    expect(second).toMatchObject({
      id: first.id,
      status: 'sent',
      providerMessageId: null,
      error: null,
      deduplicated: true,
    });
    expect(providerCalls).toHaveLength(1);
    expect(repository.records).toHaveLength(1);

    const dedupedLog = logs.find((entry) => entry.data.event === 'email_deduplicated');
    expect(dedupedLog?.level).toBe('info');
    expect(dedupedLog?.data).toMatchObject({
      event: 'email_deduplicated',
      request_id: 'req-dedupe-2',
      notification_id: first.id,
      user_id: input.userId,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'deduplicated',
      template: 'registration_confirmation',
      dedupe_window_seconds: 60,
    });
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');

    currentMs += 60_001;
    providerCalls.length = 0;
    const third = await service.sendEmail({ ...input, requestId: 'req-dedupe-3' });
    expect(third).toMatchObject({
      status: 'sent',
      providerMessageId: '<msg-1@brevo>',
      error: null,
    });
    expect(third.deduplicated).toBeUndefined();
    expect(third.id).not.toBe(first.id);
    expect(providerCalls).toHaveLength(1);
    expect(repository.records).toHaveLength(2);
  });

  it('tanpa idempotencyKey tidak di-dedupe; error store dedupe bersifat fail-open', async () => {
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    const providerCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        providerCalls.push(message);
        return { providerMessageId: null };
      },
    };

    const withoutKey = createNotificationService({
      provider,
      repository,
      logger,
      dedupe: { store: createInMemoryEmailDedupeStore() },
    });
    await withoutKey.sendEmail(buildRegistrationInput({ idempotencyKey: undefined }));
    await withoutKey.sendEmail(buildRegistrationInput({ idempotencyKey: undefined }));
    expect(providerCalls).toHaveLength(2);

    providerCalls.length = 0;
    const failingStore = {
      acquire: vi.fn(async () => {
        throw new Error('Redis mati untuk budi@example.com');
      }),
      release: vi.fn(async () => undefined),
    };
    const failOpen = createNotificationService({
      provider,
      repository,
      logger,
      dedupe: { store: failingStore },
    });
    const result = await failOpen.sendEmail(buildRegistrationInput());
    expect(result.status).toBe('sent');
    expect(providerCalls).toHaveLength(1);
    const warnLog = logs.find((entry) => entry.data.event === 'email_dedupe_error');
    expect(warnLog?.level).toBe('warn');
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');
  });
});

describe('T-NOT-02 outbox email + retry singkat (TRD-14 §4)', () => {
  it('sendEmail dengan outbox menyimpan baris pending, enqueue job terstruktur, dan tidak memanggil provider inline', async () => {
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    const provider = vi.fn<EmailProvider['sendEmail']>(async () => ({
      providerMessageId: '<tidak-boleh-dipanggil@brevo>',
    }));
    const enqueued: EmailDeliveryJobPayload[] = [];
    const outbox: EmailDeliveryOutbox = {
      async enqueue(payload) {
        enqueued.push(payload);
        return { jobId: `email-job-${enqueued.length}` };
      },
    };
    const service = createNotificationService({
      provider: { sendEmail: provider },
      repository,
      logger,
      now: () => FIXED_NOW,
      dedupe: { store: createInMemoryEmailDedupeStore() },
      outbox,
    });

    const input = buildRegistrationInput();
    const result = await service.sendEmail(input);

    expect(provider).not.toHaveBeenCalled();
    expect(repository.records).toHaveLength(1);
    const record = repository.records[0];
    expect(record).toMatchObject({
      userId: input.userId,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'pending',
      sentAt: null,
      errorMessage: null,
    });
    expect(record.data).toMatchObject({
      template: 'registration_confirmation',
      entity_id: input.entityId,
      idempotency_key: input.idempotencyKey,
    });

    expect(result).toEqual({
      id: record.id,
      status: 'pending',
      providerMessageId: null,
      error: null,
    });
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]).toMatchObject({
      id: record.id,
      notificationId: record.id,
      userId: input.userId,
      type: 'auth.registration_confirmation',
      template: 'registration_confirmation',
      requestId: 'req-dedupe-1',
      message: {
        to: 'budi@example.com',
        toName: 'Budi',
        type: 'auth.registration_confirmation',
        template: 'registration_confirmation',
      },
    });
    expect(enqueued[0].message.subject).toContain('Pendaftaran');
    expect(enqueued[0].message.html).toContain('https://app.bridge.id/login');
    expect(enqueued[0].message.text).toContain('https://app.bridge.id/login');

    const log = logs.find((entry) => entry.data.event === 'email_enqueued');
    expect(log?.level).toBe('info');
    expect(log?.data).toMatchObject({
      event: 'email_enqueued',
      request_id: 'req-dedupe-1',
      notification_id: record.id,
      user_id: input.userId,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'pending',
      template: 'registration_confirmation',
      job_id: 'email-job-1',
    });
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');

    // Panggilan ganda dalam jendela dedupe tidak menambah baris ataupun job.
    const duplicate = await service.sendEmail({ ...input, requestId: 'req-dedupe-dup' });
    expect(duplicate).toMatchObject({
      id: record.id,
      status: 'pending',
      deduplicated: true,
    });
    expect(enqueued).toHaveLength(1);
    expect(repository.records).toHaveLength(1);
  });

  it('kegagalan enqueue menandai notifikasi failed, melepas dedupe, dan tidak melempar ke pemanggil', async () => {
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    let shouldFail = true;
    const outbox: EmailDeliveryOutbox = {
      async enqueue() {
        if (shouldFail) {
          throw new Error('Redis enqueue gagal untuk budi@example.com');
        }
        return { jobId: 'job-ok' };
      },
    };
    const service = createNotificationService({
      provider: {
        async sendEmail() {
          return { providerMessageId: null };
        },
      },
      repository,
      logger,
      dedupe: { store: createInMemoryEmailDedupeStore(), windowSeconds: 60 },
      outbox,
    });

    const input = buildRegistrationInput();
    const failed = await service.sendEmail(input);
    expect(failed).toMatchObject({
      status: 'failed',
      providerMessageId: null,
    });
    expect(failed.error).toContain('Redis enqueue gagal');
    expect(failed.error).not.toContain('budi@example.com');
    expect(failed.deduplicated).toBeUndefined();
    expect(repository.records[0]).toMatchObject({
      status: 'failed',
      errorMessage: failed.error,
    });

    const failLog = logs.find((entry) => entry.data.event === 'email_failed');
    expect(failLog?.level).toBe('error');
    expect(failLog?.data).toMatchObject({
      event: 'email_failed',
      stage: 'enqueue',
      request_id: 'req-dedupe-1',
      channel: 'email',
      status: 'failed',
    });
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');

    // Key dedupe dilepas sehingga percobaan berikutnya dapat enqueue lagi.
    shouldFail = false;
    const retried = await service.sendEmail({ ...input, requestId: 'req-enqueue-retry' });
    expect(retried).toMatchObject({
      status: 'pending',
      error: null,
    });
    expect(retried.deduplicated).toBeUndefined();
    expect(repository.records).toHaveLength(2);
    expect(repository.records[1].status).toBe('pending');
  });

  it('input tidak valid tetap ditolak sebelum outbox dipanggil', async () => {
    const enqueue = vi.fn(async () => ({ jobId: 'x' }));
    const service = createNotificationService({
      provider: {
        async sendEmail() {
          return { providerMessageId: null };
        },
      },
      outbox: { enqueue },
    });

    await expect(
      service.sendEmail(buildRegistrationInput({ to: 'bukan-email' })),
    ).rejects.toBeInstanceOf(NotificationValidationError);
    await expect(
      service.sendEmail(
        buildRegistrationInput({ template: 'password_reset', params: {} }),
      ),
    ).rejects.toBeInstanceOf(NotificationValidationError);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('EmailDeliveryProducer default policy: 4 percobaan (3x ulang), backoff 500ms, antrean bridge-email', () => {
    expect(EMAIL_DELIVERY_QUEUE_NAME).toBe('bridge-email');
    expect(EMAIL_DELIVERY_DEFAULT_ATTEMPTS).toBe(4);
    expect(EMAIL_DELIVERY_DEFAULT_BACKOFF_MS).toBe(500);
    expect(createEmailDeliveryProducer).toBeTypeOf('function');
  });

  it('LazyEmailDeliveryOutbox baru membuat producer saat dipakai dan menolak setelah ditutup', async () => {
    let created = 0;
    let closed = 0;
    const fakeProducer = {
      async enqueue() {
        return { jobId: 'job-1' };
      },
      async close() {
        closed += 1;
      },
    } as unknown as ReturnType<typeof createEmailDeliveryProducer>;

    const lazy = new LazyEmailDeliveryOutbox({
      createProducer: () => {
        created += 1;
        return fakeProducer;
      },
    });

    expect(created).toBe(0);
    await expect(lazy.enqueue(buildDeliveryPayload(null))).resolves.toEqual({ jobId: 'job-1' });
    expect(created).toBe(1);
    await lazy.enqueue(buildDeliveryPayload(null));
    expect(created).toBe(1);
    await lazy.close();
    await lazy.close();
    expect(closed).toBe(1);
    await expect(lazy.enqueue(buildDeliveryPayload(null))).rejects.toThrow('Email outbox sudah ditutup');
  });

  it('createEmailDeliveryProcessor: sukses menandai sent, gagal sementara di-retry, gagal permanen/habis percobaan menandai failed', async () => {
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    let providerError: unknown = null;
    let providerCall = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        providerCall += 1;
        if (providerError) throw providerError;
        return { providerMessageId: `<worker-${providerCall}@brevo>` };
      },
    };
    const deliver = createEmailDeliveryProcessor({
      provider,
      repository,
      logger,
      now: () => FIXED_NOW,
    });

    const makePending = async () => {
      const record = await repository.createPendingEmail({
        userId: randomUUID(),
        type: 'auth.registration_confirmation',
        title: 'Judul',
        body: 'Ringkasan',
        data: { template: 'registration_confirmation' },
      });
      return record;
    };

    // 1. Sukses pada percobaan pertama.
    const okRecord = await makePending();
    const okResult = await deliver(buildDeliveryPayload(okRecord.id), {
      jobId: 'job-ok',
      attempt: 1,
      maxAttempts: 4,
    });
    expect(okResult).toEqual({ status: 'sent', providerMessageId: '<worker-1@brevo>' });
    expect(okRecord).toMatchObject({ status: 'sent', sentAt: FIXED_NOW, errorMessage: null });
    const successLog = logs.find(
      (entry) => entry.data.event === 'email_sent' && entry.data.job_id === 'job-ok',
    );
    expect(successLog?.data).toMatchObject({
      event: 'email_sent',
      request_id: 'req-deliver-1',
      notification_id: okRecord.id,
      channel: 'email',
      status: 'sent',
      template: 'registration_confirmation',
      provider_message_id: '<worker-1@brevo>',
      attempt: 1,
      max_attempts: 4,
    });

    // 2. Gagal sementara pada percobaan 1/4 -> tetap pending, lempar error untuk retry.
    providerError = new EmailDeliveryError('Brevo API HTTP 500 untuk budi@example.com', {
      providerStatus: 500,
      retryable: true,
    });
    const retryRecord = await makePending();
    await expect(
      deliver(buildDeliveryPayload(retryRecord.id), {
        jobId: 'job-retry',
        attempt: 1,
        maxAttempts: 4,
      }),
    ).rejects.toBeInstanceOf(EmailDeliveryError);
    expect(retryRecord).toMatchObject({ status: 'pending', sentAt: null, errorMessage: null });
    const retryLog = logs.find(
      (entry) => entry.data.event === 'email_retry_scheduled' && entry.data.job_id === 'job-retry',
    );
    expect(retryLog?.level).toBe('warn');
    expect(retryLog?.data).toMatchObject({
      event: 'email_retry_scheduled',
      notification_id: retryRecord.id,
      channel: 'email',
      status: 'pending',
      will_retry: true,
      next_attempt: 2,
      attempt: 1,
      max_attempts: 4,
      error_code: 'EMAIL_PROVIDER_ERROR',
      retryable: true,
    });
    expect(String(retryLog?.data.error_message)).toContain('[REDACTED_EMAIL]');
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');

    // 3. Gagal sementara pada percobaan terakhir 4/4 -> ditandai failed.
    await expect(
      deliver(buildDeliveryPayload(retryRecord.id), {
        jobId: 'job-retry',
        attempt: 4,
        maxAttempts: 4,
      }),
    ).rejects.toBeInstanceOf(EmailDeliveryError);
    expect(retryRecord.status).toBe('failed');
    expect(retryRecord.errorMessage).toContain('[REDACTED_EMAIL]');
    const finalLog = logs.find(
      (entry) =>
        entry.data.event === 'email_failed' &&
        entry.data.job_id === 'job-retry' &&
        entry.data.attempt === 4,
    );
    expect(finalLog?.level).toBe('error');
    expect(finalLog?.data).toMatchObject({
      event: 'email_failed',
      status: 'failed',
      will_retry: false,
      attempt: 4,
      max_attempts: 4,
    });

    // 4. Galat permanen (4xx) pada percobaan 1/4 -> langsung failed, tidak retry.
    providerError = new EmailDeliveryError('Brevo API menolak email (HTTP 400)', {
      providerStatus: 400,
      retryable: false,
    });
    const permanentRecord = await makePending();
    await expect(
      deliver(buildDeliveryPayload(permanentRecord.id), {
        jobId: 'job-permanent',
        attempt: 1,
        maxAttempts: 4,
      }),
    ).rejects.toBeInstanceOf(EmailDeliveryError);
    expect(permanentRecord.status).toBe('failed');
    const permanentLog = logs.find(
      (entry) =>
        entry.data.event === 'email_failed' && entry.data.job_id === 'job-permanent',
    );
    expect(permanentLog?.data).toMatchObject({
      status: 'failed',
      will_retry: false,
      retryable: false,
      error_code: 'EMAIL_PROVIDER_ERROR',
    });

    // 5. Provider belum dikonfigurasi -> gagal permanen tanpa retry.
    const unconfigured = createEmailDeliveryProcessor({
      provider: createEmailProviderFromEnv({}),
      repository,
      logger,
    });
    const unconfiguredRecord = await makePending();
    await expect(
      unconfigured(buildDeliveryPayload(unconfiguredRecord.id), {
        attempt: 1,
        maxAttempts: 4,
      }),
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIGURED' });
    expect(unconfiguredRecord.status).toBe('failed');
    expect(unconfiguredRecord.errorMessage).toContain('Konfigurasi email belum diisi');

    // 6. Kegagalan repository saat markSent tidak menggagalkan hasil pengiriman.
    providerError = null;
    const successRecord = await makePending();
    const markFailingRepo = {
      createPendingEmail: vi.fn(async () => successRecord),
      markSent: vi.fn(async () => {
        throw new Error('DB update gagal');
      }),
      markFailed: vi.fn(async () => undefined),
    };
    const markFailDeliver = createEmailDeliveryProcessor({
      provider,
      repository: markFailingRepo,
      logger,
    });
    await expect(
      markFailDeliver(buildDeliveryPayload(successRecord.id), {
        attempt: 1,
        maxAttempts: 4,
      }),
    ).resolves.toMatchObject({ status: 'sent' });
    expect(logs.some((entry) => entry.data.event === 'notification_repository_error')).toBe(true);
  });

  it('isRetryableEmailError membedakan galat retryable dan permanen', () => {
    expect(
      isRetryableEmailError(new EmailDeliveryError('500', { providerStatus: 500, retryable: true })),
    ).toBe(true);
    expect(
      isRetryableEmailError(new EmailDeliveryError('400', { providerStatus: 400, retryable: false })),
    ).toBe(false);
    expect(isRetryableEmailError(new NotificationConfigError('konfigurasi salah'))).toBe(false);
    expect(isRetryableEmailError(new NotificationValidationError('input salah'))).toBe(false);
    expect(isRetryableEmailError({ code: 'EMAIL_NOT_CONFIGURED' })).toBe(false);
    expect(isRetryableEmailError(new Error('ECONNRESET'))).toBe(true);
  });
});
