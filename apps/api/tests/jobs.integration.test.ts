import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../src/modules/auth/cookies.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';
import { createRecordingNotificationPort } from './helpers/in-memory-notifications.js';
import { RecordingTaskQueue } from './helpers/in-memory-jobs.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function setCookiesFrom(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function findCookie(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) throw new Error(`Cookie ${name} tidak ditemukan`);
  return cookieValue(found);
}

interface AuthCookies {
  access: string;
  csrf: string;
  authedCookie: string;
}

describe.skipIf(!databaseUrl)('T-LOW-01..03 & T-LOW-06 integrasi PostgreSQL lowongan', () => {
  const suffix = randomUUID().slice(0, 8);
  const uniqueTag = `Job${suffix}`;
  const emails = {
    employer1: `low.int.emp1.${suffix}@example.com`,
    employer2: `low.int.emp2.${suffix}@example.com`,
    seeker: `low.int.seeker.${suffix}@example.com`,
  };
  const password = 'Rahasia123';
  const createdSkillIds: string[] = [];
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user
      .deleteMany({ where: { email: { in: Object.values(emails) } } })
      .catch(() => undefined);
    if (createdSkillIds.length > 0) {
      await prisma.skill
        .deleteMany({ where: { id: { in: createdSkillIds } } })
        .catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it('alur draf → skills/criteria → publish → audit/task → pencarian publik FTS', async () => {
    if (!databaseUrl) return;

    prisma = createDatabaseClient({ connectionString: databaseUrl });
    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      FRONTEND_URL: 'https://app.bridge.id',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const taskQueue = new RecordingTaskQueue();
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      notificationService: createRecordingNotificationPort(),
      taskQueue,
    });

    const registered: Record<keyof typeof emails, string> = {} as Record<
      keyof typeof emails,
      string
    >;
    for (const key of ['employer1', 'employer2', 'seeker'] as const) {
      const role = key === 'seeker' ? 'seeker' : 'employer';
      const res = await request(app).post('/api/v1/auth/register').send({
        email: emails[key],
        password,
        role,
        consent: true,
      });
      expect(res.status).toBe(201);
      registered[key] = res.body.user.id as string;
    }

    const company1 = await prisma.company.update({
      where: { ownerUserId: registered.employer1 },
      data: { name: `PT Terverifikasi ${suffix}`, verificationStatus: 'verified' },
    });
    const company2 = await prisma.company.update({
      where: { ownerUserId: registered.employer2 },
      data: { name: `PT Pending ${suffix}`, verificationStatus: 'pending' },
    });

    const tsSkill = await prisma.skill.create({
      data: { name: `TypeScript ${suffix}`, category: 'Backend' },
    });
    const pgSkill = await prisma.skill.create({
      data: { name: `PostgreSQL ${suffix}`, category: 'Database' },
    });
    const nodeSkill = await prisma.skill.create({
      data: { name: `Node.js ${suffix}`, category: 'Backend' },
    });
    createdSkillIds.push(tsSkill.id, pgSkill.id, nodeSkill.id);

    const login = async (email: string): Promise<AuthCookies> => {
      const res = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(res.status).toBe(200);
      const cookies = setCookiesFrom(res);
      const rawAccess = findCookie(cookies, ACCESS_COOKIE);
      const csrf = findCookie(cookies, CSRF_COOKIE);
      return {
        access: `${ACCESS_COOKIE}=${rawAccess}`,
        csrf,
        authedCookie: `${ACCESS_COOKIE}=${rawAccess}; ${CSRF_COOKIE}=${csrf}`,
      };
    };
    const emp1 = await login(emails.employer1);
    const emp2 = await login(emails.employer2);
    const seeker = await login(emails.seeker);

    // ---------- T-LOW-02: CRUD draf ----------
    const createRes = await request(app)
      .post('/api/v1/jobs')
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        title: `Backend Engineer ${uniqueTag}`,
        responsibilities: 'Membangun REST API',
        qualifications: `Menguasai Node.js, TypeScript, dan PostgreSQL ${uniqueTag}`,
        location: 'Jakarta',
        is_remote: false,
        job_type: 'full_time',
        salary_min: 10000000,
        salary_max: 15000000,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body).toMatchObject({
      company_id: company1.id,
      title: `Backend Engineer ${uniqueTag}`,
      status: 'draft',
      skills: [],
      criteria: [],
    });
    const job1Id = createRes.body.id as string;
    expect(createRes.body).not.toHaveProperty('embedding');
    const dbJob1 = await prisma.job.findUniqueOrThrow({ where: { id: job1Id } });
    expect(dbJob1.companyId).toBe(company1.id);
    expect(dbJob1.status).toBe('draft');
    expect(dbJob1.updatedAt).toBeInstanceOf(Date);
    expect(dbJob1.publishedAt).toBeNull();

    const invalidSalary = await request(app)
      .post('/api/v1/jobs')
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        title: 'Gaji Terbalik',
        job_type: 'full_time',
        salary_min: 20000000,
        salary_max: 10000000,
      });
    expect(invalidSalary.status).toBe(422);

    const listEmp1 = await request(app).get('/api/v1/jobs').set('Cookie', emp1.access);
    expect(listEmp1.status).toBe(200);
    expect(listEmp1.body.data.map((item: { id: string }) => item.id)).toContain(job1Id);
    const listEmp2 = await request(app).get('/api/v1/jobs').set('Cookie', emp2.access);
    expect(listEmp2.body.data.map((item: { id: string }) => item.id)).not.toContain(job1Id);

    const updateRes = await request(app)
      .put(`/api/v1/jobs/${job1Id}`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        title: `Backend Engineer ${uniqueTag}`,
        responsibilities: 'Membangun dan memelihara REST API',
        qualifications: `Menguasai Node.js, TypeScript, dan PostgreSQL ${uniqueTag}`,
        location: 'Jakarta Selatan',
        is_remote: false,
        job_type: 'full_time',
        salary_min: 12000000,
        salary_max: 18000000,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.location).toBe('Jakarta Selatan');

    const crossPut = await request(app)
      .put(`/api/v1/jobs/${job1Id}`)
      .set('Cookie', emp2.authedCookie)
      .set('X-CSRF-Token', emp2.csrf)
      .send({ title: 'Ambil Alih', job_type: 'full_time' });
    expect(crossPut.status).toBe(403);

    // Skills & criteria via API tersimpan di tabel relasi.
    const skillsRes = await request(app)
      .put(`/api/v1/jobs/${job1Id}/skills`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        skills: [
          { skill_id: tsSkill.id, is_required: true, min_level: 4 },
          { skill_id: pgSkill.id, is_required: false, min_level: null },
        ],
      });
    expect(skillsRes.status).toBe(200);
    expect(skillsRes.body.skills).toHaveLength(2);
    expect(
      await prisma.jobSkill.count({ where: { jobId: job1Id } }),
    ).toBe(2);

    const partialCriteria = await request(app)
      .put(`/api/v1/jobs/${job1Id}/criteria`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        criteria: [
          { type: 'skill', description: 'Skill utama', weight: 50, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 40, is_mandatory: false },
        ],
      });
    expect(partialCriteria.status).toBe(200);
    expect(partialCriteria.body.total_weight).toBe(90);
    expect(partialCriteria.body.is_valid).toBe(false);
    const criteriaRows = await prisma.jobCriterion.findMany({ where: { jobId: job1Id } });
    expect(criteriaRows).toHaveLength(2);
    expect(criteriaRows.map((row) => Number(row.weight))).toEqual(
      expect.arrayContaining([50, 40]),
    );

    // ---------- T-LOW-03: AC-08 & AC-09 ----------
    const ac08 = await request(app)
      .post(`/api/v1/jobs/${job1Id}/publish`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf);
    expect(ac08.status).toBe(422);
    expect(ac08.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'WEIGHT_TOTAL_NOT_100' }),
      ]),
    );
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job1Id } })).status).toBe('draft');
    expect(taskQueue.enqueued).toHaveLength(0);

    // Employer2: perusahaan pending → AC-09.
    const emp2JobRes = await request(app)
      .post('/api/v1/jobs')
      .set('Cookie', emp2.authedCookie)
      .set('X-CSRF-Token', emp2.csrf)
      .send({
        title: `Frontend Designer ${uniqueTag}`,
        responsibilities: 'Merancang antarmuka',
        qualifications: `React dan TypeScript ${uniqueTag}`,
        location: 'Bandung',
        is_remote: true,
        job_type: 'contract',
        salary_min: 8000000,
        salary_max: 12000000,
      });
    expect(emp2JobRes.status).toBe(201);
    const job2Id = emp2JobRes.body.id as string;
    await request(app)
      .put(`/api/v1/jobs/${job2Id}/criteria`)
      .set('Cookie', emp2.authedCookie)
      .set('X-CSRF-Token', emp2.csrf)
      .send({
        criteria: [
          { type: 'skill', description: 'Skill', weight: 60, is_mandatory: true },
          { type: 'technical', description: 'Teknis', weight: 40, is_mandatory: false },
        ],
      })
      .expect(200);
    await request(app)
      .put(`/api/v1/jobs/${job2Id}/skills`)
      .set('Cookie', emp2.authedCookie)
      .set('X-CSRF-Token', emp2.csrf)
      .send({ skills: [{ skill_id: nodeSkill.id, is_required: true, min_level: 3 }] })
      .expect(200);

    const ac09 = await request(app)
      .post(`/api/v1/jobs/${job2Id}/publish`)
      .set('Cookie', emp2.authedCookie)
      .set('X-CSRF-Token', emp2.csrf);
    expect(ac09.status).toBe(422);
    expect(ac09.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'company.verification_status',
          code: 'COMPANY_NOT_VERIFIED',
        }),
      ]),
    );

    // Verifikasi company2 lalu publish sukses.
    await prisma.company.update({
      where: { id: company2.id },
      data: { verificationStatus: 'verified' },
    });
    const publish2 = await request(app)
      .post(`/api/v1/jobs/${job2Id}/publish`)
      .set('Cookie', emp2.authedCookie)
      .set('X-CSRF-Token', emp2.csrf)
      .set('X-Request-ID', 'req-int-publish-2');
    expect(publish2.status).toBe(200);
    expect(publish2.body).toEqual({
      id: job2Id,
      status: 'open',
      embedding_status: 'processing',
    });
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job2Id } })).status).toBe('open');
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job2Id } })).publishedAt).toBeInstanceOf(Date);
    expect(taskQueue.enqueued.map((task) => task.name)).toEqual([
      'embed_job',
      'assess_job_risk',
      'match',
    ]);
    expect(taskQueue.enqueued[0]).toMatchObject({
      payload: { jobId: job2Id },
      userId: registered.employer2,
      requestId: 'req-int-publish-2',
    });
    taskQueue.enqueued = [];

    // Perbaiki bobot lowongan1 ke 100 lalu publish sukses.
    const fullCriteria = await request(app)
      .put(`/api/v1/jobs/${job1Id}/criteria`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        criteria: [
          { type: 'skill', description: 'Skill utama', weight: 60, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 40, is_mandatory: false },
        ],
      });
    expect(fullCriteria.status).toBe(200);
    expect(fullCriteria.body.total_weight).toBe(100);
    expect(fullCriteria.body.is_valid).toBe(true);

    const publish1 = await request(app)
      .post(`/api/v1/jobs/${job1Id}/publish`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .set('X-Request-ID', 'req-int-publish-1');
    expect(publish1.status).toBe(200);
    expect(publish1.body).toEqual({
      id: job1Id,
      status: 'open',
      embedding_status: 'processing',
    });
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job1Id } })).publishedAt).toBeInstanceOf(Date);

    const publishAudit = await prisma.auditLog.findMany({
      where: { action: 'job.published', entityId: job1Id },
    });
    expect(publishAudit).toHaveLength(1);
    expect(publishAudit[0]).toMatchObject({
      userId: registered.employer1,
      entity: 'jobs',
      metadata: { status_from: 'draft', status_to: 'open' },
    });
    expect(JSON.stringify(publishAudit)).not.toContain(emails.employer1);

    expect(taskQueue.enqueued.map((task) => task.name)).toEqual([
      'embed_job',
      'assess_job_risk',
      'match',
    ]);
    expect(taskQueue.enqueued[2]).toMatchObject({
      name: 'match',
      payload: { jobId: job1Id, trigger: 'job_published' },
    });
    taskQueue.enqueued = [];

    const publishAgain = await request(app)
      .post(`/api/v1/jobs/${job1Id}/publish`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf);
    expect(publishAgain.status).toBe(409);

    // Perubahan kriteria pada lowongan open → audit + match hr_request.
    const openCriteria = await request(app)
      .put(`/api/v1/jobs/${job1Id}/criteria`)
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .set('X-Request-ID', 'req-int-criteria-open')
      .send({
        criteria: [
          { type: 'skill', description: 'Skill utama', weight: 70, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman', weight: 30, is_mandatory: false },
        ],
      });
    expect(openCriteria.status).toBe(200);
    const criteriaAudit = await prisma.auditLog.findMany({
      where: { action: 'job.criteria_changed', entityId: job1Id },
    });
    expect(criteriaAudit).toHaveLength(1);
    expect(criteriaAudit[0]).toMatchObject({
      userId: registered.employer1,
      entity: 'jobs',
      metadata: { old_total_weight: 100, new_total_weight: 100, criteria_count: 2 },
    });
    expect(taskQueue.enqueued).toHaveLength(1);
    expect(taskQueue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: { jobId: job1Id, trigger: 'hr_request' },
    });

    // Buat draf & closed untuk memastikan pencarian publik hanya open.
    const draftJobRes = await request(app)
      .post('/api/v1/jobs')
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        title: `Draft Tersembunyi ${uniqueTag}`,
        qualifications: `Rahasia ${uniqueTag}`,
        location: 'Jakarta',
        job_type: 'full_time',
      });
    expect(draftJobRes.status).toBe(201);
    const draftJobId = draftJobRes.body.id as string;
    const closedJobRes = await request(app)
      .post('/api/v1/jobs')
      .set('Cookie', emp1.authedCookie)
      .set('X-CSRF-Token', emp1.csrf)
      .send({
        title: `Closed Tersembunyi ${uniqueTag}`,
        qualifications: `Ditutup ${uniqueTag}`,
        location: 'Jakarta',
        job_type: 'full_time',
      });
    expect(closedJobRes.status).toBe(201);
    const closedJobId = closedJobRes.body.id as string;
    await prisma.job.update({ where: { id: closedJobId }, data: { status: 'closed' } });

    // ---------- T-LOW-06: pencarian publik FTS + filter ----------
    // FTS/ILIKE hanya menemukan 2 lowongan open kita, bukan draft/closed.
    const byUnique = await request(app).get(
      `/api/v1/public/jobs?q=${encodeURIComponent(uniqueTag)}`,
    );
    expect(byUnique.status).toBe(200);
    expect(byUnique.body.meta.total).toBe(2);
    expect(byUnique.body.data.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([job1Id, job2Id]),
    );
    for (const item of byUnique.body.data) {
      expect(item.status).toBe('open');
      expect(item).not.toHaveProperty('embedding');
    }

    const byKeyword = await request(app).get('/api/v1/public/jobs?q=PostgreSQL');
    expect(byKeyword.status).toBe(200);
    expect(byKeyword.body.data.map((item: { id: string }) => item.id)).toContain(job1Id);
    expect(byKeyword.body.data.map((item: { id: string }) => item.id)).not.toContain(draftJobId);
    expect(byKeyword.body.data.map((item: { id: string }) => item.id)).not.toContain(closedJobId);

    const combinedFilter = await request(app).get(
      `/api/v1/public/jobs?q=${encodeURIComponent(uniqueTag)}&location=jakarta&job_type=full_time&is_remote=false&salary_min=13000000&salary_max=16000000`,
    );
    expect(combinedFilter.status).toBe(200);
    expect(combinedFilter.body.meta.total).toBe(1);
    expect(combinedFilter.body.data[0].id).toBe(job1Id);

    const remoteFilter = await request(app).get(
      `/api/v1/public/jobs?q=${encodeURIComponent(uniqueTag)}&job_type=contract&is_remote=true&salary_max=9000000`,
    );
    expect(remoteFilter.status).toBe(200);
    expect(remoteFilter.body.data.map((item: { id: string }) => item.id)).toEqual([job2Id]);

    const paged = await request(app).get(
      `/api/v1/public/jobs?q=${encodeURIComponent(uniqueTag)}&page=1&limit=1`,
    );
    expect(paged.status).toBe(200);
    expect(paged.body.meta).toEqual({ page: 1, limit: 1, total: 2 });
    expect(paged.body.data).toHaveLength(1);
    const paged2 = await request(app).get(
      `/api/v1/public/jobs?q=${encodeURIComponent(uniqueTag)}&page=2&limit=1`,
    );
    expect(paged2.body.data).toHaveLength(1);
    expect(paged2.body.data[0].id).not.toBe(paged.body.data[0].id);

    const badQuery = await request(app).get('/api/v1/public/jobs?limit=100');
    expect(badQuery.status).toBe(422);

    // Detail publik: hanya open, lengkap skills/criteria, tanpa embedding.
    const detail = await request(app).get(`/api/v1/public/jobs/${job1Id}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      id: job1Id,
      title: `Backend Engineer ${uniqueTag}`,
      location: 'Jakarta Selatan',
      status: 'open',
    });
    expect(detail.body).not.toHaveProperty('embedding');
    expect(detail.body.skills).toHaveLength(2);
    expect(detail.body.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          skill_id: tsSkill.id,
          name: `TypeScript ${suffix}`,
          is_required: true,
          min_level: 4,
        }),
        expect.objectContaining({
          skill_id: pgSkill.id,
          name: `PostgreSQL ${suffix}`,
          is_required: false,
          min_level: null,
        }),
      ]),
    );
    expect(detail.body.criteria).toHaveLength(2);
    expect(detail.body.criteria).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'skill', weight: 70, is_mandatory: true }),
        expect.objectContaining({ type: 'experience', weight: 30, is_mandatory: false }),
      ]),
    );

    for (const hiddenId of [draftJobId, closedJobId, '00000000-0000-4000-8000-000000000000']) {
      const hidden = await request(app).get(`/api/v1/public/jobs/${hiddenId}`);
      expect(hidden.status).toBe(404);
    }

    // Seeker tidak boleh memakai endpoint manajemen lowongan.
    const seekerForbidden = await request(app)
      .get('/api/v1/jobs')
      .set('Cookie', seeker.access);
    expect(seekerForbidden.status).toBe(403);
  });
});
