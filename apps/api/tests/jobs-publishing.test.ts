import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createJobsTestContext,
  seedJobsEmployer,
  type JobsTestContext,
} from './helpers/in-memory-jobs.js';
import { seedTestUser } from './helpers/in-memory-auth.js';
import { loginTestUser } from './helpers/in-memory-profiles.js';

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

describe('T-LOW-03 API publikasi lowongan (FR-LOW-06/07/08, AC-08, AC-09)', () => {
  let ctx: JobsTestContext;

  beforeEach(() => {
    ctx = createJobsTestContext();
  });

  async function createCompleteDraft(
    auth: { authedCookie: string; csrf: string },
    overrides: Record<string, unknown> = {},
    options: { criteria?: unknown[]; skills?: Array<{ is_required: boolean; min_level?: number | null }> } = {},
  ) {
    const jobRes = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ ...VALID_JOB, ...overrides });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.id as string;
    if (options.criteria !== undefined) {
      const criteriaRes = await request(ctx.app)
        .put(`/api/v1/jobs/${jobId}/criteria`)
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send({ criteria: options.criteria });
      expect(criteriaRes.status).toBe(200);
    } else {
      const criteriaRes = await request(ctx.app)
        .put(`/api/v1/jobs/${jobId}/criteria`)
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send({ criteria: VALID_CRITERIA });
      expect(criteriaRes.status).toBe(200);
    }
    const skills = options.skills ?? [{ is_required: true, min_level: 4 }];
    if (skills.length > 0) {
      const skillsRes = await request(ctx.app)
        .put(`/api/v1/jobs/${jobId}/skills`)
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send({
          skills: skills.map((skill, index) => ({
            skill_id: ctx.jobsRepo.skills[index % ctx.jobsRepo.skills.length].id,
            is_required: skill.is_required,
            min_level: skill.min_level ?? null,
          })),
        });
      expect(skillsRes.status).toBe(200);
    }
    return jobId;
  }

  it('AC-08: total bobot 90 ditolak 422 dengan seluruh alasan dan lowongan tetap draft; tanpa task/audit', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'pub.ac08@example.com');
    const jobId = await createCompleteDraft(
      auth,
      {},
      {
        criteria: [
          { type: 'skill', description: 'Skill', weight: 50, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 40, is_mandatory: false },
        ],
        skills: [{ is_required: true, min_level: 3 }],
      },
    );

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .set('X-Request-ID', 'req-ac08');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toBe('Lowongan belum memenuhi syarat publikasi');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'criteria',
          code: 'WEIGHT_TOTAL_NOT_100',
          message: expect.stringContaining('90'),
        }),
      ]),
    );
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.status).toBe('draft');
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.auditRepo.entries).toHaveLength(0);
    expect(employer.id).toBeTruthy();
  });

  it('AC-09: perusahaan pending ditolak dengan COMPANY_NOT_VERIFIED; setelah verified berhasil publish', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'pub.ac09@example.com', {
      verification: 'pending',
    });
    const jobId = await createCompleteDraft(auth);

    const rejected = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(rejected.status).toBe(422);
    expect(rejected.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'company.verification_status',
          code: 'COMPANY_NOT_VERIFIED',
        }),
      ]),
    );
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.status).toBe('draft');

    ctx.jobsRepo.setCompanyVerification(employer.id, 'verified');
    const published = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(published.status).toBe(200);
    expect(published.body).toEqual({
      id: jobId,
      status: 'open',
      embedding_status: 'processing',
    });
  });

  it('mengumpulkan semua alasan kegagalan publikasi sekaligus', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'pub.all@example.com');
    const jobRes = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ title: 'Draf Minim', job_type: 'full_time', is_remote: false });
    const jobId = jobRes.body.id as string;

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(res.status).toBe(422);
    const codes = (res.body.error.details as Array<{ code: string }>).map((d) => d.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'RESPONSIBILITIES_REQUIRED',
        'QUALIFICATIONS_REQUIRED',
        'LOCATION_REQUIRED',
        'CRITERIA_REQUIRED',
        'WEIGHT_TOTAL_NOT_100',
        'REQUIRED_SKILL_MISSING',
      ]),
    );
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.status).toBe('draft');
  });

  it('lowongan remote tanpa lokasi sedikitpun lolos validasi lokasi dan publish sukses memicu audit + 3 task', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'pub.ok@example.com');
    const jobId = await createCompleteDraft(auth, {
      is_remote: true,
      location: null,
      title: 'Remote Backend Engineer',
    });

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .set('X-Request-ID', 'req-pub-ok');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: jobId,
      status: 'open',
      embedding_status: 'processing',
    });
    expect(res.body).not.toHaveProperty('embedding');
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.status).toBe('open');
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.publishedAt).toEqual(ctx.clock);

    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: employer.id,
      action: 'job.published',
      entity: 'jobs',
      entityId: jobId,
      metadata: { status_from: 'draft', status_to: 'open' },
    });

    expect(ctx.taskQueue.enqueued).toHaveLength(3);
    const embedTask = ctx.taskQueue.enqueued.find((task) => task.name === 'embed_job');
    const riskTask = ctx.taskQueue.enqueued.find((task) => task.name === 'assess_job_risk');
    const matchTask = ctx.taskQueue.enqueued.find((task) => task.name === 'match');
    expect(embedTask).toMatchObject({
      name: 'embed_job',
      payload: { jobId },
      userId: employer.id,
      role: 'employer',
      requestId: 'req-pub-ok',
    });
    expect(riskTask).toMatchObject({
      name: 'assess_job_risk',
      payload: { jobId, trigger: 'publish' },
      userId: employer.id,
      requestId: 'req-pub-ok',
    });
    expect(matchTask).toMatchObject({
      name: 'match',
      payload: { jobId, trigger: 'job_published' },
      userId: employer.id,
      requestId: 'req-pub-ok',
    });

    // Publikasi ulang lowongan open → 409 tanpa task/audit tambahan.
    const again = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('CONFLICT');
    expect(ctx.taskQueue.enqueued).toHaveLength(3);
    expect(ctx.auditRepo.entries).toHaveLength(1);

    // Lowongan closed → 409.
    ctx.jobsRepo.setJobStatus(jobId, 'closed');
    const closed = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(closed.status).toBe(409);
  });

  it('kepemilikan/RBAC/404 dan kegagalan enqueue mengembalikan status ke draft', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'pub.owner@example.com');
    const other = await seedJobsEmployer(ctx, 'pub.other@example.com');
    const seeker = await seedTestUser(ctx.authRepo, 'pub.seeker@example.com', 'seeker');
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    const jobId = await createCompleteDraft(auth);

    const cross = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(cross.status).toBe(403);

    const seekerForbidden = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf);
    expect(seekerForbidden.status).toBe(403);

    const missing = await request(ctx.app)
      .post('/api/v1/jobs/00000000-0000-4000-8000-000000000000/publish')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(missing.status).toBe(404);

    // Simulasi kegagalan antrean: status kembali draft, audit tidak tercatat.
    ctx.taskQueue.failNext = true;
    const queueFail = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(queueFail.status).toBe(500);
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.status).toBe('draft');
    expect(ctx.auditRepo.entries).toHaveLength(0);

    // Setelah antrean pulih, publikasi berhasil.
    const retry = await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf);
    expect(retry.status).toBe(200);
    expect(ctx.auditRepo.entries).toHaveLength(1);
  });

  it('ubah kriteria pada lowongan open: total != 100 ditolak, total 100 mencatat audit job.criteria_changed dan memicu match hr_request', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'pub.crit@example.com');
    const jobId = await createCompleteDraft(auth);
    await request(ctx.app)
      .post(`/api/v1/jobs/${jobId}/publish`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .expect(200);
    ctx.taskQueue.enqueued = [];

    const invalid = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/criteria`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({
        criteria: [
          { type: 'skill', description: 'Skill', weight: 80, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 10, is_mandatory: false },
        ],
      });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'WEIGHT_TOTAL_NOT_100' }),
      ]),
    );
    expect(ctx.jobsRepo.jobs.find((job) => job.id === jobId)?.criteria).toHaveLength(6);

    const updated = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/criteria`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .set('X-Request-ID', 'req-criteria-open')
      .send({
        criteria: [
          { type: 'skill', description: 'Skill diperbarui', weight: 60, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 40, is_mandatory: false },
        ],
      });
    expect(updated.status).toBe(200);
    expect(updated.body.total_weight).toBe(100);
    expect(updated.body.is_valid).toBe(true);

    expect(ctx.auditRepo.entries.at(-1)).toMatchObject({
      userId: employer.id,
      action: 'job.criteria_changed',
      entity: 'jobs',
      entityId: jobId,
      metadata: {
        old_total_weight: 100,
        new_total_weight: 100,
        criteria_count: 2,
      },
    });
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: { jobId, trigger: 'hr_request' },
      userId: employer.id,
      requestId: 'req-criteria-open',
    });
  });
});
