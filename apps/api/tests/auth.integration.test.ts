import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from '../src/modules/auth/cookies.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';
import { createRecordingNotificationPort } from './helpers/in-memory-notifications.js';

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

function findSetCookie(setCookies: string[], name: string): string | undefined {
  return setCookies.find((cookie) => cookie.startsWith(`${name}=`));
}

describe.skipIf(!databaseUrl)('T-ARC-05 integrasi PostgreSQL (Prisma auth repository)', () => {
  const suffix = randomUUID().slice(0, 8);
  const seekerEmail = `integ.seeker.${suffix}@example.com`;
  const employerEmail = `integ.employer.${suffix}@example.com`;
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma = createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user.deleteMany({
      where: { email: { in: [seekerEmail, employerEmail] } },
    });
    await prisma.$disconnect();
  });

  it('register → login → me → refresh rotation → reuse detection terhadap PostgreSQL nyata', async () => {
    if (!databaseUrl) return;

    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      notificationService: createRecordingNotificationPort(),
    });

    const regSeeker = await request(app).post('/api/v1/auth/register').send({
      email: seekerEmail,
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });
    expect(regSeeker.status).toBe(201);

    const regEmployer = await request(app).post('/api/v1/auth/register').send({
      email: employerEmail,
      password: 'Rahasia123',
      role: 'employer',
      consent: true,
    });
    expect(regEmployer.status).toBe(201);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: seekerEmail, password: 'Rahasia123' });
    expect(login.status).toBe(200);

    const cookies = setCookiesFrom(login);
    const access = cookieValue(findSetCookie(cookies, ACCESS_COOKIE)!);
    const refresh = cookieValue(findSetCookie(cookies, REFRESH_COOKIE)!);
    const csrf = cookieValue(findSetCookie(cookies, CSRF_COOKIE)!);

    const me = await request(app).get('/api/v1/auth/me').set('Cookie', `${ACCESS_COOKIE}=${access}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(seekerEmail);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${refresh}`);
    expect(refreshRes.status).toBe(200);
    const newRefresh = cookieValue(findSetCookie(setCookiesFrom(refreshRes), REFRESH_COOKIE)!);
    expect(newRefresh).not.toBe(refresh);

    // Replay token lama → reuse detection mencabut family.
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${refresh}`);
    expect(reuse.status).toBe(401);

    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${newRefresh}`);
    expect(afterReuse.status).toBe(401);

    // Logout memakai access + CSRF + refresh token (login baru).
    const login2 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: seekerEmail, password: 'Rahasia123' });
    const cookies2 = setCookiesFrom(login2);
    const access2 = cookieValue(findSetCookie(cookies2, ACCESS_COOKIE)!);
    const csrf2 = cookieValue(findSetCookie(cookies2, CSRF_COOKIE)!);
    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', `${ACCESS_COOKIE}=${access2}; ${CSRF_COOKIE}=${csrf2}`)
      .set('X-CSRF-Token', csrf2);
    expect(logout.status).toBe(204);
  });
});
