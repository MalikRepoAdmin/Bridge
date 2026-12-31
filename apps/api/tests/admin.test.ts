import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import {
  createAdminUserService,
  createAuthService,
  type AdminUserNotifier,
  type AdminUserRecord,
  type AdminUserRepository,
  type UserRecord,
} from '@bridge/auth';
import { createAuditService } from '@bridge/core/audit';
import {
  createJobModerationService,
  type JobModerationJobRecord,
  type JobModerationNotifier,
  type JobModerationRepository,
} from '@bridge/core/jobs';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository, TEST_PASSWORD, seedTestUser } from './helpers/in-memory-auth.js';
import { InMemoryAuditRepository, loginTestUser } from './helpers/in-memory-profiles.js';
import { createRecordingNotificationPort, createCapturingNotificationLogger } from './helpers/in-memory-notifications.js';
import { createTriggeredJobModerationNotifier } from '../src/modules/admin/notification-adapter.js';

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

class InMemoryAdminUserRepository implements AdminUserRepository {
  constructor(private readonly authRepo: InMemoryAuthRepository) {}

  private record(user: UserRecord): AdminUserRecord {
    return {
      ...user,
      consentAt: new Date('2026-12-29T10:00:00.000Z'),
      createdAt: new Date('2026-12-29T10:00:00.000Z'),
    };
  }

  async findUserById(id: string): Promise<AdminUserRecord | null> {
    const user = this.authRepo.users.find((candidate) => candidate.id === id);
    return user ? this.record(user) : null;
  }

  async disableUser(id: string, disabledAt: Date): Promise<AdminUserRecord | null> {
    const user = this.authRepo.users.find((candidate) => candidate.id === id);
    if (!user || user.deletedAt !== null) return null;
    user.disabledAt = disabledAt;
    for (const token of this.authRepo.tokens) {
      if (token.userId === id && token.revokedAt === null) {
        token.revokedAt = disabledAt;
      }
    }
    return this.record(user);
  }

  async enableUser(id: string): Promise<AdminUserRecord | null> {
    const user = this.authRepo.users.find((candidate) => candidate.id === id);
    if (!user || user.deletedAt !== null) return null;
    user.disabledAt = null;
    return this.record(user);
  }
}

interface StoredJob {
  record: JobModerationJobRecord;
  reported: boolean;
  activeApplicantUserIds: string[];
}

class InMemoryJobModerationRepository implements JobModerationRepository {
  jobs: StoredJob[] = [];

  seedJob(input: {
    title: string;
    status?: JobModerationJobRecord['status'];
    companyOwnerUserId: string;
    reported?: boolean;
    activeApplicantUserIds?: string[];
  }): JobModerationJobRecord {
    const now = new Date('2026-12-29T12:00:00.000Z');
    const record: JobModerationJobRecord = {
      id: randomUUID(),
      companyId: randomUUID(),
      companyOwnerUserId: input.companyOwnerUserId,
      companyVerificationStatus: 'verified',
      title: input.title,
      responsibilities: null,
      qualifications: null,
      location: 'Jakarta',
      isRemote: false,
      jobType: 'full_time',
      salaryMin: null,
      salaryMax: null,
      status: input.status ?? 'open',
      publishedAt: input.status === 'draft' ? null : now,
      createdAt: now,
      updatedAt: now,
      skills: [],
      criteria: [],
    };
    this.jobs.push({
      record,
      reported: input.reported ?? false,
      activeApplicantUserIds: input.activeApplicantUserIds ?? [],
    });
    return record;
  }

  private find(id: string): StoredJob | undefined {
    return this.jobs.find((item) => item.record.id === id);
  }

  private clone(record: JobModerationJobRecord): JobModerationJobRecord {
    return {
      ...record,
      skills: record.skills.map((skill) => ({ ...skill })),
      criteria: record.criteria.map((criterion) => ({ ...criterion })),
    };
  }

  async findJobById(id: string) {
    const stored = this.find(id);
    return stored ? this.clone(stored.record) : null;
  }

  async closeJobForModeration(id: string, closedAt: Date) {
    const stored = this.find(id);
    if (!stored || stored.record.status === 'closed') return null;
    stored.record.status = 'closed';
    stored.record.updatedAt = closedAt;
    return this.clone(stored.record);
  }

  async listActiveApplicantUserIds(jobId: string) {
    return [...(this.find(jobId)?.activeApplicantUserIds ?? [])];
  }

  async listReportedJobs(query: { page: number; limit: number }) {
    const filtered = this.jobs
      .filter((item) => item.reported)
      .map((item) => this.clone(item.record));
    const start = (query.page - 1) * query.limit;
    return {
      data: filtered.slice(start, start + query.limit),
      total: filtered.length,
    };
  }
}

class RecordingAdminUserNotifier implements AdminUserNotifier {
  calls: Array<{ userId: string; reason: string; requestId?: string }> = [];
  async adminUserDisabled(input: { userId: string; reason: string; requestId?: string }) {
    this.calls.push(input);
  }
}

class RecordingJobModerationNotifier implements JobModerationNotifier {
  calls: Array<{
    userId: string;
    jobId: string;
    jobTitle: string;
    reason: string;
    audience: 'company' | 'applicant';
    requestId?: string;
  }> = [];
  async adminJobClosed(input: {
    userId: string;
    jobId: string;
    jobTitle: string;
    reason: string;
    audience: 'company' | 'applicant';
    requestId?: string;
  }) {
    this.calls.push(input);
  }
}

describe('T-ADM-01/02/03 administrasi platform (TRD-09)', () => {
  let authRepo: InMemoryAuthRepository;
  let auditRepo: InMemoryAuditRepository;
  let adminUserRepo: InMemoryAdminUserRepository;
  let jobRepo: InMemoryJobModerationRepository;
  let adminNotifier: RecordingAdminUserNotifier;
  let jobNotifier: RecordingJobModerationNotifier;
  let notifications: ReturnType<typeof createRecordingNotificationPort>;
  let app: ReturnType<typeof createApp>;
  let authService: ReturnType<typeof createAuthService>;
  let adminUser: { id: string; email: string };
  let adminAuth: Awaited<ReturnType<typeof loginTestUser>>;
  let target: { id: string; email: string };
  let employer: { id: string; email: string };

  beforeEach(async () => {
    const clock = new Date('2026-12-30T03:00:00.000Z');
    authRepo = new InMemoryAuthRepository();
    auditRepo = new InMemoryAuditRepository(() => clock);
    adminUserRepo = new InMemoryAdminUserRepository(authRepo);
    jobRepo = new InMemoryJobModerationRepository();
    adminNotifier = new RecordingAdminUserNotifier();
    jobNotifier = new RecordingJobModerationNotifier();
    notifications = createRecordingNotificationPort();
    const auditService = createAuditService(auditRepo);
    authService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      audit: auditService,
      now: () => clock,
    });
    const adminUserService = createAdminUserService(adminUserRepo, {
      audit: auditService,
      notifier: adminNotifier,
      now: () => clock,
    });
    const jobModerationService = createJobModerationService(jobRepo, {
      audit: auditService,
      notifier: jobNotifier,
      now: () => clock,
    });
    app = createApp(TEST_ENV, {
      authService,
      auditService,
      adminUserService,
      jobModerationService,
      notificationService: notifications,
    });

    const admin = await seedTestUser(authRepo, 'admin@example.com', 'admin');
    const seeker = await seedTestUser(authRepo, 'target@example.com', 'seeker');
    const emp = await seedTestUser(authRepo, 'employer@example.com', 'employer');
    adminUser = { id: admin.id, email: admin.email };
    target = { id: seeker.id, email: seeker.email };
    employer = { id: emp.id, email: emp.email };
    adminAuth = await loginTestUser(app, admin.email);
  });

  it('T-ADM-01/02: nonaktifkan akun mengisi disabled_at, mencabut token, audit, notifikasi, dan tolak akses', async () => {
    const targetLogin = await authService.login({ email: target.email, password: TEST_PASSWORD });
    const activeBefore = authRepo.tokens.filter(
      (token) => token.userId === target.id && token.revokedAt === null,
    );
    expect(activeBefore.length).toBeGreaterThan(0);

    const res = await request(app)
      .post(`/api/v1/admin/users/${target.id}/disable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Spam lamaran berulang' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: target.id,
      email: target.email,
      role: 'seeker',
      disabled_at: expect.any(String),
      deleted_at: null,
    });
    expect(
      authRepo.tokens
        .filter((token) => token.userId === target.id)
        .every((token) => token.revokedAt !== null),
    ).toBe(true);

    expect(adminNotifier.calls).toEqual([
      {
        userId: target.id,
        reason: 'Spam lamaran berulang',
        requestId: expect.any(String),
      },
    ]);
    const audit = auditRepo.entries.find((entry) => entry.action === 'admin.user_disabled');
    expect(audit).toMatchObject({
      userId: adminUser.id,
      entity: 'users',
      entityId: target.id,
      metadata: { reason: 'Spam lamaran berulang' },
    });

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: TEST_PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_DISABLED');

    const oldToken = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `bridge_access=${targetLogin.accessToken}`);
    expect(oldToken.status).toBe(403);
    expect(oldToken.body.error.code).toBe('ACCOUNT_DISABLED');

    const refresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `bridge_refresh=${targetLogin.refreshToken}`);
    expect(refresh.status).toBe(401);

    // Aktifkan kembali → login berhasil lagi.
    const enable = await request(app)
      .post(`/api/v1/admin/users/${target.id}/enable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(enable.status).toBe(200);
    expect(enable.body.disabled_at).toBeNull();

    const loginAgain = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: TEST_PASSWORD });
    expect(loginAgain.status).toBe(200);
  });

  it('validasi admin: tidak bisa menonaktifkan diri sendiri (400), alasan wajib (422), RBAC & 404', async () => {
    const self = await request(app)
      .post(`/api/v1/admin/users/${adminUser.id}/disable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Mencoba diri sendiri' });
    expect(self.status).toBe(400);
    expect(self.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ field: 'id', code: 'CANNOT_DISABLE_SELF' }],
    });

    const emptyReason = await request(app)
      .post(`/api/v1/admin/users/${target.id}/disable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: '   ' });
    expect(emptyReason.status).toBe(422);

    const missing = await request(app)
      .post(`/api/v1/admin/users/${randomUUID()}/disable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Tidak ada' });
    expect(missing.status).toBe(404);

    const targetAuth = await loginTestUser(app, target.email);
    const forbidden = await request(app)
      .post(`/api/v1/admin/users/${adminUser.id}/enable`)
      .set('Cookie', targetAuth.authedCookie)
      .set('X-CSRF-Token', targetAuth.csrf);
    expect(forbidden.status).toBe(403);

    await request(app)
      .post(`/api/v1/admin/users/${target.id}/disable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Pertama' })
      .expect(200);
    const secondDisable = await request(app)
      .post(`/api/v1/admin/users/${target.id}/disable`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Kedua' });
    expect(secondDisable.status).toBe(409);

    const unauth = await request(app).get('/api/v1/admin/jobs/reported');
    expect(unauth.status).toBe(401);
  });

  it('T-ADM-03: admin menutup lowongan, mencatat alasan, dan memberi tahu perusahaan & pelamar aktif', async () => {
    const otherSeeker = await seedTestUser(authRepo, 'other@example.com', 'seeker');
    const job = jobRepo.seedJob({
      title: 'Lowongan Diskriminatif',
      companyOwnerUserId: employer.id,
      activeApplicantUserIds: [target.id, otherSeeker.id],
    });

    const res = await request(app)
      .post(`/api/v1/admin/jobs/${job.id}/close`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Persyaratan diskriminatif (O-14)' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: job.id, status: 'closed' });

    const audit = auditRepo.entries.find((entry) => entry.action === 'admin.job_closed');
    expect(audit).toMatchObject({
      userId: adminUser.id,
      entity: 'jobs',
      entityId: job.id,
      metadata: {
        reason: 'Persyaratan diskriminatif (O-14)',
        status_from: 'open',
        status_to: 'closed',
      },
    });
    expect(jobNotifier.calls).toHaveLength(3);
    expect(jobNotifier.calls.filter((call) => call.audience === 'company')).toEqual([
      expect.objectContaining({ userId: employer.id, jobId: job.id }),
    ]);
    expect(jobNotifier.calls.filter((call) => call.audience === 'applicant').map((c) => c.userId)).toEqual([
      target.id,
      otherSeeker.id,
    ]);

    const closeAgain = await request(app)
      .post(`/api/v1/admin/jobs/${job.id}/close`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ reason: 'Dua kali' });
    expect(closeAgain.status).toBe(409);

    const missingReason = await request(app)
      .post(`/api/v1/admin/jobs/${randomUUID()}/close`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({});
    expect(missingReason.status).toBe(422);

    const targetAuth = await loginTestUser(app, target.email);
    const forbidden = await request(app)
      .post(`/api/v1/admin/jobs/${job.id}/close`)
      .set('Cookie', targetAuth.authedCookie)
      .set('X-CSRF-Token', targetAuth.csrf)
      .send({ reason: 'Bukan admin' });
    expect(forbidden.status).toBe(403);
  });

  it('GET /admin/jobs/reported menampilkan antrean berisiko tinggi berhalaman khusus admin', async () => {
    const first = jobRepo.seedJob({
      title: 'Berisiko 1',
      companyOwnerUserId: employer.id,
      reported: true,
    });
    const second = jobRepo.seedJob({
      title: 'Berisiko 2',
      companyOwnerUserId: employer.id,
      reported: true,
    });
    jobRepo.seedJob({
      title: 'Aman',
      companyOwnerUserId: employer.id,
      reported: false,
    });

    const res = await request(app)
      .get('/api/v1/admin/jobs/reported?page=1&limit=1')
      .set('Cookie', adminAuth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toEqual({ page: 1, limit: 1, total: 2 });
    expect([first.id, second.id]).toContain(res.body.data[0].id);

    const targetAuth = await loginTestUser(app, target.email);
    const forbidden = await request(app)
      .get('/api/v1/admin/jobs/reported')
      .set('Cookie', targetAuth.authedCookie);
    expect(forbidden.status).toBe(403);
  });

  it('notifier adminJobClosed mengirim email Brevo ke perusahaan, bukan ke pelamar', async () => {
    const port = createRecordingNotificationPort();
    const { logger } = createCapturingNotificationLogger();
    const notifier = createTriggeredJobModerationNotifier(() => port, logger);
    const jobId = randomUUID();

    await notifier.adminJobClosed({
      userId: employer.id,
      jobId,
      jobTitle: 'Backend Engineer',
      reason: 'Persyaratan diskriminatif',
      audience: 'company',
      recipientEmail: employer.email,
      recipientName: 'PT Maju',
    });
    await notifier.adminJobClosed({
      userId: target.id,
      jobId,
      jobTitle: 'Backend Engineer',
      reason: 'Persyaratan diskriminatif',
      audience: 'applicant',
    });

    expect(port.emails).toHaveLength(1);
    expect(port.emails[0]).toMatchObject({
      to: employer.email,
      template: 'admin_job_closed',
      params: {
        jobTitle: 'Backend Engineer',
        reason: 'Persyaratan diskriminatif',
      },
    });
    expect(port.inApp).toHaveLength(2);
  });
});
