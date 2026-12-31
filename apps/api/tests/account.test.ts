import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createAuthService, createAccountService, type AccountRepository } from '@bridge/auth';
import { createAuditService } from '@bridge/core/audit';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository, TEST_PASSWORD, seedTestUser } from './helpers/in-memory-auth.js';
import { InMemoryAuditRepository, loginTestUser } from './helpers/in-memory-profiles.js';
import { InMemoryCvStorage } from './helpers/in-memory-cv.js';
import { createRecordingNotificationPort } from './helpers/in-memory-notifications.js';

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

interface MemoryProfile {
  userId: string;
  fullName: string;
  phone: string | null;
  location: string | null;
  isSearchable: boolean;
}

interface MemoryCv {
  id: string;
  seekerId: string;
  source: string;
  parseStatus: string;
  fileUrl: string | null;
  parsedData: unknown;
  deletedAt: Date | null;
}

class InMemoryAccountRepository implements AccountRepository {
  profiles: MemoryProfile[] = [];
  cvs: MemoryCv[] = [];
  applications: Array<{
    id: string;
    seekerId: string;
    jobId: string;
    title: string;
    companyName: string;
    status: string;
  }> = [];
  closedJobNotices: Array<{ userId: string; jobId: string; jobTitle: string }> = [];

  constructor(
    private readonly authRepo: InMemoryAuthRepository,
    private readonly auditRepo: InMemoryAuditRepository,
  ) {}

  async findUserById(id: string) {
    const user = this.authRepo.users.find((candidate) => candidate.id === id);
    if (!user) return null;
    return {
      ...user,
      consentAt: new Date('2026-12-29T10:00:00.000Z'),
      createdAt: new Date('2026-12-29T10:00:00.000Z'),
    };
  }

  async findProfileNameByUserId(userId: string) {
    return this.profiles.find((profile) => profile.userId === userId)?.fullName ?? null;
  }

  async getExportData(userId: string, exportedAt: Date) {
    const user = this.authRepo.users.find((candidate) => candidate.id === userId);
    if (!user || user.deletedAt !== null) return null;
    const profile = this.profiles.find((item) => item.userId === userId);
    const consentAt = '2026-12-29T10:00:00.000Z';
    return {
      exported_at: exportedAt.toISOString(),
      account: {
        id: user.id,
        email: user.email,
        role: user.role,
        consent_at: consentAt,
        created_at: consentAt,
      },
      consent: { consent_at: consentAt, granted: true as const },
      profile: profile
        ? {
            id: `profile-${userId}`,
            user_id: userId,
            full_name: profile.fullName,
            phone: profile.phone,
            location: profile.location,
            preferred_job_type: null,
            expected_salary: null,
            headline: null,
            is_searchable: profile.isSearchable,
            created_at: consentAt,
          }
        : null,
      company: null,
      educations: [
        {
          id: randomUUID(),
          institution: 'Universitas Indonesia',
          degree: 's1',
          major: 'Informatika',
          start_date: '2020-09-01',
          end_date: '2024-07-01',
        },
      ],
      experiences: [],
      certifications: [],
      skills: [{ skill_id: randomUUID(), name: 'TypeScript', level: 4, years: 2 }],
      cvs: this.cvs
        .filter((cv) => cv.seekerId === userId)
        .map((cv) => ({
          id: cv.id,
          source: cv.source,
          parse_status: cv.parseStatus,
          parsed_data: cv.parsedData ?? null,
          created_at: consentAt,
        })),
      applications: this.applications
        .filter((app) => app.seekerId === userId)
        .map((app) => ({
          id: app.id,
          job_id: app.jobId,
          job_title: app.title,
          company_name: app.companyName,
          cv_id: this.cvs.find((cv) => cv.seekerId === userId)?.id ?? randomUUID(),
          cover_letter: null,
          status: app.status,
          applied_at: consentAt,
          history: [
            {
              id: randomUUID(),
              status: 'submitted',
              note: null,
              changed_at: consentAt,
            },
          ],
        })),
      jobs: [],
    };
  }

  async purgeUser(input: {
    userId: string;
    now: Date;
    anonymizedEmail: string;
    anonymizedPasswordHash: string;
  }) {
    const user = this.authRepo.users.find((candidate) => candidate.id === input.userId);
    if (!user) return { cvFileKeys: [] as string[] };

    const cvFileKeys = this.cvs
      .filter((cv) => cv.seekerId === input.userId && cv.fileUrl)
      .map((cv) => cv.fileUrl as string);

    for (const cv of this.cvs) {
      if (cv.seekerId === input.userId) {
        cv.deletedAt = input.now;
        cv.fileUrl = null;
        cv.parsedData = null;
      }
    }
    for (const profile of this.profiles) {
      if (profile.userId === input.userId) {
        profile.fullName = 'Pengguna Dihapus';
        profile.phone = null;
        profile.location = null;
        profile.isSearchable = false;
      }
    }
    for (const token of this.authRepo.tokens) {
      if (token.userId === input.userId && token.revokedAt === null) {
        token.revokedAt = input.now;
      }
    }
    for (const entry of this.auditRepo.entries) {
      if (entry.userId === input.userId) {
        entry.userId = null;
      }
    }
    user.deletedAt = input.now;
    user.email = input.anonymizedEmail;
    user.passwordHash = input.anonymizedPasswordHash;
    return { cvFileKeys, closedJobNotices: this.closedJobNotices };
  }
}

describe('T-AUT-08 hapus akun & ekspor data (AC-17, NFR-PRV-02/04)', () => {
  let authRepo: InMemoryAuthRepository;
  let auditRepo: InMemoryAuditRepository;
  let accountRepo: InMemoryAccountRepository;
  let storage: InMemoryCvStorage;
  let notifications: ReturnType<typeof createRecordingNotificationPort>;
  let app: ReturnType<typeof createApp>;
  let authService: ReturnType<typeof createAuthService>;
  let user: Awaited<ReturnType<typeof seedTestUser>>;
  let userId: string;

  beforeEach(async () => {
    const clock = new Date('2026-12-30T03:00:00.000Z');
    authRepo = new InMemoryAuthRepository();
    auditRepo = new InMemoryAuditRepository(() => clock);
    accountRepo = new InMemoryAccountRepository(authRepo, auditRepo);
    storage = new InMemoryCvStorage();
    notifications = createRecordingNotificationPort();
    const auditService = createAuditService(auditRepo);

    authService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      audit: auditService,
      now: () => clock,
    });
    const accountService = createAccountService(accountRepo, {
      audit: auditService,
      storage,
      notifications,
      now: () => clock,
      storageDeleteRetryDelayMs: 1,
    });

    app = createApp(TEST_ENV, { authService, accountService, auditService });
    user = await seedTestUser(authRepo, 'hapus@example.com', 'seeker');
    userId = user.id;
    accountRepo.profiles.push({
      userId,
      fullName: 'Budi Santoso',
      phone: '+628123456789',
      location: 'Jakarta',
      isSearchable: true,
    });
    const cvId = randomUUID();
    accountRepo.cvs.push({
      id: cvId,
      seekerId: userId,
      source: 'upload',
      parseStatus: 'success',
      fileUrl: 'cloudinary/cvs/budi.pdf',
      parsedData: { skills: ['TypeScript'] },
      deletedAt: null,
    });
    storage.files.set('cloudinary/cvs/budi.pdf', Buffer.from('pdf'));
    accountRepo.applications.push({
      id: randomUUID(),
      seekerId: userId,
      jobId: randomUUID(),
      title: 'Backend Engineer',
      companyName: 'PT Maju',
      status: 'submitted',
    });
  });

  it('DELETE /me membutuhkan autentikasi, CSRF, dan konfirmasi kata sandi yang benar', async () => {
    const unauth = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', 'bridge_csrf=csrf-test')
      .set('X-CSRF-Token', 'csrf-test');
    expect(unauth.status).toBe(401);

    const auth = await loginTestUser(app, 'hapus@example.com');
    const noCsrf = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', auth.authedCookie)
      .send({ password: TEST_PASSWORD });
    expect(noCsrf.status).toBe(403);

    const wrongPassword = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ password: 'Salah123' });
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('UNAUTHORIZED');
    expect(authRepo.users.find((item) => item.id === userId)?.deletedAt).toBeNull();
    expect(storage.deleted).toHaveLength(0);
  });

  it('DELETE /me menghapus/minimalkan data pribadi, file CV, token, dan audit_logs.user_id NULL', async () => {
    const auth = await loginTestUser(app, 'hapus@example.com');
    expect(authRepo.tokens.some((token) => token.userId === userId && token.revokedAt === null)).toBe(true);

    const res = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ password: TEST_PASSWORD });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: expect.any(String) });

    const stored = authRepo.users.find((item) => item.id === userId)!;
    expect(stored.deletedAt).toBeInstanceOf(Date);
    expect(stored.email).not.toBe('hapus@example.com');
    expect(stored.email).toContain('deleted-');
    expect(stored.passwordHash).not.toContain('$argon2');

    const profile = accountRepo.profiles.find((item) => item.userId === userId)!;
    expect(profile.fullName).toBe('Pengguna Dihapus');
    expect(profile.phone).toBeNull();
    expect(profile.location).toBeNull();
    expect(profile.isSearchable).toBe(false);

    const cv = accountRepo.cvs.find((item) => item.seekerId === userId)!;
    expect(cv.deletedAt).toBeInstanceOf(Date);
    expect(cv.fileUrl).toBeNull();
    expect(cv.parsedData).toBeNull();
    expect(storage.deleted).toEqual(['cloudinary/cvs/budi.pdf']);
    expect(storage.files.has('cloudinary/cvs/budi.pdf')).toBe(false);

    expect(authRepo.tokens.every((token) => token.revokedAt !== null)).toBe(true);

    expect(auditRepo.entries.every((entry) => entry.userId === null)).toBe(true);
    const deleteNote = auditRepo.entries.find((entry) => entry.action === 'auth.account_delete');
    expect(deleteNote).toMatchObject({
      userId: null,
      entity: 'users',
      entityId: userId,
    });
    expect(JSON.stringify(deleteNote)).not.toContain('Budi');

    expect(notifications.emails[0]).toMatchObject({
      to: 'hapus@example.com',
      template: 'account_deletion',
    });
    expect(notifications.inApp[0]).toMatchObject({
      userId,
      type: 'auth.account_deleted',
    });

    // Akses berikutnya ditolak dan login lama tidak bisa dipakai.
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', auth.authedCookie);
    expect(me.status).toBe(401);

    const loginAgain = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'hapus@example.com', password: TEST_PASSWORD });
    expect(loginAgain.status).toBe(401);
  });

  it('DELETE /me tanpa kata sandi konfirmasi → 422 dan tidak menghapus akun', async () => {
    const auth = await loginTestUser(app, 'hapus@example.com');
    const res = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(authRepo.users.find((item) => item.id === userId)?.deletedAt).toBeNull();

    const emptyPassword = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ password: '' });
    expect(emptyPassword.status).toBe(422);
  });

  it('DELETE /me mencoba ulang hapus file CV yang gagal sementara dan memberi tahu pelamar lowongan yang ditutup', async () => {
    storage.failDeleteTimes = 1;
    const applicantId = randomUUID();
    const jobId = randomUUID();
    accountRepo.closedJobNotices.push({
      userId: applicantId,
      jobId,
      jobTitle: 'Backend Engineer',
    });

    const auth = await loginTestUser(app, 'hapus@example.com');
    const res = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ password: TEST_PASSWORD });

    expect(res.status).toBe(202);
    expect(storage.deleted).toEqual(['cloudinary/cvs/budi.pdf']);
    expect(notifications.inApp).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: applicantId, type: 'admin.job_closed' }),
      ]),
    );
  });

  it('GET /me/data-export mengembalikan salinan JSON tanpa hash/token dan mencatat audit', async () => {
    const auth = await loginTestUser(app, 'hapus@example.com');

    const unauth = await request(app).get('/api/v1/me/data-export');
    expect(unauth.status).toBe(401);

    const res = await request(app)
      .get('/api/v1/me/data-export')
      .set('Cookie', auth.authedCookie);

    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('bridge-data-export.json');
    expect(res.body).toMatchObject({
      account: { id: userId, email: user.email, role: 'seeker' },
      consent: { granted: true },
      profile: { full_name: 'Budi Santoso' },
    });
    expect(res.body.educations).toHaveLength(1);
    expect(res.body.cvs).toHaveLength(1);
    expect(res.body.cvs[0].parsed_data).toEqual({ skills: ['TypeScript'] });
    expect(res.body.applications).toHaveLength(1);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('$argon2');
    expect(serialized).not.toContain(auth.access);

    const exportAudit = auditRepo.entries.find((entry) => entry.action === 'auth.data_export');
    expect(exportAudit).toMatchObject({
      userId,
      entity: 'users',
      entityId: userId,
    });
  });
});
