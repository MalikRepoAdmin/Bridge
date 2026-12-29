import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig, type AppEnv } from '@bridge/config';
import {
  AUTH_RATE_LIMIT_KEY_PREFIX,
  DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS,
  buildAuthRateLimitKey,
  createAuthService,
  type AuthRateLimiter,
  type AuthService,
} from '@bridge/auth';
import { createApp } from '../src/app.js';
import { AUTH_RATE_LIMIT_ERROR_MESSAGE } from '../src/http/middleware/auth-rate-limit.js';
import {
  InMemoryAuthRateLimiter,
  createInMemoryAuthRateLimiter,
} from '../src/modules/auth/in-memory-auth-rate-limiter.js';
import {
  InMemoryAuthRepository,
  createTestAuthService,
  seedTestUser,
} from './helpers/in-memory-auth.js';

function buildTestEnv(overrides: Record<string, string> = {}): AppEnv {
  return loadConfig({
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
    ...overrides,
  });
}

const TEST_ENV = buildTestEnv();

describe('T-AUT-06 rate limit umum endpoint auth publik (TRD-01 §6, NFR-SEC-05)', () => {
  let repo: InMemoryAuthRepository;
  let authService: AuthService;

  beforeEach(() => {
    repo = new InMemoryAuthRepository();
    authService = createTestAuthService(repo);
  });

  function buildApp(
    limiter?: AuthRateLimiter,
    env: AppEnv = TEST_ENV,
  ) {
    return createApp(env, {
      authService,
      ...(limiter ? { authRateLimiter: limiter } : {}),
    });
  }

  it('konfigurasi env AUTH_RATE_LIMIT_* memiliki default 5/900 dan mendukung override', () => {
    const defaults = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
    });
    expect(defaults.AUTH_RATE_LIMIT_MAX_REQUESTS).toBe(5);
    expect(defaults.AUTH_RATE_LIMIT_WINDOW_SECONDS).toBe(900);
    expect(DEFAULT_AUTH_RATE_LIMIT_MAX_REQUESTS).toBe(5);
    expect(DEFAULT_AUTH_RATE_LIMIT_WINDOW_SECONDS).toBe(900);

    const custom = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
      AUTH_RATE_LIMIT_MAX_REQUESTS: '3',
      AUTH_RATE_LIMIT_WINDOW_SECONDS: '120',
    });
    expect(custom.AUTH_RATE_LIMIT_MAX_REQUESTS).toBe(3);
    expect(custom.AUTH_RATE_LIMIT_WINDOW_SECONDS).toBe(120);
  });

  it('buildAuthRateLimitKey memakai format auth_rl:{scope}:{ip} dengan scope terpisah', () => {
    expect(AUTH_RATE_LIMIT_KEY_PREFIX).toBe('auth_rl');
    expect(buildAuthRateLimitKey('register', ' 203.0.113.10 ')).toBe(
      'auth_rl:register:203.0.113.10',
    );
    expect(buildAuthRateLimitKey('password_forgot', '')).toBe(
      'auth_rl:password_forgot:unknown',
    );
    expect(buildAuthRateLimitKey('password_reset', '::1')).toBe(
      'auth_rl:password_reset:::1',
    );
    expect(buildAuthRateLimitKey('register', '203.0.113.10')).not.toBe(
      buildAuthRateLimitKey('password_forgot', '203.0.113.10'),
    );
  });

  it('InMemoryAuthRateLimiter: 5 permintaan diizinkan, ke-6 diblokir, isolasi scope/IP, dan reset setelah jendela berakhir', async () => {
    let currentMs = Date.parse('2026-12-29T12:00:00.000Z');
    const limiter = new InMemoryAuthRateLimiter({
      maxRequests: 5,
      windowSeconds: 900,
      now: () => new Date(currentMs),
    });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const decision = await limiter.consume('register', '203.0.113.10');
      expect(decision).toEqual({
        allowed: true,
        limit: 5,
        remaining: 5 - attempt,
        resetAt: new Date(currentMs + 900 * 1000),
        retryAfterSeconds: 900,
      });
    }

    const blocked = await limiter.consume('register', '203.0.113.10');
    expect(blocked).toEqual({
      allowed: false,
      limit: 5,
      remaining: 0,
      resetAt: new Date(currentMs + 900 * 1000),
      retryAfterSeconds: 900,
    });
    const blockedAgain = await limiter.consume('register', '203.0.113.10');
    expect(blockedAgain.allowed).toBe(false);

    // Scope berbeda tidak terpengaruh.
    await expect(limiter.consume('password_forgot', '203.0.113.10')).resolves.toMatchObject({
      allowed: true,
      remaining: 4,
    });
    await expect(limiter.consume('password_reset', '203.0.113.10')).resolves.toMatchObject({
      allowed: true,
      remaining: 4,
    });
    // IP berbeda tidak terpengaruh.
    await expect(limiter.consume('register', '203.0.113.11')).resolves.toMatchObject({
      allowed: true,
      remaining: 4,
    });

    currentMs += 900 * 1000 + 1;
    const afterWindow = await limiter.consume('register', '203.0.113.10');
    expect(afterWindow).toMatchObject({
      allowed: true,
      remaining: 4,
      retryAfterSeconds: 900,
    });
    expect(afterWindow.resetAt).toEqual(new Date(currentMs + 900 * 1000));
  });

  it('POST /api/v1/auth/register: 5 permintaan pertama lolos (422), ke-6 → 429 RATE_LIMITED + Retry-After + reset_at', async () => {
    const currentTime = new Date('2026-12-29T12:00:00.000Z');
    const limiter = createInMemoryAuthRateLimiter({
      maxRequests: 5,
      windowSeconds: 900,
      now: () => currentTime,
    });
    const app = buildApp(limiter);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'bukan-email', password: 'Rahasia123', role: 'seeker', consent: true });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(repo.users).toHaveLength(0);

    const blocked = await request(app)
      .post('/api/v1/auth/register')
      .set('X-Request-ID', 'req-rl-register')
      .send({ email: 'budi@example.com', password: 'Rahasia123', role: 'seeker', consent: true });

    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('900');
    expect(blocked.headers['x-request-id']).toBe('req-rl-register');
    expect(blocked.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      message: AUTH_RATE_LIMIT_ERROR_MESSAGE,
      request_id: 'req-rl-register',
    });
    expect(blocked.body.error.details).toEqual([
      {
        field: 'register',
        code: 'AUTH_RATE_LIMITED',
        message: `Coba lagi setelah ${new Date(currentTime.getTime() + 900 * 1000).toISOString()}`,
        reset_at: new Date(currentTime.getTime() + 900 * 1000).toISOString(),
      },
    ]);
    // Diblokir sebelum service registrasi dijalankan.
    expect(repo.users).toHaveLength(0);

    // Scope forgot tidak ikut terblokir.
    const forgotInvalid = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'bukan-email' });
    expect(forgotInvalid.status).toBe(422);
    expect(forgotInvalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/v1/auth/password/forgot: 5 permintaan sukses (202) dihitung, ke-6 → 429 dengan field password_forgot', async () => {
    await seedTestUser(repo, 'budi@example.com', 'seeker');
    const limiter = createInMemoryAuthRateLimiter({ maxRequests: 5, windowSeconds: 900 });
    const app = buildApp(limiter);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await request(app)
        .post('/api/v1/auth/password/forgot')
        .send({ email: 'budi@example.com' });
      expect(res.status).toBe(202);
    }
    expect(repo.resetTokens).toHaveLength(5);

    const blocked = await request(app)
      .post('/api/v1/auth/password/forgot')
      .set('X-Request-ID', 'req-rl-forgot')
      .send({ email: 'tidak-dikenal@example.com' });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.headers['retry-after']).toBe('900');
    expect(blocked.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      message: AUTH_RATE_LIMIT_ERROR_MESSAGE,
    });
    expect(blocked.body.error.details[0]).toMatchObject({
      field: 'password_forgot',
      code: 'AUTH_RATE_LIMITED',
    });
    expect(typeof blocked.body.error.details[0].reset_at).toBe('string');
    expect(Number.isNaN(Date.parse(blocked.body.error.details[0].reset_at))).toBe(false);
    expect(repo.resetTokens).toHaveLength(5);

    // Scope register tetap boleh (respons 422 validasi, bukan 429).
    const registerInvalid = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'bukan-email' });
    expect(registerInvalid.status).toBe(422);
  });

  it('POST /api/v1/auth/password/reset: ke-6 permintaan → 429 dengan field password_reset', async () => {
    const limiter = createInMemoryAuthRateLimiter({ maxRequests: 5, windowSeconds: 900 });
    const app = buildApp(limiter);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await request(app)
        .post('/api/v1/auth/password/reset')
        .send({ token: 'token-tidak-dikenal', new_password: 'SandiBaru456' });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const blocked = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: 'token-tidak-dikenal', new_password: 'SandiBaru456' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('900');
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.error.details[0]).toMatchObject({
      field: 'password_reset',
      code: 'AUTH_RATE_LIMITED',
    });

    const forgotInvalid = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'bukan-email' });
    expect(forgotInvalid.status).toBe(422);
  });

  it('default aplikasi pada NODE_ENV=test memakai limiter in-memory dengan batas dari env', async () => {
    const app = buildApp();
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'bukan-email' });
      expect(res.status).toBe(422);
    }
    const blocked = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'bukan-email' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');

    const envCustom = buildTestEnv({
      AUTH_RATE_LIMIT_MAX_REQUESTS: '2',
      AUTH_RATE_LIMIT_WINDOW_SECONDS: '60',
    });
    const appCustom = buildApp(undefined, envCustom);
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const res = await request(appCustom)
        .post('/api/v1/auth/password/forgot')
        .send({ email: 'bukan-email' });
      expect(res.status).toBe(422);
    }
    const blockedCustom = await request(appCustom)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'bukan-email' });
    expect(blockedCustom.status).toBe(429);
    expect(Number(blockedCustom.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blockedCustom.headers['retry-after'])).toBeLessThanOrEqual(60);
  });
});
