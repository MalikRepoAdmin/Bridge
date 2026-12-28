import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import {
  buildLoginFailureKey,
  createAuthService,
  type AuthService,
} from '@bridge/auth';
import {
  createAuditService,
  type AuditLogRecord,
  type AuditRepository,
  type CreateAuditLogInput,
} from '@bridge/core/audit';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository, TEST_PASSWORD, seedTestUser } from './helpers/in-memory-auth.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';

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
      createdAt: new Date('2026-12-28T12:00:00.000Z'),
    };
    this.entries.push(record);
    return record;
  }
}

describe('T-AUT-05 rate limit login gagal 5x/15 menit + audit auth.login', () => {
  let repo: InMemoryAuthRepository;
  let auditRepo: InMemoryAuditRepository;
  let currentTime: Date;
  let limiter: InMemoryLoginRateLimiter;
  let authService: AuthService;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    currentTime = new Date('2026-12-28T12:00:00.000Z');
    repo = new InMemoryAuthRepository();
    auditRepo = new InMemoryAuditRepository();
    limiter = new InMemoryLoginRateLimiter({ now: () => currentTime });
    authService = createAuthService(repo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      audit: createAuditService(auditRepo),
      rateLimiter: limiter,
      now: () => currentTime,
    });
    app = createApp(TEST_ENV, { authService });
  });

  function postLogin(email: string, password: string) {
    return request(app).post('/api/v1/auth/login').send({ email, password });
  }

  it('kunci rate limit mengikuti format login_fail:{emailLower}:{ip} dan konfigurasi default 5/900', () => {
    expect(buildLoginFailureKey(' Budi@Example.COM ', '203.0.113.10')).toBe(
      'login_fail:budi@example.com:203.0.113.10',
    );
    expect(buildLoginFailureKey('budi@example.com', '   ')).toBe(
      'login_fail:budi@example.com:unknown',
    );
    expect(TEST_ENV.LOGIN_MAX_FAILED_ATTEMPTS).toBe(5);
    expect(TEST_ENV.LOGIN_FAILURE_WINDOW_SECONDS).toBe(900);
  });

  it('5 kali gagal → 401, percobaan ke-6 → 429 RATE_LIMITED dengan reset_at & Retry-After; kredensial benar tetap diblokir', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await postLogin('budi@example.com', 'SalahSandi123');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }

    const blocked = await postLogin('BUDI@example.com', 'SalahSandi123');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBe('900');
    expect(blocked.body.error.details[0]).toMatchObject({
      field: 'login',
      code: 'LOGIN_RATE_LIMITED',
      reset_at: '2026-12-28T12:15:00.000Z',
    });

    const blockedCorrect = await postLogin(user.email, TEST_PASSWORD);
    expect(blockedCorrect.status).toBe(429);
    expect(blockedCorrect.body.error.code).toBe('RATE_LIMITED');
    expect(blockedCorrect.headers['set-cookie']).toBeUndefined();

    expect(auditRepo.entries).toHaveLength(0);
  });

  it('setelah jendela 15 menit berakhir, blokir hilang dan login berhasil mencatat audit auth.login', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await postLogin(user.email, 'SalahSandi123');
    }
    const blocked = await postLogin(user.email, TEST_PASSWORD);
    expect(blocked.status).toBe(429);

    currentTime = new Date(currentTime.getTime() + 15 * 60 * 1000 + 1);

    const ok = await postLogin(user.email, TEST_PASSWORD);
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ id: user.id, email: user.email });

    expect(auditRepo.entries).toHaveLength(1);
    expect(auditRepo.entries[0]).toMatchObject({
      userId: user.id,
      action: 'auth.login',
      entity: 'users',
      entityId: user.id,
      metadata: null,
    });
  });

  it('login berhasil sebelum batas mereset hitungan kegagalan dan tetap mencatat audit auth.login', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await postLogin(user.email, 'SalahSandi123');
      expect(res.status).toBe(401);
    }

    const ok = await postLogin(user.email, TEST_PASSWORD);
    expect(ok.status).toBe(200);
    expect(auditRepo.entries).toHaveLength(1);
    expect(auditRepo.entries[0]).toMatchObject({
      userId: user.id,
      action: 'auth.login',
      entity: 'users',
      entityId: user.id,
    });

    // Counter sudah di-reset: 5 kegagalan berikutnya kembali 401, bukan langsung 429.
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await postLogin(user.email, 'SalahSandi123');
      expect(res.status).toBe(401);
    }

    const sixthAfterReset = await postLogin(user.email, 'SalahSandi123');
    expect(sixthAfterReset.status).toBe(429);
    expect(sixthAfterReset.body.error.code).toBe('RATE_LIMITED');
    expect(auditRepo.entries).toHaveLength(1);
  });

  it('email tidak dikenal dan akun terhapus juga dihitung sebagai kegagalan', async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await postLogin('ghost@example.com', TEST_PASSWORD);
      expect(res.status).toBe(401);
    }
    const ghostBlocked = await postLogin('ghost@example.com', TEST_PASSWORD);
    expect(ghostBlocked.status).toBe(429);
    expect(ghostBlocked.body.error.code).toBe('RATE_LIMITED');

    const deletedUser = await seedTestUser(repo, 'terhapus@example.com', 'seeker');
    deletedUser.deletedAt = new Date('2026-12-28T11:00:00.000Z');
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await postLogin(deletedUser.email, TEST_PASSWORD);
      expect(res.status).toBe(401);
    }
    const deletedBlocked = await postLogin(deletedUser.email, TEST_PASSWORD);
    expect(deletedBlocked.status).toBe(429);

    expect(auditRepo.entries).toHaveLength(0);
  });

  it('kunci gabungan email+IP mengisolasi akun dan alamat IP berbeda', async () => {
    const userA = await seedTestUser(repo, 'budi@example.com', 'seeker');
    const userB = await seedTestUser(repo, 'citra@example.com', 'seeker');

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(
        authService.login(
          { email: userA.email, password: 'SalahSandi123' },
          { ipAddress: '203.0.113.10' },
        ),
      ).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 });
    }
    await expect(
      authService.login(
        { email: userA.email, password: 'SalahSandi123' },
        { ipAddress: '203.0.113.10' },
      ),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 });

    expect(
      await limiter.checkBlocked(buildLoginFailureKey(userA.email, '203.0.113.10')),
    ).not.toBeNull();
    expect(
      await limiter.checkBlocked(buildLoginFailureKey(userA.email, '203.0.113.11')),
    ).toBeNull();

    // Email sama dari IP berbeda tetap boleh login.
    const otherIpSession = await authService.login(
      { email: userA.email, password: TEST_PASSWORD },
      { ipAddress: '203.0.113.11' },
    );
    expect(otherIpSession.user.email).toBe(userA.email);

    // Email berbeda dari IP yang sama tetap boleh login.
    const otherEmailSession = await authService.login(
      { email: userB.email, password: TEST_PASSWORD },
      { ipAddress: '203.0.113.10' },
    );
    expect(otherEmailSession.user.email).toBe(userB.email);
  });

  it('batas dan jendela dapat dikonfigurasi (mis. 3 kali/60 detik)', async () => {
    let fixedNow = new Date('2026-12-28T12:00:00.000Z');
    const customLimiter = new InMemoryLoginRateLimiter({
      maxFailures: 3,
      windowSeconds: 60,
      now: () => fixedNow,
    });
    const customService = createAuthService(repo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      rateLimiter: customLimiter,
      now: () => fixedNow,
    });
    const user = await seedTestUser(repo, 'config@example.com', 'seeker');

    await expect(
      customService.login(
        { email: user.email, password: 'SalahSandi123' },
        { ipAddress: '198.51.100.1' },
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      customService.login(
        { email: user.email, password: 'SalahSandi123' },
        { ipAddress: '198.51.100.1' },
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      customService.login(
        { email: user.email, password: 'SalahSandi123' },
        { ipAddress: '198.51.100.1' },
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    const fourth = await customService
      .login({ email: user.email, password: 'SalahSandi123' }, { ipAddress: '198.51.100.1' })
      .catch((error: unknown) => error);
    expect(fourth).toMatchObject({
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 60,
      details: [{ reset_at: '2026-12-28T12:01:00.000Z' }],
    });

    fixedNow = new Date(fixedNow.getTime() + 60 * 1000 + 1);
    const session = await customService.login(
      { email: user.email, password: TEST_PASSWORD },
      { ipAddress: '198.51.100.1' },
    );
    expect(session.user.email).toBe(user.email);
  });
});
