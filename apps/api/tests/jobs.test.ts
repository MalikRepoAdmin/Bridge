import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createJobsTestContext,
  seedJobsEmployer,
  type JobsTestContext,
} from './helpers/in-memory-jobs.js';
import { seedTestUser } from './helpers/in-memory-auth.js';
import { loginTestUser } from './helpers/in-memory-profiles.js';

function authed(auth: { authedCookie: string }) {
  return auth.authedCookie;
}

describe('T-LOW-02 API CRUD lowongan draf + PUT /skills + PUT /criteria (FR-LOW-01..05, 11, 13)', () => {
  let ctx: JobsTestContext;

  beforeEach(() => {
    ctx = createJobsTestContext();
  });

  it('POST/GET/PUT /jobs: draf memakai company_id dari sesi, validasi gaji, RBAC, dan paginasi', async () => {
    const { user: employer, auth } = await seedJobsEmployer(ctx, 'low.emp@example.com');
    const other = await seedJobsEmployer(ctx, 'low.other@example.com');
    const seeker = await seedTestUser(ctx.authRepo, 'low.seeker@example.com', 'seeker');
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    expect(other.user.id).toBeTruthy();

    const created = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        title: '  Backend Engineer  ',
        responsibilities: 'Membangun API',
        qualifications: 'Menguasai Node.js & PostgreSQL',
        location: 'Jakarta',
        is_remote: false,
        job_type: 'full_time',
        salary_min: 10000000,
        salary_max: 15000000,
        company_id: '00000000-0000-4000-8000-000000000000',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      company_id: ctx.jobsRepo.companies.find((c) => c.ownerUserId === employer.id)?.id,
      company_name: 'PT Maju Jaya',
      company_verified: true,
      company_logo_url: null,
      title: 'Backend Engineer',
      responsibilities: 'Membangun API',
      qualifications: 'Menguasai Node.js & PostgreSQL',
      location: 'Jakarta',
      is_remote: false,
      job_type: 'full_time',
      salary_min: 10000000,
      salary_max: 15000000,
      status: 'draft',
      skills: [],
      criteria: [],
      created_at: ctx.clock.toISOString(),
      updated_at: ctx.clock.toISOString(),
    });
    const jobId = created.body.id as string;
    expect(created.body.published_at).toBeNull();
    expect(jobId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(created.body).not.toHaveProperty('embedding');

    // Validasi input & gaji.
    for (const invalid of [
      { job_type: 'full_time' },
      { title: '   ', job_type: 'full_time' },
      { title: 'Valid', job_type: 'remote' },
      {
        title: 'Valid',
        job_type: 'full_time',
        salary_min: 20000000,
        salary_max: 10000000,
      },
      { title: 'Valid', job_type: 'full_time', salary_min: -1 },
      { title: 'Valid', job_type: 'full_time', salary_min: 100.5 },
    ]) {
      const res = await request(ctx.app)
        .post('/api/v1/jobs')
        .set('Cookie', authed(auth))
        .set('X-CSRF-Token', auth.csrf)
        .send(invalid);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Gaji rahasia (keduanya null) dan remote tanpa lokasi diizinkan pada draf.
    const remoteDraft = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        title: 'Remote Designer',
        is_remote: true,
        job_type: 'contract',
        salary_min: null,
        salary_max: null,
      });
    expect(remoteDraft.status).toBe(201);
    expect(remoteDraft.body).toMatchObject({
      is_remote: true,
      location: null,
      salary_min: null,
      salary_max: null,
      status: 'draft',
    });

    // RBAC & tanpa perusahaan.
    const forbiddenSeeker = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', authed(seekerAuth))
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ title: 'X', job_type: 'full_time' });
    expect(forbiddenSeeker.status).toBe(403);
    const unauthNoCsrf = await request(ctx.app).post('/api/v1/jobs').send({
      title: 'X',
      job_type: 'full_time',
    });
    expect(unauthNoCsrf.status).toBe(403);
    const unauth = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', 'bridge_csrf=csrf-token-uji')
      .set('X-CSRF-Token', 'csrf-token-uji')
      .send({
        title: 'X',
        job_type: 'full_time',
      });
    expect(unauth.status).toBe(401);

    const noCompanyUser = await seedTestUser(ctx.authRepo, 'low.nocompany@example.com', 'employer');
    const noCompanyAuth = await loginTestUser(ctx.app, noCompanyUser.email);
    const noCompany = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', authed(noCompanyAuth))
      .set('X-CSRF-Token', noCompanyAuth.csrf)
      .send({ title: 'X', job_type: 'full_time' });
    expect(noCompany.status).toBe(403);

    // Daftar hanya milik perusahaan sendiri + filter status & paginasi.
    const list = await request(ctx.app)
      .get('/api/v1/jobs')
      .set('Cookie', auth.accessCookie);
    expect(list.status).toBe(200);
    expect(list.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(list.body.data).toHaveLength(2);
    const paged = await request(ctx.app)
      .get('/api/v1/jobs?page=2&limit=1')
      .set('Cookie', auth.accessCookie);
    expect(paged.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
    expect(paged.body.data).toHaveLength(1);
    const filtered = await request(ctx.app)
      .get('/api/v1/jobs?status=open')
      .set('Cookie', auth.accessCookie);
    expect(filtered.body.data).toEqual([]);
    const invalidFilter = await request(ctx.app)
      .get('/api/v1/jobs?status=archived')
      .set('Cookie', auth.accessCookie);
    expect(invalidFilter.status).toBe(422);

    // Detail & ubah; employer lain ditolak 403, ID tak dikenal 404.
    const detail = await request(ctx.app)
      .get(`/api/v1/jobs/${jobId}`)
      .set('Cookie', auth.accessCookie);
    expect(detail.status).toBe(200);
    expect(detail.body.title).toBe('Backend Engineer');
    expect(detail.body.published_at).toBeNull();

    const updated = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        title: 'Senior Backend Engineer',
        responsibilities: 'Membangun API & arsitektur',
        qualifications: '5 tahun pengalaman',
        location: 'Bandung',
        is_remote: false,
        job_type: 'full_time',
        salary_min: 18000000,
        salary_max: 25000000,
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: jobId,
      title: 'Senior Backend Engineer',
      location: 'Bandung',
      salary_min: 18000000,
      salary_max: 25000000,
    });

    const crossGet = await request(ctx.app)
      .get(`/api/v1/jobs/${jobId}`)
      .set('Cookie', other.auth.accessCookie);
    expect(crossGet.status).toBe(403);
    const crossPut = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}`)
      .set('Cookie', authed(other.auth))
      .set('X-CSRF-Token', other.auth.csrf)
      .send({ title: 'Diambil Alih', job_type: 'full_time' });
    expect(crossPut.status).toBe(403);

    const missingId = '00000000-0000-4000-8000-000000000000';
    const notFound = await request(ctx.app)
      .get(`/api/v1/jobs/${missingId}`)
      .set('Cookie', auth.accessCookie);
    expect(notFound.status).toBe(404);
    const invalidId = await request(ctx.app)
      .get('/api/v1/jobs/bukan-uuid')
      .set('Cookie', auth.accessCookie);
    expect(invalidId.status).toBe(422);
  });

  it('PUT /jobs/{id}/skills mengganti daftar skill dengan validasi katalog, duplikat, min_level & kepemilikan', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'skills.low@example.com');
    const other = await seedJobsEmployer(ctx, 'skills.other@example.com');
    const skills = ctx.jobsRepo.skills;
    const jobRes = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ title: 'Backend Engineer', job_type: 'full_time', location: 'Jakarta' });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.id as string;

    const setSkills = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/skills`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        skills: [
          { skill_id: skills[0].id, is_required: true, min_level: 4 },
          { skill_id: skills[1].id, is_required: false, min_level: null },
        ],
      });
    expect(setSkills.status).toBe(200);
    expect(setSkills.body.skills).toHaveLength(2);
    expect(setSkills.body.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          skill_id: skills[0].id,
          name: skills[0].name,
          is_required: true,
          min_level: 4,
        }),
        expect.objectContaining({
          skill_id: skills[1].id,
          name: skills[1].name,
          is_required: false,
          min_level: null,
        }),
      ]),
    );

    // Ganti daftar: skill lama hilang.
    const replaced = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/skills`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ skills: [{ skill_id: skills[2].id, is_required: true }] });
    expect(replaced.status).toBe(200);
    expect(replaced.body.skills).toHaveLength(1);
    expect(replaced.body.skills[0]).toMatchObject({
      skill_id: skills[2].id,
      is_required: true,
      min_level: null,
    });

    for (const invalid of [
      { skills: [{ skill_id: skills[0].id, is_required: true }, { skill_id: skills[0].id, is_required: false }] },
      { skills: [{ skill_id: '00000000-0000-4000-8000-000000000000', is_required: true }] },
      { skills: [{ skill_id: 'bukan-uuid', is_required: true }] },
      { skills: [{ skill_id: skills[0].id, is_required: 'ya' }] },
      { skills: [{ skill_id: skills[0].id, is_required: true, min_level: 0 }] },
      { skills: [{ skill_id: skills[0].id, is_required: true, min_level: 6 }] },
      { skills: [{ skill_id: skills[0].id }] },
    ]) {
      const res = await request(ctx.app)
        .put(`/api/v1/jobs/${jobId}/skills`)
        .set('Cookie', authed(auth))
        .set('X-CSRF-Token', auth.csrf)
        .send(invalid);
      expect(res.status).toBe(422);
    }

    const cross = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/skills`)
      .set('Cookie', authed(other.auth))
      .set('X-CSRF-Token', other.auth.csrf)
      .send({ skills: [] });
    expect(cross.status).toBe(403);

    const cleared = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/skills`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ skills: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.skills).toEqual([]);
  });

  it('GET /jobs/criteria-template mengembalikan bobot awal FR-LOW-05 yang dapat langsung dipakai', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'template.low@example.com');
    const seeker = await seedTestUser(ctx.authRepo, 'template.seeker@example.com', 'seeker');
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);

    const res = await request(ctx.app)
      .get('/api/v1/jobs/criteria-template')
      .set('Cookie', auth.accessCookie);
    expect(res.status).toBe(200);
    expect(res.body.weights).toEqual({
      skill: 30,
      experience: 25,
      technical: 20,
      education: 10,
      special: 10,
      certification: 5,
    });
    expect(res.body.criteria).toHaveLength(6);
    expect(
      res.body.criteria.reduce(
        (sum: number, item: { weight: number }) => sum + item.weight,
        0,
      ),
    ).toBe(100);
    expect(res.body.criteria.every((item: { is_mandatory: boolean }) => typeof item.is_mandatory === 'boolean')).toBe(true);

    const forbidden = await request(ctx.app)
      .get('/api/v1/jobs/criteria-template')
      .set('Cookie', seekerAuth.accessCookie);
    expect(forbidden.status).toBe(403);
    const unauth = await request(ctx.app).get('/api/v1/jobs/criteria-template');
    expect(unauth.status).toBe(401);
  });

  it('PUT /jobs/{id}/criteria menyimpan bobot draf walau != 100, melaporkan total & is_valid, dan memvalidasi tiap indikator', async () => {
    const { auth } = await seedJobsEmployer(ctx, 'criteria.low@example.com');
    const jobRes = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ title: 'Backend Engineer', job_type: 'full_time', location: 'Jakarta' });
    const jobId = jobRes.body.id as string;

    const partial = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/criteria`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        criteria: [
          { type: 'skill', description: 'Keterampilan teknis', weight: 50, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman kerja', weight: 40, is_mandatory: false },
        ],
      });
    expect(partial.status).toBe(200);
    expect(partial.body.total_weight).toBe(90);
    expect(partial.body.is_valid).toBe(false);
    expect(partial.body.criteria).toHaveLength(2);
    expect(partial.body.criteria[0]).toMatchObject({
      type: 'skill',
      description: 'Keterampilan teknis',
      weight: 50,
      is_mandatory: true,
    });

    // Bobot awal FR-LOW-05: 30 + 25 + 20 + 10 + 10 + 5 = 100.
    const defaults = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/criteria`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        criteria: [
          { type: 'skill', description: 'Skill', weight: 30, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 25, is_mandatory: false },
          { type: 'technical', description: 'Teknis', weight: 20, is_mandatory: false },
          { type: 'education', description: 'Pendidikan', weight: 10, is_mandatory: false },
          { type: 'special', description: 'Khusus', weight: 10, is_mandatory: false },
          { type: 'certification', description: 'Sertifikasi', weight: 5, is_mandatory: false },
        ],
      });
    expect(defaults.status).toBe(200);
    expect(defaults.body.total_weight).toBe(100);
    expect(defaults.body.is_valid).toBe(true);
    expect(defaults.body.criteria).toHaveLength(6);
    expect(defaults.body.criteria.every((item: { id: string }) => typeof item.id === 'string')).toBe(true);

    // Total bobot lama sudah tergantikan.
    const detail = await request(ctx.app)
      .get(`/api/v1/jobs/${jobId}`)
      .set('Cookie', auth.accessCookie);
    expect(detail.body.criteria).toHaveLength(6);

    for (const invalid of [
      { criteria: [] },
      { criteria: [{ type: 'skill', description: 'X', weight: 101, is_mandatory: false }] },
      { criteria: [{ type: 'skill', description: 'X', weight: -1, is_mandatory: false }] },
      { criteria: [{ type: 'skill', description: 'X', weight: 33.333, is_mandatory: false }] },
      { criteria: [{ type: 'skill', description: '   ', weight: 10, is_mandatory: false }] },
      { criteria: [{ type: 'unknown', description: 'X', weight: 10, is_mandatory: false }] },
      { criteria: [{ type: 'skill', description: 'X', weight: 10 }] },
    ]) {
      const res = await request(ctx.app)
        .put(`/api/v1/jobs/${jobId}/criteria`)
        .set('Cookie', authed(auth))
        .set('X-CSRF-Token', auth.csrf)
        .send(invalid);
      expect(res.status).toBe(422);
    }

    // Data lama tetap utuh setelah kegagalan validasi.
    expect(ctx.jobsRepo.jobs[0].criteria).toHaveLength(6);
  });
});
