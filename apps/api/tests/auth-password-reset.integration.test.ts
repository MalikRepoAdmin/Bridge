import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import { hashToken } from '@bridge/auth';
import {
  createNotificationService,
  createPrismaNotificationRepository,
  type EmailProvider,
  type OutgoingEmail,
} from '@bridge/notifications';
import { createApp } from '../src/app.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

function cookiePairFrom(setCookies: string[] | undefined, name: string): string | undefined {
  if (!setCookies) return undefined;
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  return found ? found.split(';')[0] : undefined;
}

describe.skipIf(!databaseUrl)('T-AUT-06 integrasi PostgreSQL password forgot/reset + email Brevo', () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `reset.${suffix}@example.com`;
  const unknownEmail = `reset.unknown.${suffix}@example.com`;
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user.deleteMany({ where: { email: { in: [email, unknownEmail] } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('forgot → token hash di DB + email, reset → password baru, refresh dicabut, token sekali pakai', async () => {
    if (!databaseUrl) return;
    prisma = createDatabaseClient({ connectionString: databaseUrl });
    const client = prisma;

    const emailCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push(message);
        return { providerMessageId: `<int-${emailCalls.length}@brevo>` };
      },
    };
    const notificationService = createNotificationService({
      provider,
      repository: createPrismaNotificationRepository(client),
    });

    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      FRONTEND_URL: 'https://app.bridge.id',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      notificationService,
    });

    const registered = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });
    expect(registered.status).toBe(201);
    const userId = registered.body.user.id as string;
    expect(emailCalls).toHaveLength(1);
    expect(emailCalls[0]).toMatchObject({
      to: email,
      template: 'registration_confirmation',
    });
    expect(emailCalls[0].text).toContain('https://app.bridge.id/login');

    const loginBefore = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Rahasia123' });
    expect(loginBefore.status).toBe(200);
    const setCookies = loginBefore.headers['set-cookie'];
    const refreshCookie = cookiePairFrom(
      Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : undefined,
      'bridge_refresh',
    );
    expect(refreshCookie).toBeDefined();

    const forgotUnknown = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: unknownEmail });
    expect(forgotUnknown.status).toBe(202);

    const forgotRes = await request(app)
      .post('/api/v1/auth/password/forgot')
      .set('X-Request-ID', 'req-int-forgot')
      .send({ email });
    expect(forgotRes.status).toBe(202);
    expect(forgotRes.body).toEqual({ message: expect.any(String) });
    expect(forgotRes.body.message).toBe(forgotUnknown.body.message);
    expect(emailCalls).toHaveLength(2);
    expect(emailCalls[1].template).toBe('password_reset');

    const tokenMatch = emailCalls[1].text.match(/\/reset-password\?token=([A-Za-z0-9_-]+)/);
    expect(tokenMatch).not.toBeNull();
    const rawToken = decodeURIComponent(tokenMatch![1]);
    expect(emailCalls[1].text).toContain(
      `https://app.bridge.id/reset-password?token=${rawToken}`,
    );

    const tokens = await client.passwordResetToken.findMany({ where: { userId } });
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({ userId, usedAt: null });
    expect(tokens[0].tokenHash).toBe(hashToken(rawToken));
    expect(tokens[0].tokenHash).not.toBe(rawToken);
    const expiresInMs = tokens[0].expiresAt.getTime() - Date.now();
    expect(expiresInMs).toBeGreaterThan(1700 * 1000);
    expect(expiresInMs).toBeLessThanOrEqual(1805 * 1000);

    const resetRes = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: rawToken, new_password: 'SandiBaru456' });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body).toEqual({ message: expect.any(String) });

    const storedAfter = await client.passwordResetToken.findUnique({
      where: { id: tokens[0].id },
    });
    expect(storedAfter?.usedAt).not.toBeNull();

    const refreshTokens = await client.refreshToken.findMany({ where: { userId } });
    expect(refreshTokens.length).toBeGreaterThanOrEqual(1);
    expect(refreshTokens.every((token) => token.revokedAt !== null)).toBe(true);

    expect(emailCalls).toHaveLength(3);
    expect(emailCalls[2].template).toBe('password_reset_confirmation');

    const notifications = await client.notification.findMany({ where: { userId } });
    expect(notifications.map((row) => row.type).sort()).toEqual([
      'auth.password_reset',
      'auth.password_reset_confirmed',
      'auth.registration_confirmation',
    ]);
    expect(notifications.every((row) => row.channel === 'email' && row.status === 'sent')).toBe(true);
    expect(JSON.stringify(notifications)).not.toContain(rawToken);

    const loginOld = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Rahasia123' });
    expect(loginOld.status).toBe(401);

    const loginNew = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'SandiBaru456' });
    expect(loginNew.status).toBe(200);

    const reuse = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: rawToken, new_password: 'SandiLain789' });
    expect(reuse.status).toBe(422);
    expect(reuse.body.error.code).toBe('VALIDATION_ERROR');

    const refreshOld = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', refreshCookie!);
    expect(refreshOld.status).toBe(401);
  });
});
