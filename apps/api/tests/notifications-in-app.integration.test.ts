import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  createInAppNotificationService,
  createNotificationService,
  createNotificationTriggers,
  createPrismaNotificationRepository,
  type EmailProvider,
} from '@bridge/notifications';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../src/modules/auth/cookies.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function setCookiesFrom(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function findCookie(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) throw new Error(`Cookie ${name} tidak ditemukan`);
  return cookieValue(found);
}

describe.skipIf(!databaseUrl)('T-NOT-03 & T-NOT-05 integrasi PostgreSQL notifikasi in-app', () => {
  const suffix = randomUUID().slice(0, 8);
  const seekerEmail = `notif.inapp.seeker.${suffix}@example.com`;
  const employerEmail = `notif.inapp.employer.${suffix}@example.com`;
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user
      .deleteMany({ where: { email: { in: [seekerEmail, employerEmail] } } })
      .catch(() => undefined);
    await prisma.$disconnect();
  });

  it('trigger menyimpan notifikasi in-app di PostgreSQL; API /me/notifications membaca, memfilter, dan menandai dibaca', async () => {
    if (!databaseUrl) return;

    prisma = createDatabaseClient({ connectionString: databaseUrl });
    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const fixedNow = new Date('2026-12-29T12:00:00.000Z');
    const inAppNotificationService = createInAppNotificationService(
      createPrismaNotificationRepository(prisma),
      { now: () => fixedNow },
    );
    const notificationRepository = createPrismaNotificationRepository(prisma);
    const emailCalls: Array<{ to: string; template?: string }> = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push({ to: message.to, template: message.template });
        return { providerMessageId: '<brevo-int@local>' };
      },
    };
    const notificationService = createNotificationService({
      provider,
      repository: notificationRepository,
      now: () => fixedNow,
    });
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      inAppNotificationService,
      notificationService,
    });

    const regSeeker = await request(app).post('/api/v1/auth/register').send({
      email: seekerEmail,
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });
    expect(regSeeker.status).toBe(201);
    const seekerId = regSeeker.body.user.id as string;

    const regEmployer = await request(app).post('/api/v1/auth/register').send({
      email: employerEmail,
      password: 'Rahasia123',
      role: 'employer',
      consent: true,
    });
    expect(regEmployer.status).toBe(201);
    const employerId = regEmployer.body.user.id as string;

    const seekerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: seekerEmail, password: 'Rahasia123' });
    expect(seekerLogin.status).toBe(200);
    const seekerCookies = setCookiesFrom(seekerLogin);
    const seekerAccess = findCookie(seekerCookies, ACCESS_COOKIE);
    const seekerCsrf = findCookie(seekerCookies, CSRF_COOKIE);

    const employerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: employerEmail, password: 'Rahasia123' });
    expect(employerLogin.status).toBe(200);
    const employerCookies = setCookiesFrom(employerLogin);
    const employerAccess = findCookie(employerCookies, ACCESS_COOKIE);
    const employerCsrf = findCookie(employerCookies, CSRF_COOKIE);

    const triggers = createNotificationTriggers(notificationService);

    const applicationId = randomUUID();
    const submitted = await triggers.applicationSubmitted({
      userId: seekerId,
      applicationId,
      jobId: randomUUID(),
      companyId: randomUUID(),
      jobTitle: 'Backend Engineer',
      companyName: 'PT Maju Jaya',
      status: 'submitted',
      requestId: 'req-int-sub',
    });
    expect(submitted.errors).toEqual([]);
    expect(submitted.inApp?.id).toBeTruthy();

    const statusChanged = await triggers.applicationStatusChanged({
      userId: seekerId,
      applicationId,
      jobTitle: 'Backend Engineer',
      companyName: 'PT Maju Jaya',
      previousStatus: 'screening',
      newStatus: 'interview',
      note: 'Wawancara Senin pukul 10.00',
      recipientEmail: seekerEmail,
      requestId: 'req-int-status',
    });
    expect(statusChanged.errors).toEqual([]);
    expect(statusChanged.inApp?.id).toBeTruthy();
    expect(statusChanged.email?.status).toBe('sent');

    const verification = await triggers.companyVerificationDecided({
      userId: employerId,
      companyId: randomUUID(),
      companyName: 'PT Maju Jaya',
      status: 'verified',
      requestId: 'req-int-ver',
    });
    expect(verification.errors).toEqual([]);

    const seekerRows = await prisma.notification.findMany({ where: { userId: seekerId } });
    expect(seekerRows.filter((row) => row.channel === 'in_app')).toHaveLength(2);
    const seekerEmailRows = seekerRows.filter((row) => row.channel === 'email');
    expect(seekerEmailRows).toHaveLength(2);
    expect(seekerEmailRows.map((row) => row.type).sort()).toEqual([
      'application.status_changed',
      'auth.registration_confirmation',
    ]);
    expect(emailCalls.map((call) => call.template)).toEqual([
      'registration_confirmation',
      'registration_confirmation',
      'application_status_changed',
    ]);
    for (const row of seekerRows.filter((item) => item.channel === 'in_app')) {
      expect(row.status).toBe('sent');
      expect(row.readAt).toBeNull();
      expect(row.sentAt).not.toBeNull();
    }

    const listRes = await request(app)
      .get('/api/v1/me/notifications')
      .set('Cookie', `${ACCESS_COOKIE}=${seekerAccess}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.unread_count).toBe(2);
    expect(listRes.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(listRes.body.data).toHaveLength(2);
    expect(listRes.body.data.every((item: { channel: string }) => item.channel === 'in_app')).toBe(
      true,
    );
    expect(
      listRes.body.data.every((item: { user_id: string }) => item.user_id === seekerId),
    ).toBe(true);

    const unreadOnly = await request(app)
      .get('/api/v1/me/notifications?unread_only=true&limit=1')
      .set('Cookie', `${ACCESS_COOKIE}=${seekerAccess}`);
    expect(unreadOnly.status).toBe(200);
    expect(unreadOnly.body.data).toHaveLength(1);
    expect(unreadOnly.body.meta).toEqual({ page: 1, limit: 1, total: 2 });
    expect(unreadOnly.body.unread_count).toBe(2);

    const firstId = submitted.inApp!.id;
    const readRes = await request(app)
      .patch(`/api/v1/me/notifications/${firstId}/read`)
      .set('Cookie', `${ACCESS_COOKIE}=${seekerAccess}; ${CSRF_COOKIE}=${seekerCsrf}`)
      .set('X-CSRF-Token', seekerCsrf);
    expect(readRes.status).toBe(200);
    expect(readRes.body.read_at).toBe(fixedNow.toISOString());

    const dbAfterRead = await prisma.notification.findUnique({ where: { id: firstId } });
    expect(dbAfterRead?.readAt?.toISOString()).toBe(fixedNow.toISOString());

    const crossUser = await request(app)
      .patch(`/api/v1/me/notifications/${statusChanged.inApp!.id}/read`)
      .set('Cookie', `${ACCESS_COOKIE}=${employerAccess}; ${CSRF_COOKIE}=${employerCsrf}`)
      .set('X-CSRF-Token', employerCsrf);
    expect(crossUser.status).toBe(403);
    expect(crossUser.body.error.code).toBe('FORBIDDEN');

    const readAll = await request(app)
      .post('/api/v1/me/notifications/read-all')
      .set('Cookie', `${ACCESS_COOKIE}=${seekerAccess}; ${CSRF_COOKIE}=${seekerCsrf}`)
      .set('X-CSRF-Token', seekerCsrf);
    expect(readAll.status).toBe(200);
    expect(readAll.body).toEqual({ updated: 1 });

    const afterAllRes = await request(app)
      .get('/api/v1/me/notifications')
      .set('Cookie', `${ACCESS_COOKIE}=${seekerAccess}`);
    expect(afterAllRes.status).toBe(200);
    expect(afterAllRes.body.unread_count).toBe(0);

    const employerList = await request(app)
      .get('/api/v1/me/notifications')
      .set('Cookie', `${ACCESS_COOKIE}=${employerAccess}`);
    expect(employerList.status).toBe(200);
    expect(employerList.body.unread_count).toBe(1);
    expect(employerList.body.data[0]).toMatchObject({
      user_id: employerId,
      type: 'company.verification_decided',
    });
  });
});
