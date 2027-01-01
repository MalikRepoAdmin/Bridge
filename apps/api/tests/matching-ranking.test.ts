import { describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  AI_MATCHING_DISCLAIMER,
  type MatchingRankingCriterionScoreRecord,
} from '@bridge/core/matching';
import {
  createMatchingApiTestContext,
  makeRankingResult,
  seedMatchingEmployer,
  seedMatchingSeeker,
} from './helpers/in-memory-matching-ranking.js';

function criteriaScore(
  overrides: Partial<MatchingRankingCriterionScoreRecord> = {},
): MatchingRankingCriterionScoreRecord {
  return {
    criterionId: 'crit-1',
    score: 80,
    reason: 'Menguasai TypeScript',
    evidence: 'Backend Engineer 3 tahun',
    description: 'Menguasai TypeScript',
    weight: 100,
    ...overrides,
  };
}

describe('T-MAT-08 API rekomendasi lowongan seeker (FR-MAT-13, FR-MAT-19)', () => {
  it('mengurutkan rekomendasi open berdasarkan skor lalu preferensi, menyertakan penanda AI, dan tanpa embedding', async () => {
    const ctx = createMatchingApiTestContext();
    const seeker = await seedMatchingSeeker(ctx, 'rank.seeker@example.com', {
      fullName: 'Budi Santoso',
    });
    ctx.repo.seedSeeker(seeker.user.id, {
      id: seeker.profile!.id,
      fullName: 'Budi Santoso',
      location: 'Jakarta',
      preferredJobType: 'full_time',
    });
    const otherSeeker = await seedMatchingSeeker(ctx, 'rank.other@example.com', {
      fullName: 'Siti Aminah',
    });

    const jobPreferred = ctx.repo.seedJob('owner-1', {
      title: 'Backend Engineer Jakarta',
      location: 'Jakarta Selatan',
      jobType: 'full_time',
    });
    const jobScoreTie = ctx.repo.seedJob('owner-1', {
      title: 'Fullstack Engineer Bandung',
      location: 'Bandung',
      jobType: 'part_time',
    });
    const jobLower = ctx.repo.seedJob('owner-1', {
      title: 'Data Engineer Jakarta',
      location: 'Jakarta',
      jobType: 'full_time',
    });
    const jobClosed = ctx.repo.seedJob('owner-1', {
      title: 'Closed Role',
      status: 'closed',
    });

    ctx.repo.seedResult(
      makeRankingResult(jobPreferred.id, seeker.profile!.id, {
        totalScore: 90,
        coverage: 100,
        mandatoryStatus: 'all_met',
        summary: 'Sangat sesuai',
        computedAt: new Date('2026-12-29T10:00:00.000Z'),
      }),
    );
    ctx.repo.seedResult(
      makeRankingResult(jobScoreTie.id, seeker.profile!.id, {
        totalScore: 90,
        coverage: 80,
        mandatoryStatus: 'unknown',
        summary: 'Cukup sesuai',
        computedAt: new Date('2026-12-29T11:00:00.000Z'),
      }),
    );
    ctx.repo.seedResult(
      makeRankingResult(jobLower.id, seeker.profile!.id, {
        totalScore: 70,
        coverage: 100,
        mandatoryStatus: 'all_met',
        summary: 'Sesuai sebagian',
        computedAt: new Date('2026-12-29T09:00:00.000Z'),
      }),
    );
    ctx.repo.seedResult(
      makeRankingResult(jobClosed.id, seeker.profile!.id, { totalScore: 99 }),
    );
    ctx.repo.seedResult(
      makeRankingResult(jobPreferred.id, otherSeeker.profile!.id, { totalScore: 95 }),
    );

    const res = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', seeker.auth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 3 });
    expect(res.body.data.map((item: { job: { id: string } }) => item.job.id)).toEqual([
      jobPreferred.id,
      jobScoreTie.id,
      jobLower.id,
    ]);
    for (const item of res.body.data) {
      expect(item.ai_disclaimer).toBe(AI_MATCHING_DISCLAIMER);
      expect(item.job).not.toHaveProperty('embedding');
      expect(item.job.criteria).toHaveLength(1);
    }
    expect(res.body.data[0]).toMatchObject({
      total_score: 90,
      coverage: 100,
      mandatory_status: 'all_met',
      summary: 'Sangat sesuai',
      computed_at: '2026-12-29T10:00:00.000Z',
    });

    const paginated = await request(ctx.app)
      .get('/api/v1/me/recommendations?page=2&limit=1')
      .set('Cookie', seeker.auth.authedCookie);
    expect(paginated.status).toBe(200);
    expect(paginated.body.data).toHaveLength(1);
    expect(paginated.body.data[0].job.id).toBe(jobScoreTie.id);
    expect(paginated.body.meta).toEqual({ page: 2, limit: 1, total: 3 });

    const invalidPage = await request(ctx.app)
      .get('/api/v1/me/recommendations?page=0')
      .set('Cookie', seeker.auth.authedCookie);
    expect(invalidPage.status).toBe(422);
  });

  it('seeker tanpa profil mendapat daftar kosong dan peran/otorisasi lain ditolak', async () => {
    const ctx = createMatchingApiTestContext();
    const seeker = await seedMatchingSeeker(ctx, 'rank.noprofile@example.com', {
      withProfile: false,
    });
    const employer = await seedMatchingEmployer(ctx, 'rank.employer@example.com');

    const empty = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', seeker.auth.authedCookie);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ data: [], meta: { page: 1, limit: 20, total: 0 } });

    const unauthenticated = await request(ctx.app).get('/api/v1/me/recommendations');
    expect(unauthenticated.status).toBe(401);

    const wrongRole = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', employer.auth.authedCookie);
    expect(wrongRole.status).toBe(403);
  });

  it('POST /me/recommendations/refresh meng-enqueue match seeker_request secara idempoten dan 202', async () => {
    const ctx = createMatchingApiTestContext();
    const seeker = await seedMatchingSeeker(ctx, 'rank.refresh@example.com');

    const res = await request(ctx.app)
      .post('/api/v1/me/recommendations/refresh')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ task_id: 'task-1' });
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: {
        trigger: 'seeker_request',
        seekerId: seeker.profile!.id,
        triggerHash: expect.stringContaining(String(ctx.clock.getTime())),
      },
      userId: seeker.user.id,
      role: 'seeker',
    });
    expect(ctx.taskQueue.enqueued[0]!.idempotencyKey).toContain(
      `match:seeker:${seeker.profile!.id}:seeker_request:`,
    );

    const noProfile = await seedMatchingSeeker(ctx, 'rank.refresh.noprofile@example.com', {
      withProfile: false,
    });
    const missing = await request(ctx.app)
      .post('/api/v1/me/recommendations/refresh')
      .set('Cookie', noProfile.auth.authedCookie)
      .set('X-CSRF-Token', noProfile.auth.csrf);
    expect(missing.status).toBe(404);

    ctx.taskQueue.failNext = true;
    const failed = await request(ctx.app)
      .post('/api/v1/me/recommendations/refresh')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(failed.status).toBe(500);
  });
});

describe('T-MAT-08 API peringkat, detail, perbandingan, dan rematch HR (FR-MAT-14..16)', () => {
  it('listJobCandidates mengurutkan skor, menampilkan pasangan gagal "belum dinilai" di bawah, filter mandatory_status, dan tanpa duplikasi', async () => {
    const ctx = createMatchingApiTestContext();
    const employer = await seedMatchingEmployer(ctx, 'rank.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id, { title: 'Backend Engineer' });

    const seekerA = await seedMatchingSeeker(ctx, 'rank.a@example.com', { fullName: 'Andi' });
    const seekerB = await seedMatchingSeeker(ctx, 'rank.b@example.com', { fullName: 'Bela' });
    const seekerC = await seedMatchingSeeker(ctx, 'rank.c@example.com', { fullName: 'Citra' });
    const failedSeeker = await seedMatchingSeeker(ctx, 'rank.d@example.com', {
      fullName: 'Dodi',
    });

    ctx.repo.seedResult(
      makeRankingResult(job.id, seekerA.profile!.id, {
        totalScore: 85,
        mandatoryStatus: 'all_met',
        computedAt: new Date('2026-12-29T11:00:00.000Z'),
      }),
    );
    ctx.repo.seedResult(
      makeRankingResult(job.id, seekerB.profile!.id, {
        totalScore: 70,
        mandatoryStatus: 'not_met',
        computedAt: new Date('2026-12-29T12:00:00.000Z'),
      }),
    );
    ctx.repo.seedResult(
      makeRankingResult(job.id, seekerC.profile!.id, {
        totalScore: 70,
        mandatoryStatus: 'unknown',
        computedAt: new Date('2026-12-29T13:00:00.000Z'),
      }),
    );
    // Failure usang untuk pasangan yang sudah punya hasil tidak boleh tampil ganda.
    ctx.repo.seedFailure({
      jobId: job.id,
      seekerId: seekerB.profile!.id,
      errorCode: 'AI_OUTPUT_INVALID',
      errorMsg: 'Gagal lama',
      attempts: 2,
    });
    ctx.repo.seedFailure({
      jobId: job.id,
      seekerId: failedSeeker.profile!.id,
      errorCode: 'AI_OUTPUT_INVALID',
      errorMsg: 'Keluaran tidak sesuai skema',
      attempts: 2,
    });

    const res = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates`)
      .set('Cookie', employer.auth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 4 });
    expect(
      res.body.data.map((item: { seeker_id: string; scored: boolean }) => [
        item.seeker_id,
        item.scored,
      ]),
    ).toEqual([
      [seekerA.profile!.id, true],
      [seekerC.profile!.id, true],
      [seekerB.profile!.id, true],
      [failedSeeker.profile!.id, false],
    ]);
    expect(res.body.data[0]).toMatchObject({
      full_name: 'Andi',
      total_score: 85,
      coverage: 100,
      mandatory_status: 'all_met',
      failure_reason: null,
    });
    expect(res.body.data[3]).toMatchObject({
      full_name: 'Dodi',
      scored: false,
      total_score: null,
      coverage: null,
      mandatory_status: null,
      summary: null,
      computed_at: null,
      failure_reason: 'Keluaran tidak sesuai skema',
    });
    for (const item of res.body.data) {
      expect(item).not.toHaveProperty('embedding');
    }

    const filtered = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates?mandatory_status=not_met`)
      .set('Cookie', employer.auth.authedCookie);
    expect(filtered.status).toBe(200);
    expect(filtered.body.meta).toEqual({ page: 1, limit: 20, total: 1 });
    expect(filtered.body.data.map((item: { seeker_id: string }) => item.seeker_id)).toEqual([
      seekerB.profile!.id,
    ]);

    const invalidFilter = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates?mandatory_status=invalid`)
      .set('Cookie', employer.auth.authedCookie);
    expect(invalidFilter.status).toBe(422);

    const page = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates?page=2&limit=2`)
      .set('Cookie', employer.auth.authedCookie);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(2);
    expect(page.body.data[0].seeker_id).toBe(seekerB.profile!.id);
    expect(page.body.data[1].seeker_id).toBe(failedSeeker.profile!.id);
  });

  it('otorisasi objek: hanya employer pemilik lowongan; non-pemilik 403, tidak ditemukan 404, input invalid 422', async () => {
    const ctx = createMatchingApiTestContext();
    const owner = await seedMatchingEmployer(ctx, 'rank.owner@example.com');
    const other = await seedMatchingEmployer(ctx, 'rank.other-hr@example.com');
    const seeker = await seedMatchingSeeker(ctx, 'rank.seeker-obj@example.com');
    const job = ctx.repo.seedJob(owner.user.id);

    const forbidden = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates`)
      .set('Cookie', other.auth.authedCookie);
    expect(forbidden.status).toBe(403);

    const notFound = await request(ctx.app)
      .get('/api/v1/jobs/00000000-0000-4000-8000-000000000000/candidates')
      .set('Cookie', owner.auth.authedCookie);
    expect(notFound.status).toBe(404);

    const invalidJobId = await request(ctx.app)
      .get('/api/v1/jobs/not-a-uuid/candidates')
      .set('Cookie', owner.auth.authedCookie);
    expect(invalidJobId.status).toBe(422);

    const wrongRole = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates`)
      .set('Cookie', seeker.auth.authedCookie);
    expect(wrongRole.status).toBe(403);

    const noAuth = await request(ctx.app).get(`/api/v1/jobs/${job.id}/candidates`);
    expect(noAuth.status).toBe(401);
  });

  it('detail kandidat mengembalikan skor per indikator, alasan, bukti, missing_info, model_version, disclaimer; 404 jika belum dinilai', async () => {
    const ctx = createMatchingApiTestContext();
    const employer = await seedMatchingEmployer(ctx, 'rank.detail@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const seeker = await seedMatchingSeeker(ctx, 'rank.detail.seeker@example.com', {
      fullName: 'Eka Putri',
    });
    ctx.repo.seedSeeker(seeker.user.id, {
      id: seeker.profile!.id,
      fullName: 'Eka Putri',
      headline: 'Senior Backend',
      location: 'Jakarta',
      preferredJobType: 'full_time',
      isSearchable: true,
    });

    ctx.repo.seedResult(
      makeRankingResult(job.id, seeker.profile!.id, {
        totalScore: 72.5,
        coverage: 80,
        mandatoryStatus: 'all_met',
        summary: '2/3 indikator terisi',
        missingInfo: [
          {
            criterion_id: 'crit-3',
            description: 'Docker',
            reason: 'CV tidak menyebut Docker',
          },
        ],
        criteriaScores: [
          criteriaScore({
            criterionId: 'crit-1',
            score: 80,
            reason: 'Menguasai TypeScript',
            evidence: 'Backend Engineer 3 tahun',
            description: 'Menguasai TypeScript',
            weight: 60,
          }),
          criteriaScore({
            criterionId: 'crit-2',
            score: null,
            reason: 'bukti tidak ditemukan',
            evidence: null,
            description: 'Docker',
            weight: 40,
          }),
        ],
      }),
    );

    const detail = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates/${seeker.profile!.id}`)
      .set('Cookie', employer.auth.authedCookie);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      job_id: job.id,
      seeker_id: seeker.profile!.id,
      seeker_profile: {
        id: seeker.profile!.id,
        full_name: 'Eka Putri',
        headline: 'Senior Backend',
        location: 'Jakarta',
        preferred_job_type: 'full_time',
        is_searchable: true,
      },
      total_score: 72.5,
      coverage: 80,
      mandatory_status: 'all_met',
      summary: '2/3 indikator terisi',
      model_version: 'test:model/indicator_scoring@v1',
      ai_disclaimer: AI_MATCHING_DISCLAIMER,
    });
    expect(detail.body.missing_info).toEqual([
      { criterion_id: 'crit-3', description: 'Docker', reason: 'CV tidak menyebut Docker' },
    ]);
    expect(detail.body.criteria_scores).toEqual([
      {
        criterion_id: 'crit-1',
        description: 'Menguasai TypeScript',
        weight: 60,
        score: 80,
        reason: 'Menguasai TypeScript',
        evidence: 'Backend Engineer 3 tahun',
      },
      {
        criterion_id: 'crit-2',
        description: 'Docker',
        weight: 40,
        score: null,
        reason: 'bukti tidak ditemukan',
        evidence: null,
      },
    ]);
    expect(detail.body).not.toHaveProperty('embedding');

    const unrated = await seedMatchingSeeker(ctx, 'rank.unrated@example.com');
    const notRated = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates/${unrated.profile!.id}`)
      .set('Cookie', employer.auth.authedCookie);
    expect(notRated.status).toBe(404);

    const invalidSeeker = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates/bukan-uuid`)
      .set('Cookie', employer.auth.authedCookie);
    expect(invalidSeeker.status).toBe(422);

    const other = await seedMatchingEmployer(ctx, 'rank.detail.other@example.com');
    const forbidden = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/candidates/${seeker.profile!.id}`)
      .set('Cookie', other.auth.authedCookie);
    expect(forbidden.status).toBe(403);
  });

  it('compare memvalidasi 2–4 kandidat unik ber-UUID dan mengembalikan detail berdampingan', async () => {
    const ctx = createMatchingApiTestContext();
    const employer = await seedMatchingEmployer(ctx, 'rank.compare@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const s1 = await seedMatchingSeeker(ctx, 'rank.cmp1@example.com', { fullName: 'Farah' });
    const s2 = await seedMatchingSeeker(ctx, 'rank.cmp2@example.com', { fullName: 'Gilang' });
    const s3 = await seedMatchingSeeker(ctx, 'rank.cmp3@example.com', { fullName: 'Hana' });

    ctx.repo.seedResult(
      makeRankingResult(job.id, s1.profile!.id, {
        totalScore: 82,
        criteriaScores: [criteriaScore()],
      }),
    );
    ctx.repo.seedResult(
      makeRankingResult(job.id, s2.profile!.id, {
        totalScore: 68,
        mandatoryStatus: 'not_met',
        criteriaScores: [criteriaScore({ score: 40, reason: 'Kurang' })],
      }),
    );

    const ok = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/compare?seekers=${s1.profile!.id},${s2.profile!.id}`)
      .set('Cookie', employer.auth.authedCookie);
    expect(ok.status).toBe(200);
    expect(ok.body.job_id).toBe(job.id);
    expect(ok.body.candidates.map((item: { seeker_id: string }) => item.seeker_id)).toEqual([
      s1.profile!.id,
      s2.profile!.id,
    ]);
    expect(ok.body.candidates[0]).toMatchObject({
      job_id: job.id,
      seeker_id: s1.profile!.id,
      total_score: 82,
      ai_disclaimer: AI_MATCHING_DISCLAIMER,
    });
    expect(ok.body.candidates[0].seeker_profile.full_name).toBe('Farah');

    for (const query of [
      '',
      `?seekers=${s1.profile!.id}`,
      `?seekers=${s1.profile!.id},${s2.profile!.id},${s3.profile!.id},${s1.profile!.id},${s2.profile!.id}`,
      `?seekers=${s1.profile!.id},${s1.profile!.id}`,
      `?seekers=${s1.profile!.id},bukan-uuid`,
    ]) {
      const invalid = await request(ctx.app)
        .get(`/api/v1/jobs/${job.id}/compare${query}`)
        .set('Cookie', employer.auth.authedCookie);
      expect(invalid.status).toBe(422);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    }

    const missingResult = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/compare?seekers=${s1.profile!.id},${s3.profile!.id}`)
      .set('Cookie', employer.auth.authedCookie);
    expect(missingResult.status).toBe(404);

    const other = await seedMatchingEmployer(ctx, 'rank.compare.other@example.com');
    const forbidden = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/compare?seekers=${s1.profile!.id},${s2.profile!.id}`)
      .set('Cookie', other.auth.authedCookie);
    expect(forbidden.status).toBe(403);
  });

  it('POST /jobs/:id/rematch hanya untuk pemilik dan meng-enqueue match hr_request', async () => {
    const ctx = createMatchingApiTestContext();
    const owner = await seedMatchingEmployer(ctx, 'rank.rematch@example.com');
    const other = await seedMatchingEmployer(ctx, 'rank.rematch.other@example.com');
    const job = ctx.repo.seedJob(owner.user.id, { title: 'DevOps Engineer' });

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/rematch`)
      .set('Cookie', owner.auth.authedCookie)
      .set('X-CSRF-Token', owner.auth.csrf);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ task_id: 'task-1' });
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: {
        trigger: 'hr_request',
        jobId: job.id,
        triggerHash: expect.stringContaining(String(ctx.clock.getTime())),
      },
      userId: owner.user.id,
      role: 'employer',
    });
    expect(ctx.taskQueue.enqueued[0]!.idempotencyKey).toContain(
      `match:${job.id}:hr_request:`,
    );

    const forbidden = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/rematch`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(forbidden.status).toBe(403);

    const missing = await request(ctx.app)
      .post('/api/v1/jobs/00000000-0000-4000-8000-000000000000/rematch')
      .set('Cookie', owner.auth.authedCookie)
      .set('X-CSRF-Token', owner.auth.csrf);
    expect(missing.status).toBe(404);

    const invalidId = await request(ctx.app)
      .post('/api/v1/jobs/bukan-uuid/rematch')
      .set('Cookie', owner.auth.authedCookie)
      .set('X-CSRF-Token', owner.auth.csrf);
    expect(invalidId.status).toBe(422);
  });
});

describe('FE-BE-API-GAPS: ringkasan perusahaan pada rekomendasi & bookmark/dismiss lowongan', () => {
  it('GET /me/recommendations menyertakan company_name, company_verified, company_logo_url, is_saved, is_dismissed', async () => {
    const ctx = createMatchingApiTestContext();
    const seeker = await seedMatchingSeeker(ctx, 'gaps.rec@example.com');
    const owner = await seedMatchingEmployer(ctx, 'gaps.rec.hr@example.com');
    const job = ctx.repo.seedJob(owner.user.id, {
      title: 'Business Development Associate',
      companyName: 'PT Nusantara Logistik Mandiri',
      companyVerificationStatus: 'verified',
      companyLogoUrl: 'https://cdn.bridge.id/companies/1/logo.webp',
    });
    ctx.repo.seedResult(
      makeRankingResult(job.id, seeker.profile!.id, { totalScore: 84.5, coverage: 80 }),
    );

    const res = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', seeker.auth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      job: {
        id: job.id,
        company_id: job.companyId,
        company_name: 'PT Nusantara Logistik Mandiri',
        company_verified: true,
        company_logo_url: 'https://cdn.bridge.id/companies/1/logo.webp',
      },
      total_score: 84.5,
      is_saved: false,
      is_dismissed: false,
    });

    const unverifiedJob = ctx.repo.seedJob(owner.user.id, {
      title: 'Admin Operasional',
      companyName: 'CV Belum Verifikasi',
      companyVerificationStatus: 'pending',
      companyLogoUrl: null,
    });
    ctx.repo.seedResult(
      makeRankingResult(unverifiedJob.id, seeker.profile!.id, { totalScore: 60 }),
    );
    const res2 = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', seeker.auth.authedCookie);
    const unverified = res2.body.data.find(
      (item: { job: { id: string } }) => item.job.id === unverifiedJob.id,
    );
    expect(unverified.job).toMatchObject({
      company_name: 'CV Belum Verifikasi',
      company_verified: false,
      company_logo_url: null,
    });
  });

  it('POST/DELETE /me/saved-jobs/:jobId & /me/dismissed-jobs/:jobId tersinkron ke flag rekomendasi', async () => {
    const ctx = createMatchingApiTestContext();
    const seeker = await seedMatchingSeeker(ctx, 'gaps.save@example.com');
    const owner = await seedMatchingEmployer(ctx, 'gaps.save.hr@example.com');
    const job = ctx.repo.seedJob(owner.user.id, { title: 'Backend Engineer' });
    const closedJob = ctx.repo.seedJob(owner.user.id, {
      title: 'Closed Role',
      status: 'closed',
    });
    ctx.repo.seedResult(makeRankingResult(job.id, seeker.profile!.id, { totalScore: 90 }));

    const save = await request(ctx.app)
      .post(`/api/v1/me/saved-jobs/${job.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(save.status).toBe(200);
    expect(save.body).toEqual({ job_id: job.id, is_saved: true });

    const saveAgain = await request(ctx.app)
      .post(`/api/v1/me/saved-jobs/${job.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(saveAgain.status).toBe(200);
    expect(saveAgain.body).toEqual({ job_id: job.id, is_saved: true });

    const dismiss = await request(ctx.app)
      .post(`/api/v1/me/dismissed-jobs/${job.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(dismiss.status).toBe(200);
    expect(dismiss.body).toEqual({ job_id: job.id, is_dismissed: true });

    const rec = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', seeker.auth.authedCookie);
    expect(rec.body.data[0]).toMatchObject({ is_saved: true, is_dismissed: true });

    const unsave = await request(ctx.app)
      .delete(`/api/v1/me/saved-jobs/${job.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(unsave.status).toBe(200);
    expect(unsave.body).toEqual({ job_id: job.id, is_saved: false });

    const undismiss = await request(ctx.app)
      .delete(`/api/v1/me/dismissed-jobs/${job.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(undismiss.status).toBe(200);
    expect(undismiss.body).toEqual({ job_id: job.id, is_dismissed: false });

    const recAfter = await request(ctx.app)
      .get('/api/v1/me/recommendations')
      .set('Cookie', seeker.auth.authedCookie);
    expect(recAfter.body.data[0]).toMatchObject({ is_saved: false, is_dismissed: false });

    const closed = await request(ctx.app)
      .post(`/api/v1/me/saved-jobs/${closedJob.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(closed.status).toBe(409);
    expect(closed.body.error.details[0].code).toBe('JOB_NOT_OPEN');

    const missing = await request(ctx.app)
      .post('/api/v1/me/saved-jobs/00000000-0000-4000-8000-000000000000')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(missing.status).toBe(404);

    const invalidId = await request(ctx.app)
      .post('/api/v1/me/saved-jobs/bukan-uuid')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(invalidId.status).toBe(422);

    const wrongRole = await request(ctx.app)
      .post(`/api/v1/me/saved-jobs/${job.id}`)
      .set('Cookie', owner.auth.authedCookie)
      .set('X-CSRF-Token', owner.auth.csrf);
    expect(wrongRole.status).toBe(403);

    const noProfile = await seedMatchingSeeker(ctx, 'gaps.save.noprofile@example.com', {
      withProfile: false,
    });
    const noProfileRes = await request(ctx.app)
      .post(`/api/v1/me/saved-jobs/${job.id}`)
      .set('Cookie', noProfile.auth.authedCookie)
      .set('X-CSRF-Token', noProfile.auth.csrf);
    expect(noProfileRes.status).toBe(404);
  });
});
