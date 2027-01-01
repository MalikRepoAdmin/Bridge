import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createJobsTestContext,
  seedJobsEmployer,
  type JobsTestContext,
} from './helpers/in-memory-jobs.js';

describe('T-LOW-06 pencarian lowongan publik (FTS + filter) & detail (FR-LOW-12)', () => {
  let ctx: JobsTestContext;
  let openBackendId: string;
  let openFrontendId: string;
  let openDataId: string;
  let draftId: string;
  let closedId: string;

  beforeEach(async () => {
    ctx = createJobsTestContext();
    const { auth } = await seedJobsEmployer(ctx, 'search.emp@example.com');
    const create = async (payload: Record<string, unknown>) => {
      const res = await request(ctx.app)
        .post('/api/v1/jobs')
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send(payload);
      expect(res.status).toBe(201);
      return res.body.id as string;
    };

    openBackendId = await create({
      title: 'Backend Engineer',
      responsibilities: 'Membangun REST API',
      qualifications: 'Menguasai Node.js, TypeScript, dan PostgreSQL',
      location: 'Jakarta',
      is_remote: false,
      job_type: 'full_time',
      salary_min: 10000000,
      salary_max: 15000000,
    });
    openFrontendId = await create({
      title: 'Frontend Designer',
      qualifications: 'Berpengalaman dengan React dan TypeScript',
      location: 'Bandung',
      is_remote: true,
      job_type: 'contract',
      salary_min: 8000000,
      salary_max: 12000000,
    });
    openDataId = await create({
      title: 'Data Analyst',
      responsibilities: 'Menganalisis data bisnis',
      qualifications: 'Menguasai SQL dan Python',
      location: 'Jakarta',
      is_remote: false,
      job_type: 'full_time',
      salary_min: null,
      salary_max: null,
    });
    draftId = await create({
      title: 'Backend Intern',
      qualifications: 'Node.js dasar',
      location: 'Jakarta',
      is_remote: true,
      job_type: 'internship',
      salary_min: 2000000,
      salary_max: 3000000,
    });
    closedId = await create({
      title: 'Backend Lead',
      qualifications: 'PostgreSQL lanjutan',
      location: 'Jakarta',
      is_remote: false,
      job_type: 'full_time',
      salary_min: 20000000,
      salary_max: 30000000,
    });
    ctx.jobsRepo.setJobStatus(openBackendId, 'open');
    ctx.jobsRepo.setJobStatus(openFrontendId, 'open');
    ctx.jobsRepo.setJobStatus(openDataId, 'open');
    ctx.jobsRepo.setJobStatus(closedId, 'closed');

    // Lampirkan skills & criteria pada lowongan backend untuk detail.
    const backendJob = ctx.jobsRepo.jobs.find((j) => j.id === openBackendId)!;
    backendJob.skills = [
      { skillId: ctx.jobsRepo.skills[0].id, isRequired: true, minLevel: 4 },
      { skillId: ctx.jobsRepo.skills[1].id, isRequired: false, minLevel: null },
    ];
    backendJob.criteria = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        type: 'skill',
        description: 'Keterampilan teknis',
        weight: 100,
        isMandatory: true,
      },
    ];
  });

  it('hanya menampilkan lowongan open, mendukung filter q/lokasi/job_type/gaji/remote, dan paginasi', async () => {
    const all = await request(ctx.app).get('/api/v1/public/jobs');
    expect(all.status).toBe(200);
    expect(all.body.meta).toEqual({ page: 1, limit: 20, total: 3 });
    const ids = (all.body.data as Array<{ id: string }>).map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining([openBackendId, openFrontendId, openDataId]));
    expect(ids).not.toContain(draftId);
    expect(ids).not.toContain(closedId);
    for (const item of all.body.data) {
      expect(item.status).toBe('open');
      expect(item).not.toHaveProperty('embedding');
    }

    // q case-insensitive judul/kualifikasi.
    const qBackend = await request(ctx.app).get('/api/v1/public/jobs?q=backend');
    expect(qBackend.status).toBe(200);
    expect(qBackend.body.meta.total).toBe(1);
    expect(qBackend.body.data[0].id).toBe(openBackendId);

    const qPostgres = await request(ctx.app).get('/api/v1/public/jobs?q=POSTGRESQL');
    expect(qPostgres.body.data.map((item: { id: string }) => item.id)).toEqual([openBackendId]);

    const qReact = await request(ctx.app).get('/api/v1/public/jobs?q=react');
    expect(qReact.body.data.map((item: { id: string }) => item.id)).toEqual([openFrontendId]);

    // Filter lokasi, tipe pekerjaan, remote.
    const location = await request(ctx.app).get('/api/v1/public/jobs?location=jakarta');
    expect(location.body.meta.total).toBe(2);
    expect(location.body.data.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([openBackendId, openDataId]),
    );
    const jobType = await request(ctx.app).get('/api/v1/public/jobs?job_type=contract');
    expect(jobType.body.data.map((item: { id: string }) => item.id)).toEqual([openFrontendId]);
    const remote = await request(ctx.app).get('/api/v1/public/jobs?is_remote=true');
    expect(remote.body.data.map((item: { id: string }) => item.id)).toEqual([openFrontendId]);
    const onsite = await request(ctx.app).get('/api/v1/public/jobs?is_remote=false');
    expect(onsite.body.meta.total).toBe(2);
    expect(onsite.body.data.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([openBackendId, openDataId]),
    );

    // Overlap rentang gaji; lowongan tanpa gaji (rahasia) tersaring keluar.
    const minSalary = await request(ctx.app).get('/api/v1/public/jobs?salary_min=11000000');
    expect(minSalary.body.data.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([openBackendId, openFrontendId]),
    );
    expect(minSalary.body.meta.total).toBe(2);
    const maxSalary = await request(ctx.app).get('/api/v1/public/jobs?salary_max=9000000');
    expect(maxSalary.body.data.map((item: { id: string }) => item.id)).toEqual([openFrontendId]);
    const overlap = await request(ctx.app).get(
      '/api/v1/public/jobs?salary_min=11000000&salary_max=14000000',
    );
    expect(overlap.body.data.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([openBackendId, openFrontendId]),
    );
    expect(overlap.body.meta.total).toBe(2);

    // Kombinasi filter.
    const combined = await request(ctx.app).get(
      '/api/v1/public/jobs?q=engineer&location=jakarta&job_type=full_time&is_remote=false',
    );
    expect(combined.body.meta.total).toBe(1);
    expect(combined.body.data[0].id).toBe(openBackendId);

    // Paginasi.
    const page1 = await request(ctx.app).get('/api/v1/public/jobs?page=1&limit=2');
    expect(page1.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
    expect(page1.body.data).toHaveLength(2);
    const page2 = await request(ctx.app).get('/api/v1/public/jobs?page=2&limit=2');
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(page2.body.data).toHaveLength(1);

    // Validasi query.
    for (const query of [
      'limit=51',
      'job_type=remote',
      'salary_min=-1',
      'salary_min=20000000&salary_max=10000000',
      'is_remote=mungkin',
      'page=0',
    ]) {
      const res = await request(ctx.app).get(`/api/v1/public/jobs?${query}`);
      expect(res.status).toBe(422);
    }
  });

  it('GET /public/jobs/{id} hanya untuk lowongan open, lengkap dengan skills & criteria tanpa embedding', async () => {
    const detail = await request(ctx.app).get(`/api/v1/public/jobs/${openBackendId}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      id: openBackendId,
      company_name: 'PT Maju Jaya',
      company_verified: true,
      company_logo_url: null,
      title: 'Backend Engineer',
      location: 'Jakarta',
      is_remote: false,
      job_type: 'full_time',
      salary_min: 10000000,
      salary_max: 15000000,
      status: 'open',
    });
    expect(detail.body).not.toHaveProperty('embedding');
    expect(detail.body.skills).toHaveLength(2);
    expect(detail.body.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ is_required: true, min_level: 4 }),
        expect.objectContaining({ is_required: false, min_level: null }),
      ]),
    );
    expect(detail.body.criteria).toHaveLength(1);
    expect(detail.body.criteria[0]).toMatchObject({
      type: 'skill',
      description: 'Keterampilan teknis',
      weight: 100,
      is_mandatory: true,
    });

    for (const hiddenId of [draftId, closedId, '00000000-0000-4000-8000-000000000000']) {
      const res = await request(ctx.app).get(`/api/v1/public/jobs/${hiddenId}`);
      expect(res.status).toBe(404);
    }
    const invalidId = await request(ctx.app).get('/api/v1/public/jobs/bukan-uuid');
    expect(invalidId.status).toBe(422);
  });
});
