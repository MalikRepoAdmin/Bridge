import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createJobsTestContext,
  seedJobsEmployer,
  type JobsTestContext,
} from './helpers/in-memory-jobs.js';
import { seedTestUser } from './helpers/in-memory-auth.js';
import { loginTestUser } from './helpers/in-memory-profiles.js';
import { createInMemoryJobAnalyzeRateLimiter } from '../src/modules/jobs/in-memory-job-analyze-rate-limiter.js';

const VALID_JOB = {
  title: 'Backend Engineer',
  responsibilities: 'Membangun dan memelihara REST API',
  qualifications: 'Menguasai Node.js, TypeScript, dan PostgreSQL',
  location: 'Jakarta',
  is_remote: false,
  job_type: 'full_time',
  salary_min: 10000000,
  salary_max: 15000000,
};

const VALID_CRITERIA = [
  { type: 'skill', description: 'Keterampilan teknis', weight: 30, is_mandatory: true },
  { type: 'experience', description: 'Pengalaman kerja', weight: 25, is_mandatory: false },
  { type: 'technical', description: 'Kemampuan teknis', weight: 20, is_mandatory: false },
  { type: 'education', description: 'Pendidikan', weight: 10, is_mandatory: false },
  { type: 'special', description: 'Persyaratan khusus', weight: 10, is_mandatory: false },
  { type: 'certification', description: 'Sertifikasi', weight: 5, is_mandatory: false },
];

async function createCompleteDraft(
  ctx: JobsTestContext,
  auth: { authedCookie: string; csrf: string },
): Promise<string> {
  const jobRes = await request(ctx.app)
    .post('/api/v1/jobs')
    .set('Cookie', auth.authedCookie)
    .set('X-CSRF-Token', auth.csrf)
    .send(VALID_JOB);
  expect(jobRes.status).toBe(201);
  const jobId = jobRes.body.id as string;

  const criteriaRes = await request(ctx.app)
    .put(`/api/v1/jobs/${jobId}/criteria`)
    .set('Cookie', auth.authedCookie)
    .set('X-CSRF-Token', auth.csrf)
    .send({ criteria: VALID_CRITERIA });
  expect(criteriaRes.status).toBe(200);

  const skillsRes = await request(ctx.app)
    .put(`/api/v1/jobs/${jobId}/skills`)
    .set('Cookie', auth.authedCookie)
    .set('X-CSRF-Token', auth.csrf)
    .send({
      skills: [
        {
          skill_id: ctx.jobsRepo.skills[0]!.id,
          is_required: true,
          min_level: 4,
        },
      ],
    });
  expect(skillsRes.status).toBe(200);
  return jobId;
}

describe('T-LOW-05 API analisis lowongan AI', () => {
  let ctx: JobsTestContext;

  beforeEach(() => {
    ctx = createJobsTestContext();
  });

  it('POST /jobs/{id}/analyze meng-enqueue analyze_job tanpa menimpa lowongan atau mencatat audit', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'analyze.ok@example.com');
    const jobId = await createCompleteDraft(ctx, auth);
    const before = await ctx.jobsService.getMyJob(employer.id, jobId);

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/analyze`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .set('X-Request-ID', 'req-analyze-1');

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ task_id: expect.any(String) });
    expect(res.body).not.toHaveProperty('cleaned_description');
    expect(res.body).not.toHaveProperty('suggested_indicators');

    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'analyze_job',
      payload: { jobId },
      userId: employer.id,
      role: 'employer',
      requestId: 'req-analyze-1',
    });
    expect(ctx.taskQueue.enqueued[0]?.idempotencyKey).toContain(`analyze_job:${jobId}`);

    // Hasil analisis hanya usulan lewat task; lowongan belum berubah.
    const after = await ctx.jobsService.getMyJob(employer.id, jobId);
    expect(after).toEqual(before);
    expect(ctx.auditRepo.entries).toHaveLength(0);
  });

  it('menolak non-pemilik, role lain, ID tidak dikenal, dan UUID tidak valid', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'analyze.owner@example.com');
    const other = await seedJobsEmployer(ctx, 'analyze.other@example.com');
    const seeker = await seedTestUser(ctx.authRepo, 'analyze.seeker@example.com', 'seeker');
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    const jobId = await createCompleteDraft(ctx, auth);

    const cross = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/analyze`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(cross.status).toBe(403);

    const forbidden = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/analyze`)
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf);
    expect(forbidden.status).toBe(403);

    const missing = await request(ctx.app)
      .post('/api/v1/jobs/00000000-0000-4000-8000-000000000000/analyze')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(missing.status).toBe(404);

    const invalid = await request(ctx.app)
      .post('/api/v1/jobs/bukan-uuid/analyze')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(invalid.status).toBe(422);

    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.auditRepo.entries).toHaveLength(0);
  });

  it('mengembalikan 500 saat antrean gagal tanpa mengubah lowongan', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'analyze.queuefail@example.com');
    const jobId = await createCompleteDraft(ctx, auth);
    ctx.taskQueue.failNext = true;

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/analyze`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(res.status).toBe(500);
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.auditRepo.entries).toHaveLength(0);
  });

  it('menerapkan rate limit 429 per pengguna pada POST /jobs/{id}/analyze', async () => {
    ctx = createJobsTestContext({
      jobAnalyzeRateLimiter: createInMemoryJobAnalyzeRateLimiter({
        maxRequests: 1,
        windowSeconds: 60,
        now: () => new Date('2026-12-29T12:00:00.000Z'),
      }),
    });
    const { auth } = await seedJobsEmployer(ctx, 'analyze.rl@example.com');
    const other = await seedJobsEmployer(ctx, 'analyze.rl.other@example.com');
    const jobId = await createCompleteDraft(ctx, auth);
    const otherJobId = await createCompleteDraft(ctx, other.auth);

    const first = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/analyze`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(first.status).toBe(202);

    const limited = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/analyze`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.body.error.details[0]).toMatchObject({
      field: 'analyze',
      code: 'JOB_ANALYZE_RATE_LIMITED',
      reset_at: '2026-12-29T12:01:00.000Z',
    });
    expect(limited.headers['retry-after']).toBe('60');

    // Kuota pengguna lain tidak terpengaruh.
    const otherRes = await request(ctx.app)
      .post(`/api/v1/jobs/${otherJobId}/analyze`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(otherRes.status).toBe(202);
    expect(ctx.taskQueue.enqueued).toHaveLength(2);
  });
});

describe('T-LOW-07 API penutupan lowongan + perubahan kriteria lowongan open', () => {
  let ctx: JobsTestContext;

  beforeEach(() => {
    ctx = createJobsTestContext();
  });

  it('POST /jobs/{id}/close menutup lowongan open, mencatat audit job.closed, dan menghilangkannya dari publik', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'close.ok@example.com');
    const jobId = await createCompleteDraft(ctx, auth);
    const published = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(published.status).toBe(200);
    const publishedJob = await ctx.jobsService.getMyJob(employer.id, jobId);
    ctx.taskQueue.enqueued = [];
    ctx.auditRepo.entries = [];

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/close`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .set('X-Request-ID', 'req-close-1');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: jobId,
      title: 'Backend Engineer',
      status: 'closed',
      published_at: publishedJob.published_at,
    });
    expect(res.body.skills).toHaveLength(1);
    expect(res.body.criteria).toHaveLength(6);
    expect(res.body).not.toHaveProperty('embedding');

    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: employer.id,
      action: 'job.closed',
      entity: 'jobs',
      entityId: jobId,
      metadata: {
        status_from: 'open',
        status_to: 'closed',
      },
    });

    const publicDetail = await request(ctx.app).get(`/api/v1/public/jobs/${jobId}`);
    expect(publicDetail.status).toBe(404);
    const publicSearch = await request(ctx.app).get('/api/v1/public/jobs?q=Backend');
    expect(publicSearch.status).toBe(200);
    expect(publicSearch.body.data.map((job: { id: string }) => job.id)).not.toContain(jobId);

    // Penutupan ulang → 409 tanpa audit tambahan.
    const again = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/close`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('CONFLICT');
    expect(ctx.auditRepo.entries).toHaveLength(1);
  });

  it('menolak menutup draf, non-pemilik, role lain, ID tidak dikenal, dan UUID tidak valid', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'close.owner@example.com');
    const other = await seedJobsEmployer(ctx, 'close.other@example.com');
    const seeker = await seedTestUser(ctx.authRepo, 'close.seeker@example.com', 'seeker');
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    const draftId = await createCompleteDraft(ctx, auth);

    const draftClose = await request(ctx.app)
      .post(`/api/v1/jobs/${draftId}/close`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(draftClose.status).toBe(409);
    expect(ctx.jobsRepo.jobs.find((job) => job.id === draftId)?.status).toBe('draft');

    await request(ctx.app)
      .post(`/api/v1/jobs/${draftId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .expect(200);

    const cross = await request(ctx.app)
      .post(`/api/v1/jobs/${draftId}/close`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(cross.status).toBe(403);

    const forbidden = await request(ctx.app)
      .post(`/api/v1/jobs/${draftId}/close`)
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf);
    expect(forbidden.status).toBe(403);

    const missing = await request(ctx.app)
      .post('/api/v1/jobs/00000000-0000-4000-8000-000000000000/close')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(missing.status).toBe(404);

    const invalid = await request(ctx.app)
      .post('/api/v1/jobs/bukan-uuid/close')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(invalid.status).toBe(422);

    expect(ctx.jobsRepo.jobs.find((job) => job.id === draftId)?.status).toBe('open');
    expect(
      ctx.auditRepo.entries.filter((entry) => entry.action === 'job.closed'),
    ).toHaveLength(0);
  });
});
