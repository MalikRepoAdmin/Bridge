import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import {
  EmailDeliveryError,
  createEmailDeliveryProcessor,
  createNotificationService,
  type EmailDeliveryOutbox,
  type EmailProvider,
  type NotificationPort,
  type OutgoingEmail,
} from '@bridge/notifications';
import type { EmailDeliveryJobPayload } from '@bridge/shared';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository } from './helpers/in-memory-auth.js';
import {
  InMemoryNotificationRepository,
  createCapturingNotificationLogger,
  type CapturedNotificationLog,
} from './helpers/in-memory-notifications.js';

const TEST_ENV = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  FRONTEND_URL: 'https://app.bridge.id',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
  ACCESS_TOKEN_TTL_SECONDS: '900',
  REFRESH_TOKEN_TTL_SECONDS: '604800',
});

describe('T-NOT-02 email konfirmasi registrasi (FR-AUT-06, TRD-01 §5.1, TRD-14 §2)', () => {
  const currentTime = new Date('2026-12-29T12:00:00.000Z');
  let authRepo: InMemoryAuthRepository;
  let notificationRepo: InMemoryNotificationRepository;
  let logs: CapturedNotificationLog[];
  let emailCalls: OutgoingEmail[];
  let providerShouldFail: boolean;
  let provider: EmailProvider;

  beforeEach(() => {
    authRepo = new InMemoryAuthRepository();
    notificationRepo = new InMemoryNotificationRepository(() => currentTime);
    const captured = createCapturingNotificationLogger();
    logs = captured.logs;
    emailCalls = [];
    providerShouldFail = false;
    provider = {
      async sendEmail(message) {
        emailCalls.push(message);
        if (providerShouldFail) {
          throw new EmailDeliveryError('Brevo API menolak email (HTTP 500) untuk budi@example.com', {
            providerStatus: 500,
            retryable: true,
          });
        }
        return { providerMessageId: `<msg-${emailCalls.length}@brevo>` };
      },
    };
  });

  function buildApp(options: { outbox?: EmailDeliveryOutbox; port?: NotificationPort } = {}) {
    const { logs: capturedLogs, logger } = createCapturingNotificationLogger();
    logs = capturedLogs;
    const notificationService: NotificationPort =
      options.port ??
      createNotificationService({
        provider,
        repository: notificationRepo,
        logger,
        now: () => currentTime,
        ...(options.outbox ? { outbox: options.outbox } : {}),
      });
    const authService: AuthService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      notifications: notificationService,
      frontendUrl: 'https://app.bridge.id',
      now: () => currentTime,
    });
    return { app: createApp(TEST_ENV, { authService }), authService, notificationService, logger };
  }

  it('POST /api/v1/auth/register mengirim email registration_confirmation via Brevo dengan requestId & loginUrl', async () => {
    const { app } = buildApp();

    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('X-Request-ID', 'req-register-1')
      .send({
        email: 'Budi@Example.com',
        password: 'Rahasia123',
        role: 'seeker',
        consent: true,
      });

    expect(res.status).toBe(201);
    expect(res.headers['x-request-id']).toBe('req-register-1');
    expect(res.body.user).toMatchObject({ email: 'budi@example.com', role: 'seeker' });
    expect(res.body.user).not.toHaveProperty('passwordHash');
    const userId = res.body.user.id as string;

    expect(emailCalls).toHaveLength(1);
    expect(emailCalls[0]).toMatchObject({
      to: 'budi@example.com',
      template: 'registration_confirmation',
      type: 'auth.registration_confirmation',
    });
    expect(emailCalls[0].text).toContain('https://app.bridge.id/login');
    expect(emailCalls[0].html).toContain('https://app.bridge.id/login');
    expect(emailCalls[0].text).toContain('Pencari Kerja');
    expect(emailCalls[0].text).not.toContain('Rahasia123');

    expect(notificationRepo.records).toHaveLength(1);
    const record = notificationRepo.records[0];
    expect(record).toMatchObject({
      userId,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'sent',
      sentAt: currentTime,
      errorMessage: null,
    });
    expect(record.title).toContain('Pendaftaran');
    expect(record.body).toBe('Konfirmasi pendaftaran akun Bridge berhasil.');
    expect(record.data).toMatchObject({
      template: 'registration_confirmation',
      entity_id: userId,
      idempotency_key: `auth.registration_confirmation:${userId}:budi@example.com`,
    });

    const sentLog = logs.find((entry) => entry.data.event === 'email_sent');
    expect(sentLog?.level).toBe('info');
    expect(sentLog?.data).toMatchObject({
      event: 'email_sent',
      request_id: 'req-register-1',
      notification_id: record.id,
      user_id: userId,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'sent',
      template: 'registration_confirmation',
      provider_message_id: '<msg-1@brevo>',
    });
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');
    expect(JSON.stringify(logs)).not.toContain('Rahasia123');
  });

  it('registrasi employer memuat label peran yang benar dan email duplikat tidak mengirim ulang', async () => {
    const { app } = buildApp();

    const employer = await request(app).post('/api/v1/auth/register').send({
      email: 'hr@majujaya.id',
      password: 'Rahasia123',
      role: 'employer',
      consent: true,
    });
    expect(employer.status).toBe(201);
    expect(emailCalls).toHaveLength(1);
    expect(emailCalls[0].text).toContain('Perusahaan / HR');
    expect(emailCalls[0].text).toContain('https://app.bridge.id/login');

    const duplicate = await request(app).post('/api/v1/auth/register').send({
      email: 'HR@Majujaya.id',
      password: 'Rahasia123',
      role: 'employer',
      consent: true,
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
    expect(emailCalls).toHaveLength(1);
    expect(notificationRepo.records).toHaveLength(1);
  });

  it('kegagalan provider Brevo tidak menggagalkan registrasi dan tetap tercatat failed', async () => {
    const { app } = buildApp();
    providerShouldFail = true;

    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'budi@example.com',
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });

    expect(res.status).toBe(201);
    expect(authRepo.users).toHaveLength(1);
    expect(authRepo.users[0].email).toBe('budi@example.com');
    expect(emailCalls).toHaveLength(1);
    expect(notificationRepo.records[0]).toMatchObject({
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'failed',
      sentAt: null,
    });
    expect(notificationRepo.records[0].errorMessage).toContain('HTTP 500');
    expect(notificationRepo.records[0].errorMessage).not.toContain('budi@example.com');
    const failedLog = logs.find((entry) => entry.data.event === 'email_failed');
    expect(failedLog?.level).toBe('error');
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');
  });

  it('NotificationPort yang melempar error tetap tidak menggagalkan registrasi', async () => {
    const throwingPort: NotificationPort = {
      async notifyInApp() {
        throw new Error('in-app boom');
      },
      async sendEmail() {
        throw new Error('email boom');
      },
    };
    const { app } = buildApp({ port: throwingPort });

    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'budi@example.com',
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });
    expect(res.status).toBe(201);
    expect(authRepo.users).toHaveLength(1);
  });

  it('dengan outbox, registrasi hanya enqueue job pending lalu worker mengirim & menandai sent', async () => {
    const enqueued: EmailDeliveryJobPayload[] = [];
    const outbox: EmailDeliveryOutbox = {
      async enqueue(payload) {
        enqueued.push(payload);
        return { jobId: `job-${enqueued.length}` };
      },
    };
    const { app } = buildApp({ outbox });

    const res = await request(app)
      .post('/api/v1/auth/register')
      .set('X-Request-ID', 'req-register-outbox')
      .send({
        email: 'budi@example.com',
        password: 'Rahasia123',
        role: 'seeker',
        consent: true,
      });
    expect(res.status).toBe(201);
    const userId = res.body.user.id as string;

    expect(emailCalls).toHaveLength(0);
    expect(enqueued).toHaveLength(1);
    expect(notificationRepo.records).toHaveLength(1);
    const record = notificationRepo.records[0];
    expect(record).toMatchObject({
      userId,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'pending',
      sentAt: null,
    });
    expect(enqueued[0]).toMatchObject({
      id: record.id,
      notificationId: record.id,
      userId,
      type: 'auth.registration_confirmation',
      template: 'registration_confirmation',
      requestId: 'req-register-outbox',
      message: {
        to: 'budi@example.com',
        template: 'registration_confirmation',
      },
    });
    expect(enqueued[0].message.text).toContain('https://app.bridge.id/login');
    expect(
      logs.find((entry) => entry.data.event === 'email_enqueued')?.data,
    ).toMatchObject({
      request_id: 'req-register-outbox',
      notification_id: record.id,
      channel: 'email',
      status: 'pending',
      job_id: 'job-1',
    });

    const { logger } = createCapturingNotificationLogger();
    const deliver = createEmailDeliveryProcessor({
      provider,
      repository: notificationRepo,
      logger,
      now: () => currentTime,
    });
    await expect(
      deliver(enqueued[0], { jobId: 'job-1', attempt: 1, maxAttempts: 4 }),
    ).resolves.toMatchObject({ status: 'sent' });
    expect(emailCalls).toHaveLength(1);
    expect(notificationRepo.records[0]).toMatchObject({
      status: 'sent',
      sentAt: currentTime,
      errorMessage: null,
    });
  });

  it('tanpa konfigurasi notifikasi, registrasi tetap berjalan seperti biasa', async () => {
    const authService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      now: () => currentTime,
    });
    const app = createApp(TEST_ENV, { authService });

    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'budi@example.com',
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });
    expect(res.status).toBe(201);
    expect(authRepo.users).toHaveLength(1);
    expect(emailCalls).toHaveLength(0);
  });
});
