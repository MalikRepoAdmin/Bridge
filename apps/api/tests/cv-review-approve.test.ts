import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { CvExtractionData } from '@bridge/core/cv';
import {
  createCvTestContext,
  seedCvEmployer,
  seedCvSeeker,
  type CvTestContext,
} from './helpers/in-memory-cv.js';

const VALID_PARSED: CvExtractionData = {
  education: [
    {
      institution: 'Universitas Indonesia',
      degree: 's1',
      major: 'Ilmu Komputer',
      start_date: '2016-09-01',
      end_date: '2020-08-01',
    },
  ],
  experience: [
    {
      company_name: 'PT Teknologi',
      position: 'Backend Engineer',
      description: 'Membangun API Node.js',
      start_date: '2020-09-01',
      end_date: null,
    },
  ],
  skills: [
    { name: 'TypeScript', level: 4, years: 3 },
    { name: 'Docker', level: 3, years: 2 },
  ],
  certifications: [
    {
      name: 'AWS Certified',
      issuer: 'Amazon',
      issued_date: '2022-01-01',
      expiry_date: '2025-01-01',
    },
  ],
};

async function seedCvForUser(
  ctx: CvTestContext,
  userId: string,
  overrides: {
    source?: 'upload' | 'builder';
    parseStatus?: 'pending' | 'processing' | 'success' | 'failed';
    parsedData?: unknown;
    fileUrl?: string | null;
    deletedAt?: Date;
    createdAt?: Date;
  } = {},
) {
  const seekerId = await ctx.cvRepo.ensureSeekerProfileId(userId);
  const created = await ctx.cvRepo.createCv({
    seekerId,
    source: overrides.source ?? 'upload',
    parseStatus: overrides.parseStatus ?? 'success',
    createdAt: overrides.createdAt ?? ctx.clock,
  });
  if (overrides.parsedData !== undefined) {
    await ctx.cvRepo.saveParsedData(created.id, overrides.parsedData);
  }
  if (overrides.fileUrl) {
    await ctx.cvRepo.updateFileUrl(created.id, overrides.fileUrl);
  }
  if (overrides.deletedAt) {
    await ctx.cvRepo.softDeleteCv(created.id, overrides.deletedAt);
  }
  return (await ctx.cvRepo.findCvById(created.id))!;
}

describe('T-CV-04 API tinjau & approve CV', () => {
  let ctx: CvTestContext;

  beforeEach(() => {
    ctx = createCvTestContext();
  });

  it('GET /cvs/{id}/review menampilkan parsed_data, source_text, dan empty_fields tanpa mengubah profil (AC-05)', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.review@example.com');
    const fileKey = 'cloudinary/raw/private/pdf/bridge/cvs/cv-review/random';
    ctx.cvStorage.files.set(
      fileKey,
      Buffer.from(
        '%PDF-1.4\nBT /F1 12 Tf 72 720 Td (Isi asli CV Budi) Tj ET\n%%EOF',
        'latin1',
      ),
    );
    const parsed: CvExtractionData = {
      education: [
        {
          institution: 'Universitas Contoh',
          degree: 's1',
          major: null,
          start_date: '2018-09-01',
          end_date: '2022-08-01',
        },
      ],
      experience: [
        {
          company_name: 'PT Contoh',
          position: 'Engineer',
          description: null,
          start_date: null,
          end_date: null,
        },
      ],
      skills: [{ name: 'TypeScript', level: null, years: null }],
      certifications: [],
    };
    const cv = await seedCvForUser(ctx, seeker.user.id, {
      parsedData: parsed,
      fileUrl: fileKey,
    });

    const res = await request(ctx.app)
      .get(`/api/v1/cvs/${cv.id}/review`)
      .set('Cookie', seeker.auth.accessCookie);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      cv_id: cv.id,
      parse_status: 'success',
      parsed_data: parsed,
      source_text: expect.stringContaining('Isi asli CV Budi'),
      empty_fields: expect.arrayContaining([
        'education[0].major',
        'experience[0].start_date',
        'skills[0].level',
      ]),
    });

    // Profil belum berubah sebelum approve (AC-05).
    const profile = ctx.profilesRepo.seekerProfiles.find(
      (item) => item.userId === seeker.user.id,
    );
    expect(profile).toBeTruthy();
    expect(ctx.profilesRepo.educations.filter((e) => e.seekerId === profile!.id)).toHaveLength(0);
    expect(ctx.profilesRepo.experiences.filter((e) => e.seekerId === profile!.id)).toHaveLength(0);
    expect(ctx.profilesRepo.seekerSkills.filter((s) => s.seekerId === profile!.id)).toHaveLength(0);
  });

  it('GET review membedakan 403/404/409/422 untuk kepemilikan, status, dan UUID', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.review.auth@example.com');
    const other = await seedCvSeeker(ctx, 'cv.review.other@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.review.hr@example.com');
    const pending = await seedCvForUser(ctx, seeker.user.id, {
      parseStatus: 'pending',
      parsedData: null,
    });
    const deleted = await seedCvForUser(ctx, seeker.user.id, {
      deletedAt: ctx.clock,
    });

    const pendingRes = await request(ctx.app)
      .get(`/api/v1/cvs/${pending.id}/review`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(pendingRes.status).toBe(409);
    expect(pendingRes.body.error.code).toBe('CONFLICT');
    expect(pendingRes.body.error.details[0]).toMatchObject({
      field: 'parse_status',
      code: 'CV_NOT_READY',
    });

    const otherRes = await request(ctx.app)
      .get(`/api/v1/cvs/${pending.id}/review`)
      .set('Cookie', other.auth.accessCookie);
    expect(otherRes.status).toBe(403);

    const employerRes = await request(ctx.app)
      .get(`/api/v1/cvs/${pending.id}/review`)
      .set('Cookie', employer.auth.accessCookie);
    expect(employerRes.status).toBe(403);

    const deletedRes = await request(ctx.app)
      .get(`/api/v1/cvs/${deleted.id}/review`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(deletedRes.status).toBe(404);

    const missingRes = await request(ctx.app)
      .get('/api/v1/cvs/00000000-0000-4000-8000-000000000000/review')
      .set('Cookie', seeker.auth.accessCookie);
    expect(missingRes.status).toBe(404);

    const invalidRes = await request(ctx.app)
      .get('/api/v1/cvs/bukan-uuid/review')
      .set('Cookie', seeker.auth.accessCookie);
    expect(invalidRes.status).toBe(422);
  });

  it('PUT /cvs/{id}/review menyimpan koreksi tanpa menyentuh profil dan memvalidasi skema', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.review.put@example.com');
    const cv = await seedCvForUser(ctx, seeker.user.id, {
      parsedData: {
        ...VALID_PARSED,
        education: [
          {
            institution: 'Universitas Contoh',
            degree: null,
            major: null,
            start_date: null,
            end_date: null,
          },
        ],
      },
    });

    const res = await request(ctx.app)
      .put(`/api/v1/cvs/${cv.id}/review`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ parsed_data: VALID_PARSED });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      cv_id: cv.id,
      parse_status: 'success',
      parsed_data: VALID_PARSED,
    });
    expect(res.body.empty_fields).not.toContain('education[0].degree');
    expect((await ctx.cvRepo.findCvById(cv.id))?.parsedData).toEqual(VALID_PARSED);

    const profile = ctx.profilesRepo.seekerProfiles.find(
      (item) => item.userId === seeker.user.id,
    )!;
    expect(ctx.profilesRepo.educations.filter((e) => e.seekerId === profile.id)).toHaveLength(0);
    expect(ctx.profilesRepo.experiences.filter((e) => e.seekerId === profile.id)).toHaveLength(0);

    const invalid = await request(ctx.app)
      .put(`/api/v1/cvs/${cv.id}/review`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        parsed_data: {
          ...VALID_PARSED,
          education: [
            {
              institution: 'Universitas Contoh',
              degree: 'jenjang-salah',
              major: null,
              start_date: null,
              end_date: null,
            },
          ],
        },
      });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalid.body.error.details[0].field).toContain('parsed_data.education.0.degree');

    const missingData = await request(ctx.app)
      .put(`/api/v1/cvs/${cv.id}/review`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({});
    expect(missingData.status).toBe(422);

    const pending = await seedCvForUser(ctx, seeker.user.id, {
      parseStatus: 'pending',
      parsedData: null,
    });
    const pendingPut = await request(ctx.app)
      .put(`/api/v1/cvs/${pending.id}/review`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ parsed_data: VALID_PARSED });
    expect(pendingPut.status).toBe(409);
  });

  it('POST /cvs/{id}/approve memvalidasi kelengkapan sebelum merge dan menolak status non-success', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.approve.validate@example.com');
    const other = await seedCvSeeker(ctx, 'cv.approve.other@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.approve.hr@example.com');

    const pending = await seedCvForUser(ctx, seeker.user.id, {
      parseStatus: 'pending',
      parsedData: null,
    });
    const pendingRes = await request(ctx.app)
      .post(`/api/v1/cvs/${pending.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(pendingRes.status).toBe(409);
    expect(pendingRes.body.error.details[0].code).toBe('CV_NOT_READY');

    const missingStart = await seedCvForUser(ctx, seeker.user.id, {
      parsedData: {
        ...VALID_PARSED,
        experience: [
          {
            company_name: 'PT Teknologi',
            position: 'Backend Engineer',
            description: null,
            start_date: null,
            end_date: null,
          },
        ],
      },
    });
    const startRes = await request(ctx.app)
      .post(`/api/v1/cvs/${missingStart.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(startRes.status).toBe(422);
    expect(startRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(startRes.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'experience[0].start_date',
          code: 'start_date_required',
        }),
      ]),
    );

    const missingDegree = await seedCvForUser(ctx, seeker.user.id, {
      parsedData: {
        ...VALID_PARSED,
        education: [
          {
            institution: 'Universitas Contoh',
            degree: null,
            major: null,
            start_date: null,
            end_date: null,
          },
        ],
      },
    });
    const degreeRes = await request(ctx.app)
      .post(`/api/v1/cvs/${missingDegree.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(degreeRes.status).toBe(422);
    expect(degreeRes.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'education[0].degree', code: 'degree_required' }),
      ]),
    );
    expect(ctx.taskQueue.enqueued).toHaveLength(0);

    const otherRes = await request(ctx.app)
      .post(`/api/v1/cvs/${missingStart.id}/approve`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(otherRes.status).toBe(403);

    const employerRes = await request(ctx.app)
      .post(`/api/v1/cvs/${missingStart.id}/approve`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf);
    expect(employerRes.status).toBe(403);
  });

  it('POST /cvs/{id}/approve menggabungkan field terpilih ke profil, memicu embed_cv & classify_claims, dan idempoten', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.approve.ok@example.com');
    await ctx.profilesService.updateSeekerProfile(seeker.user.id, {
      full_name: 'Budi Santoso',
      headline: 'Headline Awal',
      location: 'Jakarta',
    });

    // Data lama di profil harus dipertahankan; entri yang cocok diperbarui.
    await ctx.profilesService.createEducation(seeker.user.id, {
      institution: 'Universitas Indonesia',
      degree: 's1',
      major: null,
      start_date: '2016-09-01',
      end_date: null,
    });
    await ctx.profilesService.createExperience(seeker.user.id, {
      company_name: 'PT Teknologi',
      position: 'Backend Engineer',
      description: 'Deskripsi lama',
      start_date: '2020-09-01',
      end_date: null,
    });
    await ctx.profilesService.createCertification(seeker.user.id, {
      name: 'Sertifikasi Lama',
      issuer: 'Lembaga',
      issued_date: '2021-01-01',
      expiry_date: null,
    });
    const tsSkill = await ctx.profilesService.adminCreateSkill({
      name: 'TypeScript',
      category: 'Programming',
    });
    const goSkill = await ctx.profilesService.adminCreateSkill({
      name: 'Go',
      category: 'Programming',
    });
    await ctx.profilesService.replaceMySkills(seeker.user.id, {
      skills: [
        { skill_id: tsSkill.id, level: 2, years: 1 },
        { skill_id: goSkill.id, level: 3, years: 2 },
      ],
    });

    const cv = await seedCvForUser(ctx, seeker.user.id, { parsedData: VALID_PARSED });

    const res = await request(ctx.app)
      .post(`/api/v1/cvs/${cv.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .set('X-Request-ID', 'req-cv-approve-1');

    expect(res.status).toBe(202);
    expect(Object.keys(res.body)).toEqual(['task_id']);
    const taskId = res.body.task_id as string;

    expect(ctx.taskQueue.enqueued).toHaveLength(2);
    const embedTask = ctx.taskQueue.enqueued.find((task) => task.name === 'embed_cv')!;
    const claimsTask = ctx.taskQueue.enqueued.find(
      (task) => task.name === 'classify_claims',
    )!;
    expect(embedTask).toMatchObject({
      name: 'embed_cv',
      payload: { cvId: cv.id, cvVersion: expect.any(String) },
      userId: seeker.user.id,
      role: 'seeker',
      requestId: 'req-cv-approve-1',
    });
    expect(embedTask.idempotencyKey).toContain(`embed_cv_${cv.id}_`);
    expect(claimsTask).toMatchObject({
      name: 'classify_claims',
      payload: { cvId: cv.id, cvVersion: embedTask.payload.cvVersion },
      userId: seeker.user.id,
      role: 'seeker',
      requestId: 'req-cv-approve-1',
    });
    expect(claimsTask.idempotencyKey).toContain(`classify_claims_${cv.id}_`);
    expect(await ctx.taskQueue.getTask(taskId)).toMatchObject({
      taskId,
      status: 'pending',
      owner: { userId: seeker.user.id, role: 'seeker' },
    });

    // Profil dasar tidak ditimpa oleh field yang tidak ada di CV.
    const profileRes = await ctx.profilesService.getSeekerProfile(seeker.user.id);
    expect(profileRes).toMatchObject({
      full_name: 'Budi Santoso',
      headline: 'Headline Awal',
      location: 'Jakarta',
    });

    const educations = await ctx.profilesService.listEducations(seeker.user.id);
    expect(educations.data).toHaveLength(1);
    expect(educations.data[0]).toMatchObject({
      institution: 'Universitas Indonesia',
      degree: 's1',
      major: 'Ilmu Komputer',
      start_date: '2016-09-01',
      end_date: '2020-08-01',
    });

    const experiences = await ctx.profilesService.listExperiences(seeker.user.id);
    expect(experiences.data).toHaveLength(1);
    expect(experiences.data[0]).toMatchObject({
      company_name: 'PT Teknologi',
      position: 'Backend Engineer',
      description: 'Membangun API Node.js',
      start_date: '2020-09-01',
      end_date: null,
    });

    const certifications = await ctx.profilesService.listCertifications(seeker.user.id);
    expect(certifications.data).toHaveLength(2);
    expect(certifications.data.map((item) => item.name)).toEqual(
      expect.arrayContaining(['Sertifikasi Lama', 'AWS Certified']),
    );

    const profileSkills = ctx.profilesRepo.seekerSkills.filter(
      (row) => row.seekerId === profileRes.id,
    );
    expect(profileSkills).toHaveLength(3);
    expect(profileSkills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ skillName: 'Go', level: 3, years: 2 }),
        expect.objectContaining({ skillName: 'TypeScript', level: 4, years: 3 }),
        expect.objectContaining({ skillName: 'Docker', level: 3, years: 2 }),
      ]),
    );
    expect(
      ctx.profilesRepo.skills.some(
        (skill) => skill.name.toLowerCase() === 'docker',
      ),
    ).toBe(true);

    // Approve ulang tidak menghasilkan duplikat di profil (idempoten).
    const again = await request(ctx.app)
      .post(`/api/v1/cvs/${cv.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(again.status).toBe(202);
    expect((await ctx.profilesService.listEducations(seeker.user.id)).data).toHaveLength(1);
    expect((await ctx.profilesService.listExperiences(seeker.user.id)).data).toHaveLength(1);
    expect((await ctx.profilesService.listCertifications(seeker.user.id)).data).toHaveLength(2);
    expect(
      ctx.profilesRepo.seekerSkills.filter((row) => row.seekerId === profileRes.id),
    ).toHaveLength(3);
  });

  it('approve mengembalikan 503 bila antrean gagal', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.approve.queuefail@example.com');
    const cv = await seedCvForUser(ctx, seeker.user.id, { parsedData: VALID_PARSED });
    ctx.taskQueue.failNext = true;

    const res = await request(ctx.app)
      .post(`/api/v1/cvs/${cv.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.details[0]).toMatchObject({
      field: 'task',
      code: 'queue_unavailable',
    });
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
  });
});

describe('T-CV-06 API CV builder & ekspor PDF', () => {
  let ctx: CvTestContext;

  beforeEach(() => {
    ctx = createCvTestContext();
  });

  it('POST /cvs/builder membuat baris builder pending dan enqueue build_cv', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.builder@example.com');
    const res = await request(ctx.app)
      .post('/api/v1/cvs/builder')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .set('X-Request-ID', 'req-builder-1')
      .send({ target_role: 'Backend Engineer' });

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      task_id: expect.any(String),
      cv_id: expect.any(String),
    });
    const cvId = res.body.cv_id as string;
    const profile = ctx.profilesRepo.seekerProfiles.find(
      (item) => item.userId === seeker.user.id,
    )!;
    expect(ctx.cvRepo.cvs).toHaveLength(1);
    expect(ctx.cvRepo.cvs[0]).toMatchObject({
      id: cvId,
      seekerId: profile.id,
      source: 'builder',
      parseStatus: 'pending',
      fileUrl: null,
    });
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'build_cv',
      payload: { cvId, profileId: profile.id },
      userId: seeker.user.id,
      role: 'seeker',
      requestId: 'req-builder-1',
      idempotencyKey: `build_cv_${cvId}`,
    });
  });

  it('POST /cvs/builder tanpa body, menolak body tidak valid/role lain, dan membersihkan baris bila antrean gagal', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.builder2@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.builder.hr@example.com');

    const noBody = await request(ctx.app)
      .post('/api/v1/cvs/builder')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(noBody.status).toBe(202);

    const invalid = await request(ctx.app)
      .post('/api/v1/cvs/builder')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ target_role: 123 });
    expect(invalid.status).toBe(422);

    const extra = await request(ctx.app)
      .post('/api/v1/cvs/builder')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ target_role: 'Backend', extra: 'x' });
    expect(extra.status).toBe(422);

    const employerRes = await request(ctx.app)
      .post('/api/v1/cvs/builder')
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf);
    expect(employerRes.status).toBe(403);

    ctx.taskQueue.failNext = true;
    const failQueue = await request(ctx.app)
      .post('/api/v1/cvs/builder')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(failQueue.status).toBe(503);
    expect(failQueue.body.error.details[0]).toMatchObject({
      field: 'task',
      code: 'queue_unavailable',
    });
    expect(ctx.cvRepo.cvs).toHaveLength(1);
  });

  it('POST /cvs/{id}/export-pdf mengunggah PDF dan mengembalikan signed URL untuk CV builder', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.export@example.com');
    const builder = await seedCvForUser(ctx, seeker.user.id, {
      source: 'builder',
      parseStatus: 'success',
      parsedData: VALID_PARSED,
      fileUrl: null,
    });

    const res = await request(ctx.app)
      .post(`/api/v1/cvs/${builder.id}/export-pdf`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);

    expect(res.status).toBe(200);
    expect(res.body.url).toContain('https://signed.bridge.test/');
    expect(res.body.expires_at).toBe('2026-12-29T12:05:00.000Z');

    expect(ctx.cvStorage.uploads).toHaveLength(1);
    const uploaded = ctx.cvStorage.uploads[0]!;
    expect(uploaded.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(uploaded.meta).toMatchObject({
      cvId: builder.id,
      extension: 'pdf',
      mimeType: 'application/pdf',
    });
    const updated = await ctx.cvRepo.findCvById(builder.id);
    expect(updated?.fileUrl).toBe(uploaded.file.key);
    expect(res.body.url).toContain(encodeURIComponent(uploaded.file.key));
  });

  it('mendukung draf keluaran CV builder (summary/sections/missing_info) untuk review, approve, dan export', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.builder.draft@example.com');
    const draft = {
      summary: 'Backend Engineer berpengalaman',
      sections: [
        { heading: 'Pengalaman', content: 'PT Teknologi — Backend Engineer' },
      ],
      missing_info: ['Sertifikasi'],
    };
    const cv = await seedCvForUser(ctx, seeker.user.id, {
      source: 'builder',
      parseStatus: 'success',
      parsedData: draft,
      fileUrl: null,
    });

    const review = await request(ctx.app)
      .get(`/api/v1/cvs/${cv.id}/review`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(review.status).toBe(200);
    expect(review.body).toMatchObject({
      cv_id: cv.id,
      parse_status: 'success',
      parsed_data: draft,
      empty_fields: [],
    });

    const approve = await request(ctx.app)
      .post(`/api/v1/cvs/${cv.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(approve.status).toBe(202);
    expect(ctx.taskQueue.enqueued.map((task) => task.name)).toEqual([
      'embed_cv',
      'classify_claims',
    ]);

    const exported = await request(ctx.app)
      .post(`/api/v1/cvs/${cv.id}/export-pdf`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(exported.status).toBe(200);
    expect(ctx.cvStorage.uploads[0]!.buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  it('export-pdf menolak CV non-builder/belum siap, role lain, dan storage gagal', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.export.invalid@example.com');
    const other = await seedCvSeeker(ctx, 'cv.export.other@example.com');
    const uploadCv = await seedCvForUser(ctx, seeker.user.id, {
      source: 'upload',
      parseStatus: 'success',
      parsedData: VALID_PARSED,
    });
    const pendingBuilder = await seedCvForUser(ctx, seeker.user.id, {
      source: 'builder',
      parseStatus: 'pending',
      parsedData: null,
    });
    const readyBuilder = await seedCvForUser(ctx, seeker.user.id, {
      source: 'builder',
      parseStatus: 'success',
      parsedData: VALID_PARSED,
    });

    const nonBuilder = await request(ctx.app)
      .post(`/api/v1/cvs/${uploadCv.id}/export-pdf`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(nonBuilder.status).toBe(422);
    expect(nonBuilder.body.error.details[0]).toMatchObject({
      field: 'source',
      code: 'CV_NOT_BUILDER',
    });

    const notReady = await request(ctx.app)
      .post(`/api/v1/cvs/${pendingBuilder.id}/export-pdf`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(notReady.status).toBe(422);
    expect(notReady.body.error.details[0].code).toBe('CV_NOT_READY');

    const otherRes = await request(ctx.app)
      .post(`/api/v1/cvs/${readyBuilder.id}/export-pdf`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(otherRes.status).toBe(403);

    ctx.cvStorage.failUpload = true;
    const storageFail = await request(ctx.app)
      .post(`/api/v1/cvs/${readyBuilder.id}/export-pdf`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(storageFail.status).toBe(503);
    expect(storageFail.body.error.details[0]).toMatchObject({
      field: 'file',
      code: 'storage_unavailable',
    });
  });
});
