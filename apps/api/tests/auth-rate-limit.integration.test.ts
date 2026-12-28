import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { AppError } from '@bridge/shared';
import { buildLoginFailureKey, createAuthService, type AuthService } from '@bridge/auth';
import {
  createAuditService,
  type AuditLogRecord,
  type AuditRepository,
  type CreateAuditLogInput,
} from '@bridge/core/audit';
import {
  createRedisLoginRateLimiter,
  type RedisLoginRateLimiter,
} from '../src/modules/auth/redis-login-rate-limiter.js';
import {
  InMemoryAuthRepository,
  TEST_PASSWORD,
  seedTestUser,
} from './helpers/in-memory-auth.js';

const redisUrl = process.env.TEST_REDIS_URL;

class InMemoryAuditRepository implements AuditRepository {
  entries: AuditLogRecord[] = [];

  async create(input: CreateAuditLogInput): Promise<AuditLogRecord> {
    const record: AuditLogRecord = {
      id: randomUUID(),
      userId: input.userId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      metadata: input.metadata,
      createdAt: new Date(),
    };
    this.entries.push(record);
    return record;
  }
}

async function captureAuthError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
    throw new Error('seharusnya gagal');
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
}

describe.skipIf(!redisUrl)('T-AUT-05 integrasi Redis rate limit login + audit', () => {
  const url = redisUrl ?? '';
  const suffix = randomUUID().slice(0, 8);
  const emailBlocked = `ratelimit.blocked.${suffix}@example.com`;
  const emailReset = `ratelimit.reset.${suffix}@example.com`;
  const emailExpiry = `ratelimit.expiry.${suffix}@example.com`;
  const keysToClean: string[] = [];

  let raw: Redis;
  let limiter: RedisLoginRateLimiter;
  let repo: InMemoryAuthRepository;
  let auditRepo: InMemoryAuditRepository;
  let authService: AuthService;

  beforeAll(async () => {
    raw = new Redis(url, { maxRetriesPerRequest: 1 });
    limiter = createRedisLoginRateLimiter({
      redisUrl: url,
      maxFailures: 5,
      windowSeconds: 900,
    });
    repo = new InMemoryAuthRepository();
    auditRepo = new InMemoryAuditRepository();
    authService = createAuthService(repo, {
      jwtSecret: 'integration-secret-yang-panjangnya-minimal-32-karakter',
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 604800,
      audit: createAuditService(auditRepo),
      rateLimiter: limiter,
    });
  });

  afterAll(async () => {
    if (raw && keysToClean.length > 0) {
      await raw.del(...keysToClean).catch(() => undefined);
    }
    if (raw) {
      await raw.quit().catch(() => raw.disconnect());
    }
    if (limiter) {
      await limiter.close();
    }
  });

  it('5 kegagalan tersimpan di Redis key login_fail:{email}:{ip}, percobaan ke-6 → 429, kredensial benar tetap diblokir tanpa audit', async () => {
    const user = await seedTestUser(repo, emailBlocked, 'seeker');
    const ip = '203.0.113.10';
    const key = buildLoginFailureKey(emailBlocked, ip);
    keysToClean.push(key);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(
        authService.login({ email: emailBlocked, password: 'SalahSandi123' }, { ipAddress: ip }),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    }

    const blocked = await captureAuthError(
      authService.login({ email: emailBlocked, password: 'SalahSandi123' }, { ipAddress: ip }),
    );
    expect(blocked).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(900);

    const resetAt = blocked.details[0]?.reset_at;
    expect(typeof resetAt).toBe('string');
    expect(Number.isNaN(new Date(resetAt as string).getTime())).toBe(false);

    expect(await raw.get(key)).toBe('5');
    const ttl = await raw.ttl(key);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(900);

    const stillBlocked = await captureAuthError(
      authService.login({ email: emailBlocked, password: TEST_PASSWORD }, { ipAddress: ip }),
    );
    expect(stillBlocked).toMatchObject({ code: 'RATE_LIMITED', status: 429 });

    expect(user.email).toBe(emailBlocked);
    expect(auditRepo.entries).toHaveLength(0);
  });

  it('login berhasil mereset kunci Redis dan mencatat audit auth.login', async () => {
    const user = await seedTestUser(repo, emailReset, 'seeker');
    const ip = '203.0.113.11';
    const key = buildLoginFailureKey(emailReset, ip);
    keysToClean.push(key);

    await expect(
      authService.login({ email: emailReset, password: 'SalahSandi123' }, { ipAddress: ip }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      authService.login({ email: emailReset, password: 'SalahSandi123' }, { ipAddress: ip }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await raw.get(key)).toBe('2');

    const session = await authService.login(
      { email: emailReset, password: TEST_PASSWORD },
      { ipAddress: ip },
    );
    expect(session.user.email).toBe(emailReset);
    expect(await raw.exists(key)).toBe(0);

    expect(auditRepo.entries).toHaveLength(1);
    expect(auditRepo.entries[0]).toMatchObject({
      userId: user.id,
      action: 'auth.login',
      entity: 'users',
      entityId: user.id,
      metadata: null,
    });
  });

  it('kunci Redis kedaluwarsa sesuai windowSeconds sehingga login dapat dicoba lagi', async () => {
    const ip = '203.0.113.12';
    const key = buildLoginFailureKey(emailExpiry, ip);
    keysToClean.push(key);

    const shortLimiter = createRedisLoginRateLimiter({
      redisUrl: url,
      maxFailures: 5,
      windowSeconds: 1,
    });
    try {
      const shortService = createAuthService(repo, {
        jwtSecret: 'integration-secret-yang-panjangnya-minimal-32-karakter',
        accessTokenTtlSeconds: 900,
        refreshTokenTtlSeconds: 604800,
        audit: createAuditService(auditRepo),
        rateLimiter: shortLimiter,
      });
      await seedTestUser(repo, emailExpiry, 'seeker');

      for (let attempt = 1; attempt <= 5; attempt += 1) {
        await expect(
          shortService.login(
            { email: emailExpiry, password: 'SalahSandi123' },
            { ipAddress: ip },
          ),
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      }
      await expect(
        shortService.login({ email: emailExpiry, password: 'SalahSandi123' }, { ipAddress: ip }),
      ).rejects.toMatchObject({ code: 'RATE_LIMITED' });

      const ttl = await raw.ttl(key);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(1);

      await new Promise((resolve) => setTimeout(resolve, 1_100));

      const session = await shortService.login(
        { email: emailExpiry, password: TEST_PASSWORD },
        { ipAddress: ip },
      );
      expect(session.user.email).toBe(emailExpiry);
      expect(await raw.exists(key)).toBe(0);
      expect(auditRepo.entries).toHaveLength(2);
      expect(auditRepo.entries[1]).toMatchObject({ action: 'auth.login', entity: 'users' });
    } finally {
      await shortLimiter.close();
    }
  });
});
