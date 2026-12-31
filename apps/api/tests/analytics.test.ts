import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createAuthService } from '@bridge/auth';
import { createAuditService } from '@bridge/core/audit';
import {
  createAnalyticsService,
  type AnalyticsRepository,
  type ApplicationStageTransition,
  type MarketSkillAggregate,
  type RecruitmentAggregates,
  type RecruitmentAnalyticsFilters,
} from '@bridge/core/analytics';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository, seedTestUser } from './helpers/in-memory-auth.js';
import { InMemoryAuditRepository, loginTestUser } from './helpers/in-memory-profiles.js';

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

interface MemoryJob {
  id: string;
  companyId: string;
  title: string;
  status: 'draft' | 'open' | 'closed';
  createdAt: Date;
}

interface MemoryApplication {
  id: string;
  jobId: string;
  seekerId: string;
  status: 'submitted' | 'screening' | 'interview' | 'accepted' | 'rejected';
  appliedAt: Date;
  history: Array<{ status: string; changedAt: Date }>;
  score: number | null;
}

class InMemoryAnalyticsRepository implements AnalyticsRepository {
  companies = new Map<string, string>();
  jobs: MemoryJob[] = [];
  applications: MemoryApplication[] = [];
  marketSkills: MarketSkillAggregate[] = [];

  async findCompanyIdByOwnerUserId(ownerUserId: string) {
    return this.companies.get(ownerUserId) ?? null;
  }

  async getRecruitmentAggregates(
    filters: RecruitmentAnalyticsFilters,
  ): Promise<RecruitmentAggregates> {
    const companyJobs = this.jobs.filter((job) => {
      if (job.companyId !== filters.companyId) return false;
      if (filters.jobId && job.id !== filters.jobId) return false;
      return true;
    });
    const companyJobIds = new Set(companyJobs.map((job) => job.id));
    const jobs = companyJobs.filter((job) => {
      if (filters.from && job.createdAt.getTime() < filters.from.getTime()) return false;
      if (filters.to && job.createdAt.getTime() > filters.to.getTime()) return false;
      return true;
    });
    const apps = this.applications.filter((app) => {
      if (!companyJobIds.has(app.jobId)) return false;
      if (filters.from && app.appliedAt.getTime() < filters.from.getTime()) return false;
      if (filters.to && app.appliedAt.getTime() > filters.to.getTime()) return false;
      return true;
    });

    const jobsByStatus = { draft: 0, open: 0, closed: 0 };
    for (const job of jobs) jobsByStatus[job.status] += 1;

    const applicationsByStatus = {
      submitted: 0,
      screening: 0,
      interview: 0,
      accepted: 0,
      rejected: 0,
    };
    const countByJob = new Map<string, number>();
    const stageTransitions: ApplicationStageTransition[] = [];
    const scores: number[] = [];

    for (const app of apps) {
      applicationsByStatus[app.status] += 1;
      countByJob.set(app.jobId, (countByJob.get(app.jobId) ?? 0) + 1);
      if (app.score !== null) scores.push(app.score);
      for (let index = 1; index < app.history.length; index += 1) {
        const previous = app.history[index - 1]!;
        const current = app.history[index]!;
        if (
          (filters.from && current.changedAt.getTime() < filters.from.getTime()) ||
          (filters.to && current.changedAt.getTime() > filters.to.getTime())
        ) {
          continue;
        }
        stageTransitions.push({
          applicationId: app.id,
          fromStatus: previous.status,
          toStatus: current.status,
          fromChangedAt: previous.changedAt,
          toChangedAt: current.changedAt,
        });
      }
    }

    return {
      jobsByStatus,
      applicationsPerJob: jobs.map((job) => ({
        jobId: job.id,
        title: job.title,
        count: countByJob.get(job.id) ?? 0,
      })),
      applicationsByStatus,
      averageApplicantScore:
        scores.length > 0 ? scores.reduce((total, score) => total + score, 0) / scores.length : null,
      stageTransitions,
    };
  }

  async listOpenJobSkillCounts() {
    return this.marketSkills.map((skill) => ({ ...skill }));
  }
}

describe('T-ANA-04/05 analitik rekrutmen & pasar skill (TRD-08 §5)', () => {
  let authRepo: InMemoryAuthRepository;
  let analyticsRepo: InMemoryAnalyticsRepository;
  let app: ReturnType<typeof createApp>;
  let employer: { id: string; email: string };
  let employerAuth: Awaited<ReturnType<typeof loginTestUser>>;
  let companyA: string;
  let companyB: string;
  let openJob: MemoryJob;
  let draftJob: MemoryJob;
  let closedJob: MemoryJob;
  let otherCompanyJob: MemoryJob;

  beforeEach(async () => {
    const clock = new Date('2026-12-30T03:00:00.000Z');
    authRepo = new InMemoryAuthRepository();
    analyticsRepo = new InMemoryAnalyticsRepository();
    const auditRepo = new InMemoryAuditRepository(() => clock);
    const auditService = createAuditService(auditRepo);
    const authService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      now: () => clock,
    });
    const analyticsService = createAnalyticsService(analyticsRepo);
    app = createApp(TEST_ENV, { authService, auditService, analyticsService });

    const emp = await seedTestUser(authRepo, 'hr-a@example.com', 'employer');
    const admin = await seedTestUser(authRepo, 'admin@example.com', 'admin');
    const seeker = await seedTestUser(authRepo, 'seeker@example.com', 'seeker');
    await seedTestUser(authRepo, 'hr-b@example.com', 'employer');
    void admin;
    void seeker;
    employer = { id: emp.id, email: emp.email };
    companyA = randomUUID();
    companyB = randomUUID();
    analyticsRepo.companies.set(employer.id, companyA);
    analyticsRepo.companies.set(
      authRepo.users.find((u) => u.email === 'hr-b@example.com')!.id,
      companyB,
    );

    const base = new Date('2026-12-01T00:00:00.000Z');
    openJob = {
      id: randomUUID(),
      companyId: companyA,
      title: 'Backend Engineer',
      status: 'open',
      createdAt: base,
    };
    draftJob = {
      id: randomUUID(),
      companyId: companyA,
      title: 'Frontend Engineer',
      status: 'draft',
      createdAt: new Date(base.getTime() + 86_400_000),
    };
    closedJob = {
      id: randomUUID(),
      companyId: companyA,
      title: 'DevOps',
      status: 'closed',
      createdAt: new Date(base.getTime() + 2 * 86_400_000),
    };
    otherCompanyJob = {
      id: randomUUID(),
      companyId: companyB,
      title: 'Rahasia Perusahaan B',
      status: 'open',
      createdAt: base,
    };
    analyticsRepo.jobs.push(openJob, draftJob, closedJob, otherCompanyJob);

    const day = 86_400_000;
    analyticsRepo.applications.push(
      {
        id: randomUUID(),
        jobId: openJob.id,
        seekerId: randomUUID(),
        status: 'interview',
        appliedAt: base,
        history: [
          { status: 'submitted', changedAt: new Date(base.getTime()) },
          { status: 'screening', changedAt: new Date(base.getTime() + 2 * day) },
          { status: 'interview', changedAt: new Date(base.getTime() + 6 * day) },
        ],
        score: 70,
      },
      {
        id: randomUUID(),
        jobId: openJob.id,
        seekerId: randomUUID(),
        status: 'screening',
        appliedAt: new Date(base.getTime() + day),
        history: [
          { status: 'submitted', changedAt: new Date(base.getTime() + day) },
          { status: 'screening', changedAt: new Date(base.getTime() + 2 * day) },
        ],
        score: 80,
      },
      {
        id: randomUUID(),
        jobId: draftJob.id,
        seekerId: randomUUID(),
        status: 'rejected',
        appliedAt: new Date(base.getTime() + 2 * day),
        history: [
          { status: 'submitted', changedAt: new Date(base.getTime() + 2 * day) },
          { status: 'rejected', changedAt: new Date(base.getTime() + 3 * day) },
        ],
        score: null,
      },
      {
        id: randomUUID(),
        jobId: otherCompanyJob.id,
        seekerId: randomUUID(),
        status: 'accepted',
        appliedAt: base,
        history: [{ status: 'submitted', changedAt: base }],
        score: 99,
      },
    );

    analyticsRepo.marketSkills = [
      { skillId: randomUUID(), name: 'TypeScript', category: 'Programming', jobCount: 7 },
      { skillId: randomUUID(), name: 'Rare Skill', category: null, jobCount: 4 },
      { skillId: randomUUID(), name: 'Node.js', category: 'Programming', jobCount: 5 },
    ];

    employerAuth = await loginTestUser(app, employer.email);
  });

  it('GET /analytics/recruitment mengembalikan ringkasan perusahaan sendiri + rata-rata hari per tahap', async () => {
    const res = await request(app)
      .get('/api/v1/analytics/recruitment')
      .set('Cookie', employerAuth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.jobs_by_status).toEqual({ draft: 1, open: 1, closed: 1 });
    expect(res.body.applications_per_job).toEqual(
      expect.arrayContaining([
        { job_id: openJob.id, title: 'Backend Engineer', count: 2 },
        { job_id: draftJob.id, title: 'Frontend Engineer', count: 1 },
        { job_id: closedJob.id, title: 'DevOps', count: 0 },
      ]),
    );
    expect(res.body.applications_by_status).toEqual({
      submitted: 0,
      screening: 1,
      interview: 1,
      accepted: 0,
      rejected: 1,
    });
    expect(res.body.average_applicant_score).toBe(75);
    expect(res.body.avg_days_per_stage).toEqual({
      submitted_to_screening: 1.5,
      screening_to_interview: 4,
      interview_to_accepted: null,
    });
    expect(JSON.stringify(res.body)).not.toContain('Rahasia Perusahaan B');
  });

  it('cakupan perusahaan dipaksa dari sesi (company_id asing diabaikan) & filter job_id bekerja', async () => {
    const res = await request(app)
      .get(`/api/v1/analytics/recruitment?company_id=${companyB}`)
      .set('Cookie', employerAuth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.average_applicant_score).toBe(75);
    expect(res.body.applications_by_status.accepted).toBe(0);

    const filtered = await request(app)
      .get(`/api/v1/analytics/recruitment?job_id=${draftJob.id}`)
      .set('Cookie', employerAuth.authedCookie);
    expect(filtered.status).toBe(200);
    expect(filtered.body.jobs_by_status).toEqual({ draft: 1, open: 0, closed: 0 });
    expect(filtered.body.applications_per_job).toEqual([
      { job_id: draftJob.id, title: 'Frontend Engineer', count: 1 },
    ]);
    expect(filtered.body.applications_by_status.rejected).toBe(1);
    expect(filtered.body.average_applicant_score).toBeNull();
  });

  it('filter from/to membatasi job, lamaran, dan transisi tahap berdasarkan waktu', async () => {
    const from = encodeURIComponent('2026-12-02T00:00:00.000Z');
    const to = encodeURIComponent('2026-12-03T00:00:00.000Z');
    const res = await request(app)
      .get(`/api/v1/analytics/recruitment?from=${from}&to=${to}`)
      .set('Cookie', employerAuth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.jobs_by_status).toEqual({ draft: 1, open: 0, closed: 1 });
    expect(res.body.applications_by_status).toEqual({
      submitted: 0,
      screening: 1,
      interview: 0,
      accepted: 0,
      rejected: 1,
    });
    expect(res.body.average_applicant_score).toBe(80);
    expect(res.body.avg_days_per_stage).toEqual({
      submitted_to_screening: 1,
      screening_to_interview: null,
      interview_to_accepted: null,
    });
  });

  it('validasi query & RBAC analitik rekrutmen', async () => {
    const badRange = await request(app)
      .get('/api/v1/analytics/recruitment?from=2026-12-10T00:00:00Z&to=2026-12-01T00:00:00Z')
      .set('Cookie', employerAuth.authedCookie);
    expect(badRange.status).toBe(422);

    const badJob = await request(app)
      .get('/api/v1/analytics/recruitment?job_id=bukan-uuid')
      .set('Cookie', employerAuth.authedCookie);
    expect(badJob.status).toBe(422);

    const seekerAuth = await loginTestUser(app, 'seeker@example.com');
    const forbidden = await request(app)
      .get('/api/v1/analytics/recruitment')
      .set('Cookie', seekerAuth.authedCookie);
    expect(forbidden.status).toBe(403);

    const adminAuth = await loginTestUser(app, 'admin@example.com');
    const adminForbidden = await request(app)
      .get('/api/v1/analytics/recruitment')
      .set('Cookie', adminAuth.authedCookie);
    expect(adminForbidden.status).toBe(403);

    const unauth = await request(app).get('/api/v1/analytics/recruitment');
    expect(unauth.status).toBe(401);
  });

  it('GET /analytics/market-skills menyembunyikan kelompok < 5, tanpa PII, employer & admin', async () => {
    const res = await request(app)
      .get('/api/v1/analytics/market-skills')
      .set('Cookie', employerAuth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      min_group_threshold: 5,
      skills: [
        {
          skill_id: expect.any(String),
          name: 'TypeScript',
          category: 'Programming',
          job_count: 7,
        },
        {
          skill_id: expect.any(String),
          name: 'Node.js',
          category: 'Programming',
          job_count: 5,
        },
      ],
    });
    expect(res.body.skills.some((skill: { name: string }) => skill.name === 'Rare Skill')).toBe(
      false,
    );
    expect(Object.keys(res.body.skills[0]).sort()).toEqual(
      ['category', 'job_count', 'name', 'skill_id'].sort(),
    );

    const adminAuth = await loginTestUser(app, 'admin@example.com');
    const adminRes = await request(app)
      .get('/api/v1/analytics/market-skills')
      .set('Cookie', adminAuth.authedCookie);
    expect(adminRes.status).toBe(200);

    const seekerAuth = await loginTestUser(app, 'seeker@example.com');
    const forbidden = await request(app)
      .get('/api/v1/analytics/market-skills')
      .set('Cookie', seekerAuth.authedCookie);
    expect(forbidden.status).toBe(403);
  });
});
