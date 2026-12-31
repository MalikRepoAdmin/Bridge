import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import {
  RISK_DISCLAIMER,
  createRiskApiTestContext,
  seedRiskUser,
} from './helpers/in-memory-risk.js';

const UUID_MISSING = '00000000-0000-4000-8000-000000000000';

describe('T-GJR-04 API publik risiko lowongan (FR-GJR-03, FR-GJR-04)', () => {
  it('mengembalikan assessment terbaru hanya untuk lowongan open beserta disclaimer dan klarifikasi', async () => {
    const ctx = createRiskApiTestContext();
    const employer = await seedRiskUser(ctx, 'risk.pub.emp@example.com', 'employer');
    const job = ctx.repo.seedJob(employer.user.id, { status: 'open' });
    ctx.repo.seedAssessment(job.id, {
      riskScore: 20,
      riskLevel: 'low',
      computedAt: new Date('2026-12-29T08:00:00.000Z'),
    });
    const latest = ctx.repo.seedAssessment(job.id, {
      riskScore: 75,
      riskLevel: 'high',
      computedAt: new Date('2026-12-30T08:00:00.000Z'),
    });
    const clarification = ctx.repo.seedClarification({
      jobId: job.id,
      message: 'Kami sedang melakukan seleksi aktif',
    });

    const res = await request(ctx.app).get(`/api/v1/public/jobs/${job.id}/risk`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: latest.id,
      job_id: job.id,
      risk_score: 75,
      risk_level: 'high',
      disclaimer: RISK_DISCLAIMER,
      computed_at: latest.computedAt.toISOString(),
      clarification: {
        id: clarification.id,
        job_id: job.id,
        company_id: job.companyId,
        message: 'Kami sedang melakukan seleksi aktif',
      },
    });
    expect(res.body.signals).toHaveLength(2);
    expect(res.body.disclaimer).toContain('bukan tuduhan');
    expect(res.body.disclaimer).toContain('indikator');
  });

  it('data belum cukup ditampilkan sebagai insufficient_data dengan risk_score null (AC-20)', async () => {
    const ctx = createRiskApiTestContext();
    const employer = await seedRiskUser(ctx, 'risk.insufficient@example.com', 'employer');
    const job = ctx.repo.seedJob(employer.user.id);
    ctx.repo.seedAssessment(job.id, {
      riskScore: null,
      riskLevel: 'insufficient_data',
      signals: [
        { key: 'posting_age', value: 1, points: 0, reason: 'data belum cukup' },
      ],
    });

    const res = await request(ctx.app).get(`/api/v1/public/jobs/${job.id}/risk`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      job_id: job.id,
      risk_score: null,
      risk_level: 'insufficient_data',
      disclaimer: RISK_DISCLAIMER,
    });
  });

  it('lowongan draft/closed, lowongan tidak ada, dan assessment belum tersedia → 404', async () => {
    const ctx = createRiskApiTestContext();
    const employer = await seedRiskUser(ctx, 'risk.404@example.com', 'employer');
    const draftJob = ctx.repo.seedJob(employer.user.id, { status: 'draft' });
    const closedJob = ctx.repo.seedJob(employer.user.id, { status: 'closed' });
    const openNoAssessment = ctx.repo.seedJob(employer.user.id, { status: 'open' });
    ctx.repo.seedAssessment(draftJob.id);
    ctx.repo.seedAssessment(closedJob.id);

    expect(
      (await request(ctx.app).get(`/api/v1/public/jobs/${draftJob.id}/risk`)).status,
    ).toBe(404);
    expect(
      (await request(ctx.app).get(`/api/v1/public/jobs/${closedJob.id}/risk`)).status,
    ).toBe(404);
    expect(
      (await request(ctx.app).get(`/api/v1/public/jobs/${openNoAssessment.id}/risk`)).status,
    ).toBe(404);
    expect(
      (await request(ctx.app).get(`/api/v1/public/jobs/${UUID_MISSING}/risk`)).status,
    ).toBe(404);
    expect((await request(ctx.app).get('/api/v1/public/jobs/bukan-uuid/risk')).status).toBe(
      422,
    );
  });
});

describe('T-GJR-04 antrean admin (FR-GJR-05)', () => {
  it('admin melihat assessment terbaru per lowongan dengan filter level dan paginasi', async () => {
    const ctx = createRiskApiTestContext();
    const employer = await seedRiskUser(ctx, 'risk.admin.emp@example.com', 'employer');
    const admin = await seedRiskUser(ctx, 'risk.admin@example.com', 'admin');
    const seeker = await seedRiskUser(ctx, 'risk.admin.seeker@example.com', 'seeker');

    const highJob = ctx.repo.seedJob(employer.user.id);
    ctx.repo.seedAssessment(highJob.id, {
      riskLevel: 'high',
      riskScore: 80,
      computedAt: new Date('2026-12-30T08:00:00.000Z'),
    });
    // Lowongan ini awalnya high tetapi assessment terbaru low → tidak masuk filter high.
    const recoveredJob = ctx.repo.seedJob(employer.user.id);
    ctx.repo.seedAssessment(recoveredJob.id, {
      riskLevel: 'high',
      riskScore: 70,
      computedAt: new Date('2026-12-29T08:00:00.000Z'),
    });
    ctx.repo.seedAssessment(recoveredJob.id, {
      riskLevel: 'low',
      riskScore: 10,
      computedAt: new Date('2026-12-30T09:00:00.000Z'),
    });
    const mediumJob = ctx.repo.seedJob(employer.user.id);
    ctx.repo.seedAssessment(mediumJob.id, {
      riskLevel: 'medium',
      riskScore: 40,
      computedAt: new Date('2026-12-30T07:00:00.000Z'),
    });

    const noAuth = await request(ctx.app).get('/api/v1/admin/risk-assessments');
    expect(noAuth.status).toBe(401);

    const seekerRes = await request(ctx.app)
      .get('/api/v1/admin/risk-assessments')
      .set('Cookie', seeker.auth.accessCookie);
    expect(seekerRes.status).toBe(403);

    const highRes = await request(ctx.app)
      .get('/api/v1/admin/risk-assessments?level=high&page=1&limit=1')
      .set('Cookie', admin.auth.accessCookie);
    expect(highRes.status).toBe(200);
    expect(highRes.body.meta).toEqual({ page: 1, limit: 1, total: 1 });
    expect(highRes.body.data).toHaveLength(1);
    expect(highRes.body.data[0]).toMatchObject({
      job_id: highJob.id,
      risk_level: 'high',
      risk_score: 80,
      disclaimer: RISK_DISCLAIMER,
    });

    const allRes = await request(ctx.app)
      .get('/api/v1/admin/risk-assessments')
      .set('Cookie', admin.auth.accessCookie);
    expect(allRes.status).toBe(200);
    expect(allRes.body.meta).toEqual({ page: 1, limit: 20, total: 3 });
    expect(allRes.body.data.map((item: { risk_level: string }) => item.risk_level)).toEqual([
      'low',
      'high',
      'medium',
    ]);

    const invalidLevel = await request(ctx.app)
      .get('/api/v1/admin/risk-assessments?level=extreme')
      .set('Cookie', admin.auth.accessCookie);
    expect(invalidLevel.status).toBe(422);
  });

  it('klarifikasi perusahaan pemilik tersimpan + audit, tampil di assessment publik; non-pemilik ditolak', async () => {
    const ctx = createRiskApiTestContext();
    const employer = await seedRiskUser(ctx, 'risk.clar.emp@example.com', 'employer');
    const otherEmployer = await seedRiskUser(ctx, 'risk.clar.other@example.com', 'employer');
    const seeker = await seedRiskUser(ctx, 'risk.clar.seeker@example.com', 'seeker');
    const job = ctx.repo.seedJob(employer.user.id);
    ctx.repo.seedAssessment(job.id, { riskLevel: 'high', riskScore: 65 });

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/risk-clarifications`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ message: 'Kami sedang membuka seleksi dan akan menghubungi pelamar' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      job_id: job.id,
      company_id: job.companyId,
      message: 'Kami sedang membuka seleksi dan akan menghubungi pelamar',
    });
    expect(typeof res.body.id).toBe('string');
    expect(typeof res.body.created_at).toBe('string');

    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: employer.user.id,
      action: AUDIT_ACTIONS.RISK_CLARIFICATION_ADDED,
      entity: 'risk_clarifications',
      entityId: res.body.id,
      metadata: {
        clarification_id: res.body.id,
        job_id: job.id,
        company_id: job.companyId,
      },
    });

    const publicRes = await request(ctx.app).get(`/api/v1/public/jobs/${job.id}/risk`);
    expect(publicRes.status).toBe(200);
    expect(publicRes.body.clarification).toMatchObject({
      id: res.body.id,
      message: 'Kami sedang membuka seleksi dan akan menghubungi pelamar',
    });

    const otherRes = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/risk-clarifications`)
      .set('Cookie', otherEmployer.auth.authedCookie)
      .set('X-CSRF-Token', otherEmployer.auth.csrf)
      .send({ message: 'Bukan pemilik' });
    expect(otherRes.status).toBe(403);

    const seekerRes = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/risk-clarifications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ message: 'Bukan perusahaan' });
    expect(seekerRes.status).toBe(403);

    const emptyRes = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/risk-clarifications`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ message: '   ' });
    expect(emptyRes.status).toBe(422);

    const missingRes = await request(ctx.app)
      .post(`/api/v1/jobs/${UUID_MISSING}/risk-clarifications`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ message: 'Klarifikasi' });
    expect(missingRes.status).toBe(404);
  });

  it('admin dapat menandai risiko ditinjau dengan catatan tanpa menutup lowongan otomatis', async () => {
    const ctx = createRiskApiTestContext();
    const employer = await seedRiskUser(ctx, 'risk.review.emp@example.com', 'employer');
    const admin = await seedRiskUser(ctx, 'risk.review.admin@example.com', 'admin');
    const job = ctx.repo.seedJob(employer.user.id, { status: 'open' });
    const assessment = ctx.repo.seedAssessment(job.id, {
      riskLevel: 'high',
      riskScore: 70,
    });
    ctx.repo.seedClarification({ jobId: job.id, message: 'Klarifikasi perusahaan' });

    const res = await request(ctx.app)
      .post(`/api/v1/admin/jobs/${job.id}/risk-review`)
      .set('Cookie', admin.auth.authedCookie)
      .set('X-CSRF-Token', admin.auth.csrf)
      .send({ note: 'Akan dipantau 7 hari' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: assessment.id,
      job_id: job.id,
      risk_level: 'high',
      risk_score: 70,
      clarification: { message: 'Klarifikasi perusahaan' },
    });

    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: admin.user.id,
      action: AUDIT_ACTIONS.RISK_ASSESSMENT_REVIEWED,
      entity: 'job_risk_assessments',
      entityId: assessment.id,
      metadata: {
        job_id: job.id,
        risk_level: 'high',
        risk_score: 70,
        note: 'Akan dipantau 7 hari',
      },
    });
    // Tidak menyembunyikan/menutup lowongan otomatis (FR-GJR-04).
    expect(ctx.repo.jobs.get(job.id)?.status).toBe('open');

    const noBody = await request(ctx.app)
      .post(`/api/v1/admin/jobs/${job.id}/risk-review`)
      .set('Cookie', admin.auth.authedCookie)
      .set('X-CSRF-Token', admin.auth.csrf);
    expect(noBody.status).toBe(200);
    expect(ctx.auditRepo.entries[1]?.metadata).toEqual({
      job_id: job.id,
      risk_level: 'high',
      risk_score: 70,
    });

    const nonAdmin = await request(ctx.app)
      .post(`/api/v1/admin/jobs/${job.id}/risk-review`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ note: 'Tidak boleh' });
    expect(nonAdmin.status).toBe(403);

    const missingJob = await request(ctx.app)
      .post(`/api/v1/admin/jobs/${UUID_MISSING}/risk-review`)
      .set('Cookie', admin.auth.authedCookie)
      .set('X-CSRF-Token', admin.auth.csrf)
      .send({ note: 'Tidak ada' });
    expect(missingJob.status).toBe(404);

    const noAssessmentJob = ctx.repo.seedJob(employer.user.id);
    const noAssessmentRes = await request(ctx.app)
      .post(`/api/v1/admin/jobs/${noAssessmentJob.id}/risk-review`)
      .set('Cookie', admin.auth.authedCookie)
      .set('X-CSRF-Token', admin.auth.csrf);
    expect(noAssessmentRes.status).toBe(404);
  });
});
