import { randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import {
  createAuthService,
  hashPassword,
  type AuthService,
} from '@bridge/auth';
import {
  NotificationError,
  NotificationValidationError,
  createInAppNotificationService,
  createNotificationService,
  createNotificationTriggers,
  type EmailProvider,
  type InAppNotificationService,
  type NotificationPort,
  type NotificationTriggers,
  type OutgoingEmail,
} from '@bridge/notifications';
import {
  IN_APP_NOTIFICATION_TYPES,
  buildApplicationStatusChangedInAppNotification,
  buildApplicationSubmittedInAppNotification,
  buildCompanyVerificationDecidedInAppNotification,
} from '@bridge/shared';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../src/modules/auth/cookies.js';
import {
  InMemoryAuthRepository,
  TEST_PASSWORD,
} from './helpers/in-memory-auth.js';
import {
  InMemoryNotificationRepository,
  createCapturingNotificationLogger,
  type CapturedNotificationLog,
} from './helpers/in-memory-notifications.js';

const TEST_ENV = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
  ACCESS_TOKEN_TTL_SECONDS: '900',
  REFRESH_TOKEN_TTL_SECONDS: '604800',
});

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function findCookie(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) throw new Error(`Cookie ${name} tidak ditemukan`);
  return cookieValue(found);
}

function setCookiesFrom(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

describe('T-NOT-03 NotificationPort.notifyInApp', () => {
  function buildFixture() {
    const repository = new InMemoryNotificationRepository(
      () => new Date('2026-12-29T10:00:00.000Z'),
    );
    const { logs, logger } = createCapturingNotificationLogger();
    const fixedNow = new Date('2026-12-29T10:00:00.000Z');
    const service = createNotificationService({
      provider: {
        async sendEmail() {
          return { providerMessageId: '<email@brevo>' };
        },
      },
      repository,
      logger,
      now: () => fixedNow,
    });
    return { repository, logs, logger, service, fixedNow };
  }

  it('menyimpan notifikasi in-app ke repository (channel in_app, status sent, read_at null) dan mencatat log terstruktur', async () => {
    const fixture = buildFixture();
    const userId = randomUUID();
    const entityId = randomUUID();

    const result = await fixture.service.notifyInApp({
      userId,
      type: IN_APP_NOTIFICATION_TYPES.APPLICATION_STATUS_CHANGED,
      title: 'Pembaruan Status Lamaran: Wawancara — Backend Engineer',
      body: 'Status lamaran Anda berubah menjadi Wawancara.',
      data: { entity_id: entityId, status_to: 'interview' },
      requestId: 'req-inapp-1',
    });

    expect(result.id).toBeTruthy();
    expect(fixture.repository.records).toHaveLength(1);
    const record = fixture.repository.records[0];
    expect(record).toMatchObject({
      id: result.id,
      userId,
      type: 'application.status_changed',
      channel: 'in_app',
      title: 'Pembaruan Status Lamaran: Wawancara — Backend Engineer',
      body: 'Status lamaran Anda berubah menjadi Wawancara.',
      data: { entity_id: entityId, status_to: 'interview' },
      status: 'sent',
      readAt: null,
      sentAt: fixture.fixedNow,
      errorMessage: null,
    });

    const log = fixture.logs.find((entry) => entry.data.event === 'in_app_sent');
    expect(log?.level).toBe('info');
    expect(log?.data).toMatchObject({
      event: 'in_app_sent',
      request_id: 'req-inapp-1',
      notification_id: result.id,
      user_id: userId,
      type: 'application.status_changed',
      channel: 'in_app',
      status: 'sent',
    });
    expect(typeof log?.data.duration_ms).toBe('number');
  });

  it('menyaring metadata data notifikasi in-app dari sandi, token, email, dan PII sensitif (NFR-SEC-11)', async () => {
    const fixture = buildFixture();
    const userId = randomUUID();

    const result = await fixture.service.notifyInApp({
      userId,
      type: 'company.verification_decided',
      title: 'Verifikasi Perusahaan\nDisetujui',
      body: 'Pengajuan verifikasi perusahaan disetujui.',
      data: {
        entity_id: randomUUID(),
        status: 'verified',
        email: 'budi@example.com',
        password: 'Rahasia123',
        reset_token: 'token-rahasia-sekali',
        phone: '081234567890',
        note: 'Hubungi budi@example.com untuk info',
        url: 'https://app.bridge.id/reset?token=rahasia-sekali',
        nested: [{ api_key: 'xkeysib-rahasia', aman: 'ya' }],
      },
    });

    const stored = fixture.repository.records.find((item) => item.id === result.id);
    expect(stored?.title).toBe('Verifikasi Perusahaan Disetujui');
    expect(stored?.data).toMatchObject({
      status: 'verified',
      email: '[REDACTED]',
      password: '[REDACTED]',
      reset_token: '[REDACTED]',
      phone: '[REDACTED]',
      note: 'Hubungi [REDACTED] untuk info',
      url: 'https://app.bridge.id/reset?token=[REDACTED]',
      nested: [{ api_key: '[REDACTED]', aman: 'ya' }],
    });
    expect(JSON.stringify(stored?.data)).not.toContain('budi@example.com');
    expect(JSON.stringify(stored?.data)).not.toContain('Rahasia123');
    expect(JSON.stringify(stored?.data)).not.toContain('rahasia-sekali');
    expect(JSON.stringify(fixture.logs)).not.toContain('budi@example.com');
  });

  it('menolak input tidak valid (userId bukan UUID, type/title/body kosong, data tidak valid) tanpa menyimpan', async () => {
    const fixture = buildFixture();
    const userId = randomUUID();

    const invalidInputs = [
      { userId: 'bukan-uuid', type: 'application.submitted', title: 'Judul', body: 'Isi' },
      { userId, type: '', title: 'Judul', body: 'Isi' },
      { userId, type: 'type dengan spasi', title: 'Judul', body: 'Isi' },
      { userId, type: 'a'.repeat(101), title: 'Judul', body: 'Isi' },
      { userId, type: 'application.submitted', title: '   ', body: 'Isi' },
      { userId, type: 'application.submitted', title: 'a'.repeat(201), body: 'Isi' },
      { userId, type: 'application.submitted', title: 'Judul', body: '   ' },
      {
        userId,
        type: 'application.submitted',
        title: 'Judul',
        body: 'Isi',
        data: ['bukan', 'objek'],
      },
    ];

    for (const input of invalidInputs) {
      await expect(fixture.service.notifyInApp(input)).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof NotificationValidationError &&
          error.code === 'INVALID_IN_APP_INPUT',
      );
    }

    const circular: Record<string, unknown> = { entity_id: randomUUID() };
    circular.self = circular;
    await expect(
      fixture.service.notifyInApp({
        userId,
        type: 'application.submitted',
        title: 'Judul',
        body: 'Isi',
        data: circular,
      }),
    ).rejects.toMatchObject({ name: 'NotificationValidationError', code: 'INVALID_IN_APP_INPUT' });

    expect(fixture.repository.records).toHaveLength(0);
  });

  it('melaporkan kegagalan repository ke pemanggil dengan error tersanitasi dan log in_app_failed', async () => {
    const { logs, logger } = createCapturingNotificationLogger();
    const failingRepo = {
      createPendingEmail: vi.fn(async () => {
        throw new Error('tidak dipakai');
      }),
      markSent: vi.fn(async () => undefined),
      markFailed: vi.fn(async () => undefined),
      createInApp: vi.fn(async () => {
        throw new Error('DB down untuk budi@example.com xkeysib-rahasia');
      }),
    };
    const service = createNotificationService({
      provider: {
        async sendEmail() {
          return { providerMessageId: null };
        },
      },
      repository: failingRepo,
      logger,
    });

    await expect(
      service.notifyInApp({
        userId: randomUUID(),
        type: 'application.submitted',
        title: 'Judul',
        body: 'Isi',
        requestId: 'req-fail-inapp',
      }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof NotificationError &&
        error.code === 'NOTIFICATION_REPOSITORY_ERROR' &&
        !error.message.includes('budi@example.com') &&
        !error.message.includes('xkeysib-rahasia'),
    );

    const failLog = logs.find((entry) => entry.data.event === 'in_app_failed');
    expect(failLog?.level).toBe('error');
    expect(failLog?.data).toMatchObject({
      event: 'in_app_failed',
      request_id: 'req-fail-inapp',
      channel: 'in_app',
      status: 'failed',
      error_code: 'NOTIFICATION_REPOSITORY_ERROR',
    });
    expect(JSON.stringify(logs)).not.toContain('budi@example.com');
    expect(JSON.stringify(logs)).not.toContain('xkeysib-rahasia');
  });

  it('melempar NOTIFICATION_REPOSITORY_ERROR bila service dibuat tanpa repository saat notifyInApp dipanggil', async () => {
    const { logs, logger } = createCapturingNotificationLogger();
    const service = createNotificationService({
      provider: {
        async sendEmail() {
          return { providerMessageId: null };
        },
      },
      logger,
    });

    await expect(
      service.notifyInApp({
        userId: randomUUID(),
        type: 'application.submitted',
        title: 'Judul',
        body: 'Isi',
      }),
    ).rejects.toMatchObject({ code: 'NOTIFICATION_REPOSITORY_ERROR' });
    expect(logs.some((entry) => entry.data.event === 'in_app_failed')).toBe(true);
  });
});

describe('T-NOT-03 integrasi pemicu aplikasi, status lamaran, dan verifikasi', () => {
  async function createTriggerFixture() {
    const repository = new InMemoryNotificationRepository(
      () => new Date('2026-12-29T11:00:00.000Z'),
    );
    const { logs, logger } = createCapturingNotificationLogger();
    const emailCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push(message);
        return { providerMessageId: `<msg-${emailCalls.length}@brevo>` };
      },
    };
    const fixedNow = new Date('2026-12-29T11:00:00.000Z');
    const notifications = createNotificationService({
      provider,
      repository,
      logger,
      now: () => fixedNow,
    });
    const triggers = createNotificationTriggers(notifications, { logger });
    return { repository, logs, logger, emailCalls, notifications, triggers, fixedNow };
  }

  it('applicationSubmitted: menyimpan notifikasi in-app FR-LAM-05 dan mengirim email bila penerima tersedia', async () => {
    const fixture = await createTriggerFixture();
    const userId = randomUUID();
    const applicationId = randomUUID();
    const jobId = randomUUID();
    const companyId = randomUUID();

    const result = await fixture.triggers.applicationSubmitted({
      userId,
      applicationId,
      jobId,
      companyId,
      seekerName: 'Budi',
      jobTitle: 'Backend Engineer',
      companyName: 'PT Maju Jaya',
      status: 'submitted',
      applicationUrl: 'https://app.bridge.id/applications/123',
      recipientEmail: 'budi@example.com',
      requestId: 'req-submit-1',
    });

    expect(result.errors).toEqual([]);
    expect(result.inApp?.id).toBeTruthy();
    expect(result.email).toMatchObject({
      status: 'sent',
      providerMessageId: '<msg-1@brevo>',
    });

    const inApp = fixture.repository.records.find((row) => row.id === result.inApp?.id);
    expect(inApp).toMatchObject({
      userId,
      type: 'application.submitted',
      channel: 'in_app',
      status: 'sent',
      readAt: null,
      sentAt: fixture.fixedNow,
    });
    expect(inApp?.title).toContain('Konfirmasi Lamaran Terkirim');
    expect(inApp?.title).toContain('Backend Engineer');
    expect(inApp?.body).toContain('Budi');
    expect(inApp?.body).toContain('PT Maju Jaya');
    expect(inApp?.data).toEqual({
      entity_id: applicationId,
      job_id: jobId,
      company_id: companyId,
      status: 'submitted',
    });

    expect(fixture.emailCalls).toHaveLength(1);
    expect(fixture.emailCalls[0]).toMatchObject({
      to: 'budi@example.com',
      toName: 'Budi',
      template: 'application_submitted',
    });
    expect(fixture.emailCalls[0].text).toContain('PT Maju Jaya');
    expect(fixture.emailCalls[0].text).toContain('Backend Engineer');

    const emailRow = fixture.repository.records.find((row) => row.channel === 'email');
    expect(emailRow).toMatchObject({
      userId,
      type: 'application.submitted',
      status: 'sent',
      data: {
        template: 'application_submitted',
        entity_id: applicationId,
        idempotency_key: `application.submitted:${applicationId}:budi@example.com`,
      },
    });
  });

  it('applicationSubmitted (ditolak): memuat alasan penolakan pada judul/isi in-app dan email', async () => {
    const fixture = await createTriggerFixture();
    const userId = randomUUID();

    const result = await fixture.triggers.applicationSubmitted({
      userId,
      applicationId: randomUUID(),
      jobTitle: 'Data Analyst',
      status: 'rejected',
      reason: 'Berkas lamaran tidak lengkap',
      recipientEmail: 'budi@example.com',
    });

    expect(result.errors).toEqual([]);
    const inApp = fixture.repository.records.find((row) => row.channel === 'in_app');
    expect(inApp?.title).toBe('Lamaran Tidak Dapat Diproses — Data Analyst');
    expect(inApp?.body).toContain('Berkas lamaran tidak lengkap');
    expect(inApp?.data).toMatchObject({ status: 'rejected' });
  });

  it('applicationStatusChanged: menyimpan notifikasi in-app FR-LAM-14 dengan status asal/tujuan dan catatan', async () => {
    const fixture = await createTriggerFixture();
    const userId = randomUUID();
    const applicationId = randomUUID();

    const result = await fixture.triggers.applicationStatusChanged({
      userId,
      applicationId,
      jobId: randomUUID(),
      seekerName: 'Siti',
      jobTitle: 'Backend Engineer',
      companyName: 'PT Maju Jaya',
      previousStatus: 'screening',
      newStatus: 'interview',
      note: 'Wawancara Senin pukul 10.00',
      recipientEmail: 'siti@example.com',
      requestId: 'req-status-1',
    });

    expect(result.errors).toEqual([]);
    expect(result.inApp?.id).toBeTruthy();

    const inApp = fixture.repository.records.find((row) => row.id === result.inApp?.id);
    expect(inApp).toMatchObject({
      userId,
      type: 'application.status_changed',
      channel: 'in_app',
      status: 'sent',
    });
    expect(inApp?.title).toBe('Pembaruan Status Lamaran: Wawancara — Backend Engineer');
    expect(inApp?.body).toContain('Seleksi Berkas');
    expect(inApp?.body).toContain('Wawancara');
    expect(inApp?.body).toContain('Wawancara Senin pukul 10.00');
    expect(inApp?.data).toMatchObject({
      entity_id: applicationId,
      status_from: 'screening',
      status_to: 'interview',
      status: 'interview',
    });

    expect(fixture.emailCalls).toHaveLength(1);
    expect(fixture.emailCalls[0]).toMatchObject({
      to: 'siti@example.com',
      template: 'application_status_changed',
    });
    expect(fixture.emailCalls[0].text).toContain('Wawancara Senin pukul 10.00');
  });

  it('companyVerificationDecided: menyimpan notifikasi in-app FR-PRF-11 untuk hasil verified & rejected', async () => {
    const fixture = await createTriggerFixture();
    const userId = randomUUID();
    const companyId = randomUUID();

    const verified = await fixture.triggers.companyVerificationDecided({
      userId,
      companyId,
      companyName: 'PT Maju Jaya',
      status: 'verified',
      dashboardUrl: 'https://app.bridge.id/employer',
      recipientEmail: 'hr@majujaya.id',
      recipientName: 'HR Maju',
    });
    expect(verified.errors).toEqual([]);
    const verifiedInApp = fixture.repository.records.find((row) => row.id === verified.inApp?.id);
    expect(verifiedInApp?.title).toBe('Verifikasi Perusahaan PT Maju Jaya Disetujui');
    expect(verifiedInApp?.body).toContain('mempublikasikan');
    expect(verifiedInApp?.data).toEqual({ entity_id: companyId, status: 'verified' });
    expect(fixture.emailCalls[0]).toMatchObject({
      to: 'hr@majujaya.id',
      toName: 'HR Maju',
      template: 'company_verification',
    });

    const rejected = await fixture.triggers.companyVerificationDecided({
      userId,
      companyId,
      companyName: 'PT Contoh',
      status: 'rejected',
      reason: 'Dokumen badan usaha belum lengkap',
    });
    expect(rejected.errors).toEqual([]);
    expect(rejected.email).toBeNull();
    const rejectedInApp = fixture.repository.records.find((row) => row.id === rejected.inApp?.id);
    expect(rejectedInApp?.title).toBe('Verifikasi Perusahaan PT Contoh Ditolak');
    expect(rejectedInApp?.body).toContain('Dokumen badan usaha belum lengkap');
    expect(rejectedInApp?.data).toEqual({ entity_id: companyId, status: 'rejected' });
  });

  it('kegagalan notifyInApp / sendEmail tidak melempar ke pemanggil dan tercatat di log', async () => {
    const { logs, logger } = createCapturingNotificationLogger();
    const failingPort: NotificationPort = {
      async notifyInApp() {
        throw new NotificationError('in_app', 'DB notif mati', {
          code: 'NOTIFICATION_REPOSITORY_ERROR',
        });
      },
      async sendEmail() {
        throw new Error('email gagal untuk siti@example.com');
      },
    };
    const triggers = createNotificationTriggers(failingPort, { logger });

    const result = await triggers.applicationStatusChanged({
      userId: randomUUID(),
      applicationId: randomUUID(),
      jobTitle: 'Backend Engineer',
      newStatus: 'interview',
      recipientEmail: 'siti@example.com',
      requestId: 'req-trigger-fail',
    });

    expect(result.inApp).toBeNull();
    expect(result.email).toBeNull();
    expect(result.errors).toHaveLength(2);
    const failedLogs = logs.filter((log) => log.data.event === 'notification_trigger_failed');
    expect(failedLogs).toHaveLength(2);
    expect(failedLogs.map((log) => log.data.channel)).toEqual(['in_app', 'email']);
    expect(failedLogs[0].data).toMatchObject({
      trigger: 'application.status_changed',
      request_id: 'req-trigger-fail',
      status: 'failed',
    });
    expect(JSON.stringify(logs)).not.toContain('siti@example.com');
  });

  it('builder menolak status verifikasi yang tidak dikenal', () => {
    expect(() =>
      buildCompanyVerificationDecidedInAppNotification({
        userId: randomUUID(),
        companyId: randomUUID(),
        companyName: 'PT X',
        status: 'pending' as never,
      }),
    ).toThrow(RangeError);

    const submitted = buildApplicationSubmittedInAppNotification({
      userId: randomUUID(),
      applicationId: randomUUID(),
      jobTitle: 'QA',
    });
    expect(submitted.type).toBe('application.submitted');

    const statusChanged = buildApplicationStatusChangedInAppNotification({
      userId: randomUUID(),
      applicationId: randomUUID(),
      jobTitle: 'QA',
      newStatus: 'accepted',
    });
    expect(statusChanged.body).toContain('Diterima');
  });
});

describe('T-NOT-05 layanan & API /me/notifications', () => {
  let passwordHash: string;
  let repo: InMemoryAuthRepository;
  let notificationRepo: InMemoryNotificationRepository;
  let logs: CapturedNotificationLog[];
  let emailCalls: OutgoingEmail[];
  let currentTime: Date;
  let authService: AuthService;
  let inAppService: InAppNotificationService;
  let notificationService: NotificationPort;
  let triggers: NotificationTriggers;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    passwordHash = await hashPassword(TEST_PASSWORD);
  });

  beforeEach(() => {
    currentTime = new Date('2026-12-29T12:00:00.000Z');
    repo = new InMemoryAuthRepository();
    notificationRepo = new InMemoryNotificationRepository(() => currentTime);
    const captured = createCapturingNotificationLogger();
    logs = captured.logs;
    emailCalls = [];

    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push(message);
        return { providerMessageId: `<msg-${emailCalls.length}@brevo>` };
      },
    };
    notificationService = createNotificationService({
      provider,
      repository: notificationRepo,
      logger: captured.logger,
      now: () => currentTime,
    });
    triggers = createNotificationTriggers(notificationService, { logger: captured.logger });
    inAppService = createInAppNotificationService(notificationRepo, { now: () => currentTime });
    authService = createAuthService(repo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      now: () => currentTime,
    });
    app = createApp(TEST_ENV, {
      authService,
      notificationService,
      inAppNotificationService: inAppService,
    });
  });

  async function seedUser(email: string, role: 'seeker' | 'employer' = 'seeker') {
    return repo.createUser({
      email,
      passwordHash,
      role,
      consentAt: new Date('2026-12-29T09:00:00.000Z'),
    });
  }

  async function loginUser(email: string) {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: TEST_PASSWORD });
    expect(res.status).toBe(200);
    const cookies = setCookiesFrom(res);
    const access = findCookie(cookies, ACCESS_COOKIE);
    const csrf = findCookie(cookies, CSRF_COOKIE);
    return {
      access,
      csrf,
      cookieHeader: `${ACCESS_COOKIE}=${access}; ${CSRF_COOKIE}=${csrf}`,
    };
  }

  async function seedInApp(
    userId: string,
    overrides: Partial<{
      type: string;
      title: string;
      body: string;
      data: Record<string, unknown>;
      createdAt: Date;
    }> = {},
  ) {
    const createdAt = overrides.createdAt ?? currentTime;
    currentTime = createdAt;
    const result = await notificationService.notifyInApp({
      userId,
      type: overrides.type ?? 'application.status_changed',
      title: overrides.title ?? 'Notifikasi Uji',
      body: overrides.body ?? 'Isi notifikasi uji',
      ...(overrides.data ? { data: overrides.data } : {}),
    });
    return result;
  }

  it('listForUser: hanya in_app milik pengguna, urut terbaru, mendukung unread_only dan paginasi', async () => {
    const userA = await seedUser('a@example.com');
    const userB = await seedUser('b@example.com', 'employer');
    const t1 = new Date('2026-12-29T12:00:01.000Z');
    const t2 = new Date('2026-12-29T12:00:02.000Z');
    const t3 = new Date('2026-12-29T12:00:03.000Z');

    const first = await seedInApp(userA.id, { title: 'Pertama', createdAt: t1 });
    const second = await seedInApp(userA.id, { title: 'Kedua', createdAt: t2 });
    await seedInApp(userA.id, { title: 'Ketiga', createdAt: t3 });
    await seedInApp(userB.id, { title: 'Punya B', createdAt: t3 });
    await notificationService.sendEmail({
      to: 'a@example.com',
      template: 'registration_confirmation',
      params: { name: 'A', role: 'seeker' },
      userId: userA.id,
      type: 'auth.registration_confirmation',
    });

    currentTime = new Date('2026-12-29T13:00:00.000Z');
    await inAppService.markRead(userA.id, first.id);

    const list = await inAppService.listForUser(userA.id);
    expect(list.unread_count).toBe(2);
    expect(list.meta).toEqual({ page: 1, limit: 20, total: 3 });
    expect(list.data.map((item) => item.title)).toEqual(['Ketiga', 'Kedua', 'Pertama']);
    expect(list.data.every((item) => item.channel === 'in_app')).toBe(true);
    expect(list.data.every((item) => item.user_id === userA.id)).toBe(true);
    expect(list.data[2].read_at).toBe('2026-12-29T13:00:00.000Z');
    expect(list.data[0].read_at).toBeNull();
    expect(list.data[0]).toHaveProperty('created_at');

    const unread = await inAppService.listForUser(userA.id, { unreadOnly: true });
    expect(unread.unread_count).toBe(2);
    expect(unread.meta.total).toBe(2);
    expect(unread.data.map((item) => item.id)).toEqual([
      list.data[0].id,
      second.id,
    ]);

    const page2 = await inAppService.listForUser(userA.id, { page: 2, limit: 2 });
    expect(page2.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(page2.data.map((item) => item.title)).toEqual(['Pertama']);
    expect(page2.unread_count).toBe(2);
  });

  it('markRead: mengisi read_at idempoten, menolak bukan pemilik (403) dan id email/tidak ada (404)', async () => {
    const userA = await seedUser('a@example.com');
    const userB = await seedUser('b@example.com', 'employer');
    const owned = await seedInApp(userA.id, { title: 'Milik A' });
    const other = await seedInApp(userB.id, { title: 'Milik B' });

    const emailResult = await notificationService.sendEmail({
      to: 'a@example.com',
      template: 'registration_confirmation',
      params: {},
      userId: userA.id,
      type: 'auth.registration_confirmation',
    });

    const readAt = new Date('2026-12-29T12:30:00.000Z');
    currentTime = readAt;
    const marked = await inAppService.markRead(userA.id, owned.id);
    expect(marked.read_at).toBe(readAt.toISOString());

    currentTime = new Date('2026-12-29T12:45:00.000Z');
    const repeat = await inAppService.markRead(userA.id, owned.id);
    expect(repeat.read_at).toBe(readAt.toISOString());

    await expect(inAppService.markRead(userA.id, other.id)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(inAppService.markRead(userA.id, randomUUID())).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    await expect(inAppService.markRead(userA.id, emailResult.id)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('markAllRead: hanya menandai notifikasi unread in_app milik pengguna sendiri', async () => {
    const userA = await seedUser('a@example.com');
    const userB = await seedUser('b@example.com', 'employer');
    const a1 = await seedInApp(userA.id, { title: 'A1' });
    const a2 = await seedInApp(userA.id, { title: 'A2' });
    const b1 = await seedInApp(userB.id, { title: 'B1' });

    const readAt = new Date('2026-12-29T13:15:00.000Z');
    currentTime = readAt;
    const result = await inAppService.markAllRead(userA.id);
    expect(result).toEqual({ updated: 2 });

    const records = notificationRepo.records;
    expect(records.find((r) => r.id === a1.id)?.readAt?.toISOString()).toBe(readAt.toISOString());
    expect(records.find((r) => r.id === a2.id)?.readAt?.toISOString()).toBe(readAt.toISOString());
    expect(records.find((r) => r.id === b1.id)?.readAt).toBeNull();

    const repeat = await inAppService.markAllRead(userA.id);
    expect(repeat).toEqual({ updated: 0 });
  });

  it('API GET /api/v1/me/notifications: wajib autentikasi, mendukung query unread_only/page/limit, dan validasi 422', async () => {
    const userA = await seedUser('a@example.com');
    await seedUser('b@example.com', 'employer');
    const authA = await loginUser('a@example.com');

    const t2 = new Date('2026-12-29T12:02:00.000Z');
    await triggers.applicationSubmitted({
      userId: userA.id,
      applicationId: randomUUID(),
      jobTitle: 'Backend Engineer',
      companyName: 'PT Maju',
      status: 'submitted',
      requestId: 'req-api-1',
    });
    await seedInApp(userA.id, { title: 'Kedua', createdAt: t2 });
    await notificationService.sendEmail({
      to: 'a@example.com',
      template: 'registration_confirmation',
      params: {},
      userId: userA.id,
      type: 'auth.registration_confirmation',
    });

    const unauth = await request(app).get('/api/v1/me/notifications');
    expect(unauth.status).toBe(401);
    expect(unauth.body.error.code).toBe('UNAUTHORIZED');

    const listRes = await request(app)
      .get('/api/v1/me/notifications')
      .set('Cookie', authA.cookieHeader);
    expect(listRes.status).toBe(200);
    expect(listRes.body.unread_count).toBe(2);
    expect(listRes.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(listRes.body.data).toHaveLength(2);
    expect(listRes.body.data[0].title).toBe('Kedua');
    expect(listRes.body.data[1]).toMatchObject({
      user_id: userA.id,
      type: 'application.submitted',
      channel: 'in_app',
      status: 'sent',
      read_at: null,
    });
    expect(Object.keys(listRes.body.data[1]).sort()).toEqual(
      [
        'body',
        'channel',
        'created_at',
        'data',
        'error_message',
        'id',
        'read_at',
        'sent_at',
        'status',
        'title',
        'type',
        'user_id',
      ].sort(),
    );

    const filtered = await request(app)
      .get('/api/v1/me/notifications?unread_only=true&page=1&limit=1')
      .set('Cookie', authA.cookieHeader);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.meta).toEqual({ page: 1, limit: 1, total: 2 });
    expect(filtered.body.unread_count).toBe(2);

    const invalidQuery = await request(app)
      .get('/api/v1/me/notifications?unread_only=mungkin')
      .set('Cookie', authA.cookieHeader);
    expect(invalidQuery.status).toBe(422);
    expect(invalidQuery.body.error.code).toBe('VALIDATION_ERROR');

    const invalidLimit = await request(app)
      .get('/api/v1/me/notifications?limit=101')
      .set('Cookie', authA.cookieHeader);
    expect(invalidLimit.status).toBe(422);
  });

  it('API PATCH /api/v1/me/notifications/:id/read dan POST /read-all: CSRF, kepemilikan, read_at terisi', async () => {
    const userA = await seedUser('a@example.com');
    const userB = await seedUser('b@example.com', 'employer');
    const authA = await loginUser('a@example.com');
    const authB = await loginUser('b@example.com');

    const n1 = await seedInApp(userA.id, { title: 'A1' });
    const n2 = await seedInApp(userA.id, { title: 'A2' });
    const other = await seedInApp(userB.id, { title: 'B1' });

    const noCsrf = await request(app)
      .patch(`/api/v1/me/notifications/${n1.id}/read`)
      .set('Cookie', authA.cookieHeader);
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('FORBIDDEN');

    currentTime = new Date('2026-12-29T13:00:00.000Z');
    const marked = await request(app)
      .patch(`/api/v1/me/notifications/${n1.id}/read`)
      .set('Cookie', authA.cookieHeader)
      .set('X-CSRF-Token', authA.csrf);
    expect(marked.status).toBe(200);
    expect(marked.body).toMatchObject({
      id: n1.id,
      user_id: userA.id,
      channel: 'in_app',
      read_at: '2026-12-29T13:00:00.000Z',
    });

    const forbidden = await request(app)
      .patch(`/api/v1/me/notifications/${other.id}/read`)
      .set('Cookie', authA.cookieHeader)
      .set('X-CSRF-Token', authA.csrf);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');

    // Pemilik notifikasi tetap bisa menandai notifikasinya sendiri.
    const ownerMark = await request(app)
      .patch(`/api/v1/me/notifications/${other.id}/read`)
      .set('Cookie', authB.cookieHeader)
      .set('X-CSRF-Token', authB.csrf);
    expect(ownerMark.status).toBe(200);

    const notFound = await request(app)
      .patch(`/api/v1/me/notifications/${randomUUID()}/read`)
      .set('Cookie', authA.cookieHeader)
      .set('X-CSRF-Token', authA.csrf);
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('NOT_FOUND');

    const malformed = await request(app)
      .patch('/api/v1/me/notifications/bukan-uuid/read')
      .set('Cookie', authA.cookieHeader)
      .set('X-CSRF-Token', authA.csrf);
    expect(malformed.status).toBe(422);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    const readAllNoCsrf = await request(app)
      .post('/api/v1/me/notifications/read-all')
      .set('Cookie', authA.cookieHeader);
    expect(readAllNoCsrf.status).toBe(403);

    const readAll = await request(app)
      .post('/api/v1/me/notifications/read-all')
      .set('Cookie', authA.cookieHeader)
      .set('X-CSRF-Token', authA.csrf);
    expect(readAll.status).toBe(200);
    expect(readAll.body).toEqual({ updated: 1 });

    const after = await request(app)
      .get('/api/v1/me/notifications')
      .set('Cookie', authA.cookieHeader);
    expect(after.status).toBe(200);
    expect(after.body.unread_count).toBe(0);
    expect(after.body.data.find((item: { id: string }) => item.id === n2.id)?.read_at).toBe(
      '2026-12-29T13:00:00.000Z',
    );
  });
});
