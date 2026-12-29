import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Redis } from 'ioredis';
import { loadConfig } from '@bridge/config';
import { buildAuthRateLimitKey, createAuthService } from '@bridge/auth';
import { createApp } from '../src/app.js';
import {
  createRedisAuthRateLimiter,
  type RedisAuthRateLimiter,
} from '../src/modules/auth/redis-auth-rate-limiter.js';
import { InMemoryAuthRepository } from './helpers/in-memory-auth.js';

const redisUrl = process.env.TEST_REDIS_URL;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function cleanAuthRateLimitKeys(raw: Redis): Promise<void> {
  for (const pattern of [
    'auth_rl:register:*',
    'auth_rl:password_forgot:*',
    'auth_rl:password_reset:*',
  ]) {
    const keys = await raw.keys(pattern);
    if (keys.length > 0) {
      await raw.del(...keys);
    }
  }
}

describe.skipIf(!redisUrl)('T-AUT-06 integrasi Redis rate limit endpoint auth', () => {
  const url = redisUrl ?? '';
  let raw: Redis;
  let limiter: RedisAuthRateLimiter;

  beforeAll(async () => {
    raw = new Redis(url, { maxRetriesPerRequest: 1 });
    await cleanAuthRateLimitKeys(raw);
    limiter = createRedisAuthRateLimiter({
      redisUrl: url,
      maxRequests: 5,
      windowSeconds: 900,
    });
  });

  afterAll(async () => {
    if (raw) {
      await cleanAuthRateLimitKeys(raw).catch(() => undefined);
      await raw.quit().catch(() => raw.disconnect());
    }
    if (limiter) {
      await limiter.close();
    }
  });

  it('5 permintaan diizinkan, ke-6 diblokir; kunci auth_rl:{scope}:{ip} + TTL 900 terpasang dan scope terpisah', async () => {
    await cleanAuthRateLimitKeys(raw);
    const ip = '203.0.113.40';
    const registerKey = buildAuthRateLimitKey('register', ip);
    const forgotKey = buildAuthRateLimitKey('password_forgot', ip);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const decision = await limiter.consume('register', ip);
      expect(decision).toMatchObject({
        allowed: true,
        limit: 5,
        remaining: 5 - attempt,
      });
      expect(decision.retryAfterSeconds).toBeGreaterThan(0);
      expect(decision.retryAfterSeconds).toBeLessThanOrEqual(900);
    }

    const blocked = await limiter.consume('register', ip);
    expect(blocked).toMatchObject({
      allowed: false,
      limit: 5,
      remaining: 0,
    });
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(900);
    expect(blocked.resetAt.getTime()).toBeGreaterThan(Date.now());

    expect(await raw.get(registerKey)).toBe('6');
    const ttl = await raw.ttl(registerKey);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(900);

    const forgot = await limiter.consume('password_forgot', ip);
    expect(forgot).toMatchObject({ allowed: true, remaining: 4 });
    expect(await raw.get(forgotKey)).toBe('1');
    expect(await raw.exists(registerKey)).toBe(1);
  });

  it('HTTP endpoint dengan Redis limiter: 2x422 lalu ke-3 429 RATE_LIMITED; setelah TTL habis dapat mencoba lagi; scope terpisah', async () => {
    await cleanAuthRateLimitKeys(raw);
    const shortLimiter = createRedisAuthRateLimiter({
      redisUrl: url,
      maxRequests: 2,
      windowSeconds: 1,
    });
    const repo = new InMemoryAuthRepository();
    const authService = createAuthService(repo, {
      jwtSecret: 'integration-secret-yang-panjangnya-minimal-32-karakter',
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 604800,
    });
    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const app = createApp(env, { authService, authRateLimiter: shortLimiter });

    try {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const res = await request(app)
          .post('/api/v1/auth/register')
          .send({ email: 'bukan-email' });
        expect(res.status).toBe(422);
      }

      const blocked = await request(app)
        .post('/api/v1/auth/register')
        .set('X-Request-ID', 'req-int-rl-register')
        .send({ email: 'budi@example.com' });
      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBe('1');
      expect(blocked.body.error).toMatchObject({
        code: 'RATE_LIMITED',
        request_id: 'req-int-rl-register',
      });
      expect(blocked.body.error.details[0]).toMatchObject({
        field: 'register',
        code: 'AUTH_RATE_LIMITED',
      });

      const registerKeys = await raw.keys('auth_rl:register:*');
      expect(registerKeys.length).toBeGreaterThan(0);
      expect(await raw.get(registerKeys[0])).toBe('3');
      const ttl = await raw.ttl(registerKeys[0]);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(1);

      // Scope forgot tetap diizinkan pada IP yang sama.
      const forgotInvalid = await request(app)
        .post('/api/v1/auth/password/forgot')
        .send({ email: 'bukan-email' });
      expect(forgotInvalid.status).toBe(422);

      await sleep(1_100);
      const afterExpiry = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'bukan-email' });
      expect(afterExpiry.status).toBe(422);
      expect(afterExpiry.body.error.code).toBe('VALIDATION_ERROR');
    } finally {
      await shortLimiter.close();
      await cleanAuthRateLimitKeys(raw);
    }
  }, 15_000);
});
