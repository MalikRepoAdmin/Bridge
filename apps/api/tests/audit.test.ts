import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { AppError } from '@bridge/shared';
import {
  AUDIT_ACTIONS,
  AUDIT_EVENT_CATALOG,
  createAuditService,
  type AuditEntryInput,
  type AuditLogRecord,
  type AuditRepository,
  type AuditService,
  type CreateAuditLogInput,
} from '@bridge/core/audit';
import { createAuthService, type AuthService } from '@bridge/auth';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository, TEST_PASSWORD, seedTestUser } from './helpers/in-memory-auth.js';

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

describe('T-ANA-02 core/audit record()', () => {
  let auditRepo: InMemoryAuditRepository;
  let auditService: AuditService;

  beforeEach(() => {
    auditRepo = new InMemoryAuditRepository();
    auditService = createAuditService(auditRepo);
  });

  async function expectValidationError(input: AuditEntryInput, field: string) {
    try {
      await auditService.record(input);
      throw new Error(`seharusnya gagal untuk field ${field}`);
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      const appError = error as AppError;
      expect(appError.code).toBe('VALIDATION_ERROR');
      expect(appError.status).toBe(422);
      expect(appError.details.some((detail) => detail.field === field)).toBe(true);
    }
  }

  it('mencatat event valid dengan userId/entityId/metadata ke repository', async () => {
    const userId = randomUUID();
    const entityId = randomUUID();

    const result = await auditService.record({
      userId,
      action: AUDIT_ACTIONS.APPLICATION_STATUS_CHANGED,
      entity: 'applications',
      entityId,
      metadata: { status_from: 'submitted', status_to: 'screening' },
    });

    expect(result).toMatchObject({
      userId,
      action: 'application.status_changed',
      entity: 'applications',
      entityId,
      metadata: { status_from: 'submitted', status_to: 'screening' },
    });
    expect(result.id).toBeTruthy();
    expect(result.createdAt).toBeInstanceOf(Date);
    expect(auditRepo.entries).toHaveLength(1);
  });

  it('mengizinkan field opsional kosong (aksi sistem) menjadi null', async () => {
    const result = await auditService.record({
      action: 'system.cleanup',
      entity: 'system',
    });

    expect(result).toMatchObject({
      userId: null,
      action: 'system.cleanup',
      entity: 'system',
      entityId: null,
      metadata: null,
    });
  });

  it('menolak action/entity/UUID/metadata tidak valid dengan 422 tanpa memanggil repository', async () => {
    const createSpy = vi.spyOn(auditRepo, 'create');

    await expectValidationError({ action: '', entity: 'users' }, 'action');
    await expectValidationError({ action: '   ', entity: 'users' }, 'action');
    await expectValidationError({ action: 'a'.repeat(101), entity: 'users' }, 'action');
    await expectValidationError({ action: 'auth login', entity: 'users' }, 'action');
    await expectValidationError({ action: 'auth.login', entity: '' }, 'entity');
    await expectValidationError({ action: 'auth.login', entity: 'u'.repeat(101) }, 'entity');
    await expectValidationError(
      { action: 'auth.login', entity: 'users', userId: 'bukan-uuid' },
      'userId',
    );
    await expectValidationError(
      { action: 'auth.login', entity: 'users', entityId: '123' },
      'entityId',
    );
    await expectValidationError(
      {
        action: 'auth.login',
        entity: 'users',
        metadata: 'bukan-objek' as unknown as AuditEntryInput['metadata'],
      },
      'metadata',
    );
    await expectValidationError(
      {
        action: 'auth.login',
        entity: 'users',
        metadata: [] as unknown as AuditEntryInput['metadata'],
      },
      'metadata',
    );

    expect(createSpy).not.toHaveBeenCalled();
  });

  it('menyaring metadata sensitif: sandi, token, cookie, email, PII, isi CV, dan pesan AI', async () => {
    const entityId = randomUUID();
    const rawMetadata = {
      status_from: 'submitted',
      status_to: 'screening',
      password: 'Rahasia123',
      password_hash: '$argon2id$v=19$m=65536,t=3,p=4$hash',
      accessToken: 'token-akses-rahasia',
      refresh_token: 'token-refresh-rahasia',
      cookie: 'bridge_refresh=token-cookie-rahasia',
      email: 'budi@example.com',
      phone: '+628123456789',
      full_name: 'Budi Santoso',
      cv_content: 'Isi lengkap CV Budi Santoso',
      parsed_data: { raw: 'parsed data mentah' },
      messages: [{ role: 'user', content: 'pesan AI rahasia' }],
      note: 'Hubungi budi@example.com dengan Bearer token-bearer-rahasia atau eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturerahasia',
      nested: {
        safe: true,
        apiKey: 'secret-key',
        prompt: 'system prompt rahasia',
        list: [{ token: 'token-nested', status: 'ok' }],
      },
      long_text: 'x'.repeat(600),
      when: new Date('2026-12-28T05:00:00.000Z'),
    };

    const result = await auditService.record({
      action: AUDIT_ACTIONS.AUTH_LOGIN,
      entity: 'users',
      entityId,
      metadata: rawMetadata,
    });

    const metadata = result.metadata!;
    expect(metadata.status_from).toBe('submitted');
    expect(metadata.status_to).toBe('screening');
    expect(metadata.password).toBe('[REDACTED]');
    expect(metadata.password_hash).toBe('[REDACTED]');
    expect(metadata.accessToken).toBe('[REDACTED]');
    expect(metadata.refresh_token).toBe('[REDACTED]');
    expect(metadata.cookie).toBe('[REDACTED]');
    expect(metadata.email).toBe('[REDACTED]');
    expect(metadata.phone).toBe('[REDACTED]');
    expect(metadata.full_name).toBe('[REDACTED]');
    expect(metadata.cv_content).toBe('[REDACTED]');
    expect(metadata.parsed_data).toBe('[REDACTED]');
    expect(metadata.messages).toBe('[REDACTED]');
    expect(metadata.note).toBe('Hubungi [REDACTED] dengan Bearer [REDACTED] atau [REDACTED]');
    expect(metadata.nested).toEqual({
      safe: true,
      apiKey: '[REDACTED]',
      prompt: '[REDACTED]',
      list: [{ token: '[REDACTED]', status: 'ok' }],
    });
    expect(typeof metadata.long_text).toBe('string');
    expect(metadata.long_text as string).toMatch(/\.\.\.\[TRUNCATED\]$/);
    expect(metadata.when).toBe('2026-12-28T05:00:00.000Z');

    const serialized = JSON.stringify(metadata);
    for (const secret of [
      'Rahasia123',
      '$argon2id$',
      'token-akses-rahasia',
      'token-refresh-rahasia',
      'token-cookie-rahasia',
      'budi@example.com',
      '+628123456789',
      'Budi Santoso',
      'Isi lengkap CV',
      'parsed data mentah',
      'pesan AI rahasia',
      'token-bearer-rahasia',
      'eyJhbGciOiJIUzI1NiJ9',
      'secret-key',
      'system prompt rahasia',
      'token-nested',
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('menolak metadata non-JSON, non-finite, melingkar, terlalu dalam, atau array berlebih', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    await expectValidationError(
      { action: 'auth.login', entity: 'users', metadata: circular },
      'metadata',
    );
    await expectValidationError(
      {
        action: 'auth.login',
        entity: 'users',
        metadata: { a: { b: { c: { d: { e: { f: { g: 'terlalu dalam' } } } } } } },
      },
      'metadata',
    );
    await expectValidationError(
      {
        action: 'auth.login',
        entity: 'users',
        metadata: { items: Array.from({ length: 101 }, (_, index) => index) },
      },
      'metadata',
    );
    await expectValidationError(
      { action: 'auth.login', entity: 'users', metadata: { score: Number.NaN } },
      'metadata',
    );
    await expectValidationError(
      { action: 'auth.login', entity: 'users', metadata: { fn: () => 'x' } },
      'metadata',
    );
  });

  it('katalog event memuat seluruh 24 event minimum FR-ANA-06 & modul risk/agent (TRD-08 §3.1)', () => {
    const expectedActions = [
      'auth.login',
      'auth.account_delete',
      'auth.data_export',
      'profile.visibility_changed',
      'profile.consent_updated',
      'company.verification_submitted',
      'company.verification_decided',
      'company.logo_updated',
      'job.published',
      'job.closed',
      'job.criteria_changed',
      'application.submitted',
      'application.status_changed',
      'claim.proof_added',
      'claim.evidence_requested',
      'claim.status_changed',
      'risk.clarification_added',
      'risk.assessment_reviewed',
      'agent.action_proposed',
      'agent.action_approved',
      'agent.action_rejected',
      'agent.action_executed',
      'admin.user_disabled',
      'admin.job_closed',
    ];

    expect(AUDIT_EVENT_CATALOG.map((event) => event.action)).toEqual(expectedActions);
    expect(Object.values(AUDIT_ACTIONS).sort()).toEqual([...expectedActions].sort());
    expect(AUDIT_EVENT_CATALOG.find((event) => event.action === AUDIT_ACTIONS.AUTH_LOGIN)).toMatchObject({
      module: 'auth',
      entity: 'users',
    });
  });

  it('meneruskan kegagalan repository ke pemanggil (tidak ditelan diam-diam)', async () => {
    vi.spyOn(auditRepo, 'create').mockRejectedValueOnce(new Error('audit database tidak tersedia'));

    await expect(
      auditService.record({ action: 'auth.login', entity: 'users' }),
    ).rejects.toThrow('audit database tidak tersedia');
  });
});

describe('T-ANA-02 integrasi audit ke auth.login (FR-AUT-10)', () => {
  let authRepo: InMemoryAuthRepository;
  let auditRepo: InMemoryAuditRepository;
  let authService: AuthService;

  beforeEach(() => {
    authRepo = new InMemoryAuthRepository();
    auditRepo = new InMemoryAuditRepository();
    authService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      audit: createAuditService(auditRepo),
      now: () => new Date('2026-12-28T12:00:00.000Z'),
    });
  });

  it('login berhasil mencatat tepat satu event auth.login tanpa PII/sandi/token mentah', async () => {
    const user = await seedTestUser(authRepo, 'budi@example.com', 'seeker');

    const session = await authService.login({ email: 'BUDI@example.com', password: TEST_PASSWORD });

    expect(session.user).toEqual({ id: user.id, email: 'budi@example.com', role: 'seeker' });
    expect(auditRepo.entries).toHaveLength(1);

    const entry = auditRepo.entries[0];
    expect(entry).toMatchObject({
      userId: user.id,
      action: 'auth.login',
      entity: 'users',
      entityId: user.id,
      metadata: null,
    });

    const serialized = JSON.stringify(entry);
    expect(serialized).not.toContain(user.email);
    expect(serialized).not.toContain(TEST_PASSWORD);
    expect(serialized).not.toContain(session.accessToken);
    expect(serialized).not.toContain(session.refreshToken);
    expect(serialized).not.toContain(session.csrfToken);
  });

  it('route POST /api/v1/auth/login mencatat audit melalui authService yang dikonfigurasi', async () => {
    const user = await seedTestUser(authRepo, 'budi@example.com', 'seeker');
    const app = createApp(TEST_ENV, { authService });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(auditRepo.entries).toHaveLength(1);
    expect(auditRepo.entries[0]).toMatchObject({
      userId: user.id,
      action: 'auth.login',
      entity: 'users',
      entityId: user.id,
      metadata: null,
    });
  });

  it('login gagal (sandi salah, email tidak dikenal, akun terhapus) tidak mencatat audit', async () => {
    const user = await seedTestUser(authRepo, 'budi@example.com', 'seeker');

    await expect(
      authService.login({ email: user.email, password: 'SalahSandi123' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(
      authService.login({ email: 'tidak-ada@example.com', password: TEST_PASSWORD }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    user.deletedAt = new Date('2026-12-28T11:00:00.000Z');
    await expect(
      authService.login({ email: user.email, password: TEST_PASSWORD }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    expect(auditRepo.entries).toHaveLength(0);
  });

  it('kegagalan penulisan audit diteruskan dan tidak membuat login sukses diam-diam', async () => {
    const user = await seedTestUser(authRepo, 'budi@example.com', 'seeker');
    vi.spyOn(auditRepo, 'create').mockRejectedValueOnce(new Error('penyimpanan audit gagal'));

    await expect(
      authService.login({ email: user.email, password: TEST_PASSWORD }),
    ).rejects.toThrow('penyimpanan audit gagal');
  });

  it('authService tanpa konfigurasi audit tetap berjalan seperti sebelumnya', async () => {
    const user = await seedTestUser(authRepo, 'budi@example.com', 'seeker');
    const authWithoutAudit = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    });

    const session = await authWithoutAudit.login({ email: user.email, password: TEST_PASSWORD });

    expect(session.user).toEqual({ id: user.id, email: user.email, role: 'seeker' });
    expect(auditRepo.entries).toHaveLength(0);
  });
});
