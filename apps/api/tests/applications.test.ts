import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import {
  createApplicationsApiTestContext,
  seedApplicationsEmployer,
  seedApplicationsSeeker,
} from './helpers/in-memory-applications.js';
import { createInMemoryApplicationRateLimiter } from '../src/modules/applications/in-memory-application-rate-limiter.js';

const UUID_MISSING = '00000000-0000-4000-8000-000000000000';

describe('T-LAM-03 API draf surat lamaran (FR-LAM-01, FR-LAM-02)', () => {
  it('meng-enqueue draft_cover_letter secara async 202 tanpa mengirim lamaran otomatis', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.cover@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.cover.hr@example.com');
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const job = ctx.repo.seedJob(employer.user.id);

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/cover-letter`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ task_id: 'task-1' });
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'draft_cover_letter',
      payload: { jobId: job.id, cvId: cv.id, seekerId: seeker.identity.seekerId },
      userId: seeker.user.id,
      role: 'seeker',
    });
    expect(ctx.taskQueue.enqueued[0]?.idempotencyKey).toContain(
      `draft_cover_letter:${job.id}:${seeker.identity.seekerId}:${cv.id}`,
    );
    // Tidak pernah membuat lamaran otomatis.
    expect(ctx.repo.applications.size).toBe(0);

    const withExplicitCv = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/cover-letter`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    expect(withExplicitCv.status).toBe(202);
    expect(ctx.taskQueue.enqueued[1]?.payload).toMatchObject({ cvId: cv.id });
  });

  it('memvalidasi lowongan open, kepemilikan CV, peran, dan rate limit 429', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.cover.args@example.com');
    const noCvSeeker = await seedApplicationsSeeker(ctx, 'lam.cover.nocv@example.com');
    const other = await seedApplicationsSeeker(ctx, 'lam.cover.other@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.cover.emp@example.com');
    const otherCv = ctx.repo.seedCv(other.identity.seekerId);
    const job = ctx.repo.seedJob(employer.user.id);
    const closedJob = ctx.repo.seedJob(employer.user.id, { status: 'closed' });

    const noAuth = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/cover-letter`)
      .set('Cookie', 'bridge_csrf=csrf-uji')
      .set('X-CSRF-Token', 'csrf-uji');
    expect(noAuth.status).toBe(401);

    const wrongRole = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/cover-letter`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf);
    expect(wrongRole.status).toBe(403);

    const missingJob = await request(ctx.app)
      .post(`/api/v1/jobs/${UUID_MISSING}/cover-letter`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(missingJob.status).toBe(404);

    const closed = await request(ctx.app)
      .post(`/api/v1/jobs/${closedJob.id}/cover-letter`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(closed.status).toBe(422);
    expect(closed.body.error.details[0]).toMatchObject({ code: 'JOB_NOT_OPEN' });

    const invalidUuid = await request(ctx.app)
      .post('/api/v1/jobs/bukan-uuid/cover-letter')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(invalidUuid.status).toBe(422);

    const noCv = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/cover-letter`)
      .set('Cookie', noCvSeeker.auth.authedCookie)
      .set('X-CSRF-Token', noCvSeeker.auth.csrf);
    expect(noCv.status).toBe(422);
    expect(noCv.body.error.details[0]).toMatchObject({ code: 'CV_NOT_AVAILABLE' });

    const notOwned = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/cover-letter`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: otherCv.id });
    expect(notOwned.status).toBe(403);

    const limitedCtx = createApplicationsApiTestContext({
      rateLimiter: createInMemoryApplicationRateLimiter({ maxRequests: 1 }),
    });
    const limitedSeeker = await seedApplicationsSeeker(
      limitedCtx,
      'lam.cover.limit@example.com',
    );
    const limitedEmp = await seedApplicationsEmployer(
      limitedCtx,
      'lam.cover.limit.hr@example.com',
    );
    limitedCtx.repo.seedCv(limitedSeeker.identity.seekerId);
    const limitedJob = limitedCtx.repo.seedJob(limitedEmp.user.id);
    const first = await request(limitedCtx.app)
      .post(`/api/v1/jobs/${limitedJob.id}/cover-letter`)
      .set('Cookie', limitedSeeker.auth.authedCookie)
      .set('X-CSRF-Token', limitedSeeker.auth.csrf);
    expect(first.status).toBe(202);
    const second = await request(limitedCtx.app)
      .post(`/api/v1/jobs/${limitedJob.id}/cover-letter`)
      .set('Cookie', limitedSeeker.auth.authedCookie)
      .set('X-CSRF-Token', limitedSeeker.auth.csrf);
    expect(second.status).toBe(429);
    expect(second.headers['retry-after']).toBeDefined();
    expect(second.body.error.code).toBe('RATE_LIMITED');
    expect(second.body.error.details[0].code).toBe('COVER_LETTER_RATE_LIMITED');
  });
});

describe('T-LAM-04 application-drafts autofill + diff + klaim ditahan (AC-23, AC-24)', () => {
  function seedDraftScenario() {
    const ctx = createApplicationsApiTestContext();
    return { ctx };
  }

  it('membuat draf autofill dari fakta profil/CV tanpa fakta AI, menahan klaim UNVERIFIED_CLAIM, dan menandai diff', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.draft@example.com', {
      fullName: 'Budi Santoso',
      phone: '081234567890',
      location: 'Jakarta',
      headline: 'Backend Engineer',
      expectedSalary: 15_000_000,
      preferredJobType: 'full_time',
    });
    const employer = await seedApplicationsEmployer(ctx, 'lam.draft.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const cv = ctx.repo.seedCv(seeker.identity.seekerId, {
      parsedData: {
        education: [
          {
            institution: 'Universitas Indonesia',
            degree: 's1',
            major: 'Teknik Informatika',
            start_date: '2016-09-01',
            end_date: '2020-08-31',
          },
        ],
        experience: [
          {
            company_name: 'PT Teknologi',
            position: 'Backend Engineer',
            description: 'Membangun REST API Node.js dan PostgreSQL',
            start_date: '2020-09-01',
            end_date: null,
          },
        ],
        skills: [{ name: 'TypeScript', level: 4, years: 3 }],
        certifications: [],
        hobi_di_luar_fakta: ['Tidak boleh ikut'],
      },
    });
    const verifiedClaim = ctx.repo.seedClaim(cv.id, {
      claimType: 'skill',
      claimText: 'Menguasai TypeScript',
      status: 'VERIFIED_CREDENTIAL',
      verifiedAt: new Date('2026-12-20T00:00:00.000Z'),
    });
    const unverifiedClaim = ctx.repo.seedClaim(cv.id, {
      claimType: 'experience',
      claimText: 'Memimpin tim 10 orang',
      status: 'UNVERIFIED_CLAIM',
    });
    const secondHeldClaim = ctx.repo.seedClaim(cv.id, {
      claimType: 'skill',
      claimText: 'Bersertifikat resmi AWS',
      status: 'UNVERIFIED_CLAIM',
    });

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      job_id: job.id,
      seeker_id: seeker.identity.seekerId,
      cv_id: cv.id,
      status: 'pending_review',
      approved_at: null,
      created_at: ctx.clock.toISOString(),
    });
    expect(res.body.content.full_name.value).toBe('Budi Santoso');
    expect(res.body.content.email.value).toBe('lam.draft@example.com');
    expect(res.body.content.phone.value).toBe('081234567890');
    expect(res.body.content.skills.value).toEqual([
      { name: 'TypeScript', level: 4, years: 3 },
    ]);
    expect(res.body.content.experience.value[0].company_name).toBe('PT Teknologi');
    expect(JSON.stringify(res.body.content)).not.toContain('Tidak boleh ikut');
    expect(res.body.content.claims.held_claims).toEqual(
      expect.arrayContaining([unverifiedClaim.id, secondHeldClaim.id]),
    );
    expect(res.body.content.experience.held_claims).toContain(unverifiedClaim.id);
    expect(res.body.content.skills.held_claims).toContain(secondHeldClaim.id);

    expect(res.body.held_claims.map((c: { id: string }) => c.id).sort()).toEqual(
      [unverifiedClaim.id, secondHeldClaim.id].sort(),
    );
    const heldClaimTexts = JSON.stringify(res.body.content.claims.value);
    expect(heldClaimTexts).toContain(verifiedClaim.claimText);
    expect(heldClaimTexts).not.toContain(unverifiedClaim.claimText);
    expect(heldClaimTexts).not.toContain(secondHeldClaim.claimText);

    const claimsDiff = res.body.diff.find(
      (entry: { field: string }) => entry.field === 'claims',
    );
    expect(claimsDiff).toMatchObject({
      field: 'claims',
      op: '+',
      held: true,
      held_claim_ids: expect.arrayContaining([unverifiedClaim.id, secondHeldClaim.id]),
    });
    expect(JSON.stringify(claimsDiff.after)).not.toContain(unverifiedClaim.claimText);
    const experienceDiff = res.body.diff.find(
      (entry: { field: string }) => entry.field === 'experience',
    );
    expect(experienceDiff).toMatchObject({
      held: true,
      held_claim_ids: expect.arrayContaining([unverifiedClaim.id]),
    });
    expect(
      res.body.diff.some((entry: { field: string; op: string }) => entry.field === 'skills' && entry.op === '+'),
    ).toBe(true);
  });

  it('memvalidasi CV/lowongan/duplikat saat membuat draf autofill', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.draft.err@example.com');
    const other = await seedApplicationsSeeker(ctx, 'lam.draft.err.other@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.draft.err.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const closedJob = ctx.repo.seedJob(employer.user.id, { status: 'closed' });
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const pendingCv = ctx.repo.seedCv(seeker.identity.seekerId, { parseStatus: 'pending' });
    const otherCv = ctx.repo.seedCv(other.identity.seekerId);

    const wrongRole = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ cv_id: cv.id });
    expect(wrongRole.status).toBe(403);

    const missingJob = await request(ctx.app)
      .post(`/api/v1/jobs/${UUID_MISSING}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    expect(missingJob.status).toBe(404);

    const closed = await request(ctx.app)
      .post(`/api/v1/jobs/${closedJob.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    expect(closed.status).toBe(409);

    const notOwned = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: otherCv.id });
    expect(notOwned.status).toBe(403);

    const notReady = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: pendingCv.id });
    expect(notReady.status).toBe(422);
    expect(notReady.body.error.details[0]).toMatchObject({ code: 'CV_NOT_READY' });

    ctx.repo.seedApplication({
      jobId: job.id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
    });
    const duplicate = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    expect(duplicate.status).toBe(409);
  });

  it('PATCH menerima/menolak/mengedit field, melepas klaim satu per satu, dan membatalkan approval saat berubah (AC-24)', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.patch@example.com');
    const other = await seedApplicationsSeeker(ctx, 'lam.patch.other@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.patch.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const held1 = ctx.repo.seedClaim(cv.id, {
      claimType: 'experience',
      claimText: 'Memimpin tim 10 orang',
      status: 'UNVERIFIED_CLAIM',
    });
    const held2 = ctx.repo.seedClaim(cv.id, {
      claimType: 'skill',
      claimText: 'Bersertifikat resmi AWS',
      status: 'UNVERIFIED_CLAIM',
    });

    const created = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    expect(created.status).toBe(201);
    const draftId = created.body.id as string;

    const accepted = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ field_actions: [{ field: 'summary', action: 'accept' }] });
    expect(accepted.status).toBe(200);
    expect(
      accepted.body.diff.find((entry: { field: string }) => entry.field === 'summary')
        .accepted,
    ).toBe(true);
    expect(accepted.body.status).toBe('pending_review');

    const approved = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'approve' });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');
    expect(approved.body.approved_at).toBe(ctx.clock.toISOString());

    const edited = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        field_actions: [{ field: 'summary', action: 'edit', value: 'Lead Backend' }],
      });
    expect(edited.status).toBe(200);
    expect(edited.body.status).toBe('pending_review');
    expect(edited.body.approved_at).toBeNull();
    expect(edited.body.content.summary).toMatchObject({
      value: 'Lead Backend',
      source: 'user',
    });
    const summaryDiff = edited.body.diff.find(
      (entry: { field: string }) => entry.field === 'summary',
    );
    expect(summaryDiff).toMatchObject({
      field: 'summary',
      op: '~',
      after: 'Lead Backend',
      source: 'user',
    });

    const directContent = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ content: { phone: '0899000111' } });
    expect(directContent.status).toBe(200);
    expect(directContent.body.content.phone).toMatchObject({
      value: '0899000111',
      source: 'user',
    });

    const approvedAgain = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'approve' });
    expect(approvedAgain.body.status).toBe('approved');

    const rejectedField = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ field_actions: [{ field: 'location', action: 'reject' }] });
    expect(rejectedField.status).toBe(200);
    expect(rejectedField.body.status).toBe('pending_review');
    expect(rejectedField.body.content.location).toBeUndefined();
    expect(
      rejectedField.body.diff.find(
        (entry: { field: string }) => entry.field === 'location',
      ),
    ).toMatchObject({ field: 'location', op: '-', after: null });

    const twoClaims = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ release_claim_ids: [held1.id, held2.id] });
    expect(twoClaims.status).toBe(422);
    expect(twoClaims.body.error.details[0]).toMatchObject({
      code: 'RELEASE_ONE_AT_A_TIME',
    });

    const unknownClaim = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ release_claim_ids: [UUID_MISSING] });
    expect(unknownClaim.status).toBe(422);
    expect(unknownClaim.body.error.details[0]).toMatchObject({ code: 'CLAIM_NOT_HELD' });

    const released = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ release_claim_ids: [held1.id] });
    expect(released.status).toBe(200);
    expect(released.body.held_claims.map((c: { id: string }) => c.id)).toEqual([held2.id]);
    expect(released.body.content.experience.held_claims).not.toContain(held1.id);
    const claimsValue = released.body.content.claims.value as Array<{
      id: string;
      status: string;
      status_label?: string;
    }>;
    expect(claimsValue).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: held1.id,
          status: 'UNVERIFIED_CLAIM',
          status_label: 'belum terverifikasi',
        }),
      ]),
    );
    const claimsDiff = released.body.diff.find(
      (entry: { field: string }) => entry.field === 'claims',
    );
    expect(claimsDiff.held_claim_ids).not.toContain(held1.id);
    expect(claimsDiff.held_claim_ids).toContain(held2.id);
    expect(claimsDiff.after).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: held1.id })]),
    );

    const discarded = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'discard' });
    expect(discarded.status).toBe(200);
    expect(discarded.body.status).toBe('discarded');
    expect(discarded.body.approved_at).toBeNull();

    const forbidden = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf)
      .send({ status_action: 'approve' });
    expect(forbidden.status).toBe(403);

    const missingDraft = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${UUID_MISSING}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'approve' });
    expect(missingDraft.status).toBe(404);

    const invalidId = await request(ctx.app)
      .patch('/api/v1/application-drafts/bukan-uuid')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'approve' });
    expect(invalidId.status).toBe(422);
  });

  it('pengiriman dengan draft_id mewajibkan approved + klaim dilepas; perubahan setelah approval membatalkan approval', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.draft.submit@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.draft.submit.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const held = ctx.repo.seedClaim(cv.id, {
      claimType: 'skill',
      claimText: 'Bersertifikat resmi GCP',
      status: 'UNVERIFIED_CLAIM',
    });

    const created = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/application-drafts`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id });
    const draftId = created.body.id as string;

    const submitUnapproved = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id, draft_id: draftId, confirmed: true });
    expect(submitUnapproved.status).toBe(422);
    expect(submitUnapproved.body.error.code).toBe('DRAFT_NOT_APPROVED');
    expect(ctx.repo.applications.size).toBe(0);

    const approved = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'approve' });
    expect(approved.body.status).toBe('approved');

    const submitWithHeldClaims = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id, draft_id: draftId, confirmed: true });
    expect(submitWithHeldClaims.status).toBe(422);
    expect(submitWithHeldClaims.body.error.details[0]).toMatchObject({
      code: 'HELD_CLAIMS_PRESENT',
    });
    expect(ctx.repo.applications.size).toBe(0);

    // Lepas klaim = perubahan isi → approval dibatalkan (AC-24).
    const released = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        release_claim_ids: [held.id],
        content: { cover_letter: 'Surat lamaran dari draf' },
      });
    expect(released.status).toBe(200);
    expect(released.body.status).toBe('pending_review');
    expect(released.body.approved_at).toBeNull();

    const submitAfterReleaseUnapproved = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id, draft_id: draftId, confirmed: true });
    expect(submitAfterReleaseUnapproved.status).toBe(422);
    expect(submitAfterReleaseUnapproved.body.error.code).toBe('DRAFT_NOT_APPROVED');

    const reapproved = await request(ctx.app)
      .patch(`/api/v1/application-drafts/${draftId}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ status_action: 'approve' });
    expect(reapproved.body.status).toBe('approved');

    const submitted = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id, draft_id: draftId, confirmed: true });
    expect(submitted.status).toBe(201);
    expect(submitted.body).toMatchObject({
      status: 'submitted',
      cover_letter: 'Surat lamaran dari draf',
      job_id: job.id,
      cv_id: cv.id,
    });
  });
});

describe('T-LAM-02 API kirim lamaran (FR-LAM-02..05, AC-13)', () => {
  it('menyimpan lamaran + riwayat awal + audit + notifikasi + sinyal matching application_created', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.submit@example.com', {
      fullName: 'Budi Santoso',
    });
    const employer = await seedApplicationsEmployer(ctx, 'lam.submit.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id, {
      title: 'Backend Engineer',
      companyName: 'PT Maju Jaya',
    });
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);

    const res = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id, cover_letter: 'Halo tim HR', confirmed: true });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      job_id: job.id,
      seeker_id: seeker.identity.seekerId,
      cv_id: cv.id,
      cover_letter: 'Halo tim HR',
      expected_salary: null,
      status: 'submitted',
      applied_at: ctx.clock.toISOString(),
    });
    const applicationId = res.body.id as string;
    expect(ctx.repo.applications.size).toBe(1);
    const history = ctx.repo.history.get(applicationId) ?? [];
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      status: 'submitted',
      changedBy: null,
      changedAt: ctx.clock,
    });

    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: seeker.user.id,
      action: AUDIT_ACTIONS.APPLICATION_SUBMITTED,
      entity: 'applications',
      entityId: applicationId,
      metadata: {
        application_id: applicationId,
        job_id: job.id,
        cv_id: cv.id,
        has_attachment: true,
      },
    });

    expect(ctx.notificationPort.inApp).toHaveLength(1);
    expect(ctx.notificationPort.inApp[0]).toMatchObject({
      userId: seeker.user.id,
      type: 'application.submitted',
      data: { entity_id: applicationId, job_id: job.id, status: 'submitted' },
    });
    expect(ctx.notificationPort.emails).toHaveLength(1);
    expect(ctx.notificationPort.emails[0]).toMatchObject({
      to: 'lam.submit@example.com',
      template: 'application_submitted',
      type: 'application.submitted',
      params: {
        jobTitle: 'Backend Engineer',
        companyName: 'PT Maju Jaya',
        seekerName: 'Budi Santoso',
        status: 'submitted',
      },
    });

    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: {
        trigger: 'application_created',
        jobId: job.id,
        seekerId: seeker.identity.seekerId,
      },
      userId: seeker.user.id,
      role: 'seeker',
    });

    // AC-13: lamaran kedua ditolak 409 dan tidak menambah data/efek samping.
    const duplicate = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ cv_id: cv.id, confirmed: true });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
    expect(ctx.repo.applications.size).toBe(1);
    expect(ctx.repo.history.get(applicationId)).toHaveLength(1);
    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.notificationPort.inApp).toHaveLength(1);
    expect(ctx.notificationPort.emails).toHaveLength(1);
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
  });

  it('memvalidasi CV, lowongan open, ownership, konfirmasi, peran, dan rate limit', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.submit.err@example.com');
    const other = await seedApplicationsSeeker(ctx, 'lam.submit.err.other@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.submit.err.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const closedJob = ctx.repo.seedJob(employer.user.id, { status: 'closed' });
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const pendingCv = ctx.repo.seedCv(seeker.identity.seekerId, { parseStatus: 'pending' });
    const deletedCv = ctx.repo.seedCv(seeker.identity.seekerId, {
      deletedAt: new Date('2026-12-29T00:00:00.000Z'),
    });
    const otherCv = ctx.repo.seedCv(other.identity.seekerId);

    const post = (body: unknown, jobId = job.id) =>
      request(ctx.app)
        .post(`/api/v1/jobs/${jobId}/applications`)
        .set('Cookie', seeker.auth.authedCookie)
        .set('X-CSRF-Token', seeker.auth.csrf)
        .send(body as object);

    expect((await post({ cv_id: cv.id, confirmed: false })).status).toBe(422);
    expect((await post({ cv_id: cv.id })).status).toBe(422);
    expect((await post({ cv_id: otherCv.id, confirmed: true })).status).toBe(403);
    const notReady = await post({ cv_id: pendingCv.id, confirmed: true });
    expect(notReady.status).toBe(422);
    expect(notReady.body.error.details[0]).toMatchObject({ code: 'CV_NOT_READY' });
    expect((await post({ cv_id: deletedCv.id, confirmed: true })).status).toBe(404);
    expect((await post({ cv_id: UUID_MISSING, confirmed: true })).status).toBe(404);
    const closed = await post({ cv_id: cv.id, confirmed: true }, closedJob.id);
    expect(closed.status).toBe(409);
    expect((await post({ cv_id: cv.id, confirmed: true }, UUID_MISSING)).status).toBe(404);
    expect((await post({ cv_id: cv.id, confirmed: true }, 'bukan-uuid')).status).toBe(422);
    expect(ctx.repo.applications.size).toBe(0);

    const employerAttempt = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ cv_id: cv.id, confirmed: true });
    expect(employerAttempt.status).toBe(403);

    const unauthenticated = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', 'bridge_csrf=csrf-uji')
      .set('X-CSRF-Token', 'csrf-uji')
      .send({ cv_id: cv.id, confirmed: true });
    expect(unauthenticated.status).toBe(401);

    const limitedCtx = createApplicationsApiTestContext({
      rateLimiter: createInMemoryApplicationRateLimiter({ maxRequests: 1 }),
    });
    const limitedSeeker = await seedApplicationsSeeker(
      limitedCtx,
      'lam.submit.limit@example.com',
    );
    const limitedEmp = await seedApplicationsEmployer(
      limitedCtx,
      'lam.submit.limit.hr@example.com',
    );
    const limitedJob = limitedCtx.repo.seedJob(limitedEmp.user.id);
    const limitedCv = limitedCtx.repo.seedCv(limitedSeeker.identity.seekerId);
    const first = await request(limitedCtx.app)
      .post(`/api/v1/jobs/${limitedJob.id}/applications`)
      .set('Cookie', limitedSeeker.auth.authedCookie)
      .set('X-CSRF-Token', limitedSeeker.auth.csrf)
      .send({ cv_id: limitedCv.id, confirmed: true });
    expect(first.status).toBe(201);
    const second = await request(limitedCtx.app)
      .post(`/api/v1/jobs/${limitedJob.id}/applications`)
      .set('Cookie', limitedSeeker.auth.authedCookie)
      .set('X-CSRF-Token', limitedSeeker.auth.csrf)
      .send({ cv_id: limitedCv.id, confirmed: true });
    expect(second.status).toBe(429);
    expect(second.headers['retry-after']).toBeDefined();
    expect(second.body.error.details[0].code).toBe('APPLICATION_SUBMIT_RATE_LIMITED');
    expect(limitedCtx.repo.applications.size).toBe(1);
  });
});

describe('T-LAM-06 API pelacakan seeker & daftar pelamar HR (FR-LAM-06, 12, 13)', () => {
  it('seeker hanya melihat lamaran dan riwayatnya sendiri beserta saran tindak lanjut', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'lam.track@example.com');
    const other = await seedApplicationsSeeker(ctx, 'lam.track.other@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'lam.track.hr@example.com');
    const jobA = ctx.repo.seedJob(employer.user.id, { title: 'Backend Engineer' });
    const jobB = ctx.repo.seedJob(employer.user.id, { title: 'Data Engineer' });
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const otherCv = ctx.repo.seedCv(other.identity.seekerId);

    const appOld = ctx.repo.seedApplication({
      jobId: jobA.id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
      status: 'submitted',
      appliedAt: new Date('2026-12-20T10:00:00.000Z'),
    });
    const appNew = ctx.repo.seedApplication({
      jobId: jobB.id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
      status: 'interview',
      appliedAt: new Date('2026-12-25T10:00:00.000Z'),
    });
    ctx.repo.seedApplication({
      jobId: jobA.id,
      seekerId: other.identity.seekerId,
      cvId: otherCv.id,
      appliedAt: new Date('2026-12-26T10:00:00.000Z'),
    });

    const list = await request(ctx.app)
      .get('/api/v1/me/applications')
      .set('Cookie', seeker.auth.authedCookie);
    expect(list.status).toBe(200);
    expect(list.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(list.body.data.map((item: { id: string }) => item.id)).toEqual([
      appNew.id,
      appOld.id,
    ]);

    const page = await request(ctx.app)
      .get('/api/v1/me/applications?page=2&limit=1')
      .set('Cookie', seeker.auth.authedCookie);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.data[0].id).toBe(appOld.id);
    expect(page.body.meta).toEqual({ page: 2, limit: 1, total: 2 });

    const detail = await request(ctx.app)
      .get(`/api/v1/me/applications/${appNew.id}`)
      .set('Cookie', seeker.auth.authedCookie);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      id: appNew.id,
      job_id: jobB.id,
      status: 'interview',
    });
    expect(detail.body.history).toHaveLength(1);
    expect(detail.body.history[0]).toMatchObject({
      application_id: appNew.id,
      status: 'submitted',
    });
    expect(
      detail.body.follow_up_suggestions.some((text: string) =>
        text.toLowerCase().includes('latihan wawancara'),
      ),
    ).toBe(true);

    const submittedDetail = await request(ctx.app)
      .get(`/api/v1/me/applications/${appOld.id}`)
      .set('Cookie', seeker.auth.authedCookie);
    expect(
      submittedDetail.body.follow_up_suggestions.some((text: string) =>
        text.includes('Pantau notifikasi'),
      ),
    ).toBe(true);

    const rejected = ctx.repo.seedApplication({
      jobId: ctx.repo.seedJob(employer.user.id).id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
      status: 'rejected',
    });
    const rejectedDetail = await request(ctx.app)
      .get(`/api/v1/me/applications/${rejected.id}`)
      .set('Cookie', seeker.auth.authedCookie);
    expect(
      rejectedDetail.body.follow_up_suggestions.some((text: string) =>
        text.includes('Tingkatkan skill gap'),
      ),
    ).toBe(true);

    const forbidden = await request(ctx.app)
      .get(`/api/v1/me/applications/${appNew.id}`)
      .set('Cookie', other.auth.authedCookie);
    expect(forbidden.status).toBe(403);

    const missing = await request(ctx.app)
      .get(`/api/v1/me/applications/${UUID_MISSING}`)
      .set('Cookie', seeker.auth.authedCookie);
    expect(missing.status).toBe(404);

    const invalidId = await request(ctx.app)
      .get('/api/v1/me/applications/bukan-uuid')
      .set('Cookie', seeker.auth.authedCookie);
    expect(invalidId.status).toBe(422);

    const wrongRole = await request(ctx.app)
      .get('/api/v1/me/applications')
      .set('Cookie', employer.auth.authedCookie);
    expect(wrongRole.status).toBe(403);

    const noProfile = await seedApplicationsSeeker(ctx, 'lam.track.noprofile@example.com', {
      withProfile: false,
    });
    const empty = await request(ctx.app)
      .get('/api/v1/me/applications')
      .set('Cookie', noProfile.auth.authedCookie);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ data: [], meta: { page: 1, limit: 20, total: 0 } });
  });

  it('HR pemilik melihat pelamar + skor + surat + klaim + signed URL CV, "belum dinilai" null bila skor belum ada', async () => {
    const ctx = createApplicationsApiTestContext();
    const owner = await seedApplicationsEmployer(ctx, 'lam.hrlist@example.com');
    const otherHr = await seedApplicationsEmployer(ctx, 'lam.hrlist.other@example.com');
    const seekerA = await seedApplicationsSeeker(ctx, 'lam.hrlist.a@example.com', {
      fullName: 'Andi',
    });
    const seekerB = await seedApplicationsSeeker(ctx, 'lam.hrlist.b@example.com', {
      fullName: 'Bela',
    });
    const job = ctx.repo.seedJob(owner.user.id, { title: 'Backend Engineer' });
    const cvA = ctx.repo.seedCv(seekerA.identity.seekerId, {
      fileUrl: 'bridge/cvs/cv-a/file',
    });
    const cvB = ctx.repo.seedCv(seekerB.identity.seekerId, {
      fileUrl: 'bridge/cvs/cv-b/file',
    });
    const claim = ctx.repo.seedClaim(cvA.id, {
      claimType: 'skill',
      claimText: 'Menguasai TypeScript',
      status: 'VERIFIED_CREDENTIAL',
    });
    const appA = ctx.repo.seedApplication({
      jobId: job.id,
      seekerId: seekerA.identity.seekerId,
      cvId: cvA.id,
      coverLetter: 'Surat Andi',
      appliedAt: new Date('2026-12-28T10:00:00.000Z'),
    });
    const appB = ctx.repo.seedApplication({
      jobId: job.id,
      seekerId: seekerB.identity.seekerId,
      cvId: cvB.id,
      appliedAt: new Date('2026-12-29T10:00:00.000Z'),
    });
    ctx.repo.seedMatchResult(job.id, seekerA.identity.seekerId, {
      totalScore: 84.5,
      coverage: 90,
      mandatoryStatus: 'all_met',
      summary: '1/1 indikator terisi.',
    });

    const res = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', owner.auth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(res.body.data.map((item: { application: { id: string } }) => item.application.id)).toEqual([
      appB.id,
      appA.id,
    ]);

    const itemA = res.body.data.find(
      (item: { application: { id: string } }) => item.application.id === appA.id,
    );
    expect(itemA).toMatchObject({
      application: {
        id: appA.id,
        cover_letter: 'Surat Andi',
        status: 'submitted',
      },
      seeker_summary: {
        id: seekerA.identity.seekerId,
        full_name: 'Andi',
      },
      match_result: {
        job_id: job.id,
        seeker_id: seekerA.identity.seekerId,
        total_score: 84.5,
        coverage: 90,
        mandatory_status: 'all_met',
        summary: '1/1 indikator terisi.',
      },
      cv_signed_url: 'https://signed.example/bridge/cvs/cv-a/file',
      cv_url_expires_at: new Date(ctx.clock.getTime() + 300_000).toISOString(),
    });
    expect(itemA.claims).toEqual([
      expect.objectContaining({
        id: claim.id,
        cv_id: cvA.id,
        claim_type: 'skill',
        claim_text: 'Menguasai TypeScript',
        status: 'VERIFIED_CREDENTIAL',
      }),
    ]);
    expect(itemA.seeker_summary).not.toHaveProperty('parsed_data');
    expect(itemA.application.cv_id).toBe(cvA.id);

    const itemB = res.body.data.find(
      (item: { application: { id: string } }) => item.application.id === appB.id,
    );
    expect(itemB.match_result).toBeNull();

    const page = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/applications?page=2&limit=1`)
      .set('Cookie', owner.auth.authedCookie);
    expect(page.status).toBe(200);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.data[0].application.id).toBe(appA.id);
    expect(page.body.meta).toEqual({ page: 2, limit: 1, total: 2 });

    const forbidden = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', otherHr.auth.authedCookie);
    expect(forbidden.status).toBe(403);

    const missingJob = await request(ctx.app)
      .get(`/api/v1/jobs/${UUID_MISSING}/applications`)
      .set('Cookie', owner.auth.authedCookie);
    expect(missingJob.status).toBe(404);

    const wrongRole = await request(ctx.app)
      .get(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seekerA.auth.authedCookie);
    expect(wrongRole.status).toBe(403);

    const unauthenticated = await request(ctx.app).get(
      `/api/v1/jobs/${job.id}/applications`,
    );
    expect(unauthenticated.status).toBe(401);

    const invalidJob = await request(ctx.app)
      .get('/api/v1/jobs/bukan-uuid/applications')
      .set('Cookie', owner.auth.authedCookie);
    expect(invalidJob.status).toBe(422);
  });
});

describe('T-LAM-05 API ubah status HR (state machine + audit + notifikasi, AC-14, AC-15)', () => {
  it('transisi sah menambah tepat 1 riwayat + 1 audit + notifikasi in-app/email', async () => {
    const ctx = createApplicationsApiTestContext();
    const owner = await seedApplicationsEmployer(ctx, 'lam.status.hr@example.com');
    const seeker = await seedApplicationsSeeker(ctx, 'lam.status.seeker@example.com', {
      fullName: 'Citra',
    });
    const job = ctx.repo.seedJob(owner.user.id, {
      title: 'Backend Engineer',
      companyName: 'PT Maju Jaya',
    });
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const application = ctx.repo.seedApplication({
      jobId: job.id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
    });
    const auditBefore = ctx.auditRepo.entries.length;

    const patch = (body: unknown) =>
      request(ctx.app)
        .patch(`/api/v1/applications/${application.id}/status`)
        .set('Cookie', owner.auth.authedCookie)
        .set('X-CSRF-Token', owner.auth.csrf)
        .send(body as object);

    const screening = await patch({ status: 'screening', note: 'Lolos seleksi berkas' });
    expect(screening.status).toBe(200);
    expect(screening.body.status).toBe('screening');
    expect(screening.body.history).toHaveLength(2);
    expect(screening.body.history[1]).toMatchObject({
      status: 'screening',
      changed_by: owner.user.id,
      note: 'Lolos seleksi berkas',
      changed_at: ctx.clock.toISOString(),
    });
    expect(ctx.repo.history.get(application.id)).toHaveLength(2);
    expect(ctx.auditRepo.entries).toHaveLength(auditBefore + 1);
    expect(ctx.auditRepo.entries.at(-1)).toMatchObject({
      userId: owner.user.id,
      action: AUDIT_ACTIONS.APPLICATION_STATUS_CHANGED,
      entity: 'applications',
      entityId: application.id,
      metadata: {
        application_id: application.id,
        job_id: job.id,
        status_from: 'submitted',
        status_to: 'screening',
      },
    });
    expect(ctx.notificationPort.inApp).toHaveLength(1);
    expect(ctx.notificationPort.inApp[0]).toMatchObject({
      userId: seeker.user.id,
      type: 'application.status_changed',
      data: {
        entity_id: application.id,
        job_id: job.id,
        status_from: 'submitted',
        status_to: 'screening',
      },
    });
    expect(ctx.notificationPort.emails).toHaveLength(1);
    expect(ctx.notificationPort.emails[0]).toMatchObject({
      to: 'lam.status.seeker@example.com',
      template: 'application_status_changed',
      type: 'application.status_changed',
      params: {
        jobTitle: 'Backend Engineer',
        companyName: 'PT Maju Jaya',
        seekerName: 'Citra',
        previousStatus: 'submitted',
        newStatus: 'screening',
        note: 'Lolos seleksi berkas',
      },
    });

    const interview = await patch({ status: 'interview' });
    expect(interview.status).toBe(200);
    expect(interview.body.status).toBe('interview');
    expect(interview.body.history).toHaveLength(3);
    expect(
      interview.body.follow_up_suggestions.some((text: string) =>
        text.includes('Siapkan latihan wawancara'),
      ),
    ).toBe(true);
    expect(ctx.auditRepo.entries).toHaveLength(auditBefore + 2);
    expect(ctx.notificationPort.inApp).toHaveLength(2);
    expect(ctx.notificationPort.emails).toHaveLength(2);

    const accepted = await patch({ status: 'accepted', note: 'Selamat bergabung' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.status).toBe('accepted');
    expect(accepted.body.history).toHaveLength(4);
    expect(ctx.auditRepo.entries).toHaveLength(auditBefore + 3);
    expect(ctx.notificationPort.inApp).toHaveLength(3);
    expect(ctx.notificationPort.emails).toHaveLength(3);
    expect(
      accepted.body.follow_up_suggestions.some((text: string) =>
        text.includes('penawaran resmi'),
      ),
    ).toBe(true);
  });

  it('menolak transisi tidak sah dan HR non-pemilik tanpa mengubah data (AC-14)', async () => {
    const ctx = createApplicationsApiTestContext();
    const owner = await seedApplicationsEmployer(ctx, 'lam.status.err@example.com');
    const otherHr = await seedApplicationsEmployer(ctx, 'lam.status.err.other@example.com');
    const seeker = await seedApplicationsSeeker(ctx, 'lam.status.err.seeker@example.com');
    const job = ctx.repo.seedJob(owner.user.id);
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);
    const application = ctx.repo.seedApplication({
      jobId: job.id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
    });

    const patch = (body: unknown, auth = owner.auth, appId = application.id) =>
      request(ctx.app)
        .patch(`/api/v1/applications/${appId}/status`)
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send(body as object);

    for (const invalid of [
      { status: 'interview' },
      { status: 'accepted' },
      { status: 'submitted' },
      { status: 'bukan_status' },
      { status: 'screening', extra: true },
    ]) {
      const res = await patch(invalid);
      expect(res.status).toBe(422);
    }
    const invalidTransition = await patch({ status: 'interview' });
    expect(invalidTransition.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    expect(ctx.repo.applications.get(application.id)?.status).toBe('submitted');
    expect(ctx.repo.history.get(application.id)).toHaveLength(1);
    expect(ctx.auditRepo.entries).toHaveLength(0);
    expect(ctx.notificationPort.inApp).toHaveLength(0);
    expect(ctx.notificationPort.emails).toHaveLength(0);

    const foreign = await patch({ status: 'screening' }, otherHr.auth);
    expect(foreign.status).toBe(403);
    expect(ctx.repo.applications.get(application.id)?.status).toBe('submitted');
    expect(ctx.repo.history.get(application.id)).toHaveLength(1);

    const wrongRole = await patch({ status: 'screening' }, seeker.auth);
    expect(wrongRole.status).toBe(403);

    const missing = await patch({ status: 'screening' }, owner.auth, UUID_MISSING);
    expect(missing.status).toBe(404);

    const invalidId = await patch({ status: 'screening' }, owner.auth, 'bukan-uuid');
    expect(invalidId.status).toBe(422);

    // rejected dari submitted sah, tetapi accepted → rejected dan rejected → apa pun ditolak.
    const rejected = await patch({ status: 'rejected', note: 'Tidak sesuai' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.status).toBe('rejected');
    expect(
      rejected.body.follow_up_suggestions.some((text: string) =>
        text.includes('Tingkatkan skill gap'),
      ),
    ).toBe(true);
    const afterRejected = await patch({ status: 'screening' });
    expect(afterRejected.status).toBe(422);
    expect(afterRejected.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const app2 = ctx.repo.seedApplication({
      jobId: ctx.repo.seedJob(owner.user.id).id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
    });
    const toInterview = await patch({ status: 'interview' }, owner.auth, app2.id);
    expect(toInterview.status).toBe(422);
    const toScreening = await patch({ status: 'screening' }, owner.auth, app2.id);
    expect(toScreening.status).toBe(200);
    const toAccepted = await patch({ status: 'accepted' }, owner.auth, app2.id);
    expect(toAccepted.status).toBe(422);
    const toInterview2 = await patch({ status: 'interview' }, owner.auth, app2.id);
    expect(toInterview2.status).toBe(200);
    const toAccepted2 = await patch({ status: 'accepted' }, owner.auth, app2.id);
    expect(toAccepted2.status).toBe(200);
    const acceptedToRejected = await patch({ status: 'rejected' }, owner.auth, app2.id);
    expect(acceptedToRejected.status).toBe(422);
    expect(acceptedToRejected.body.error.code).toBe('INVALID_STATUS_TRANSITION');
  });
});

describe('FE-BE-API-GAPS: GET /me/applications ringkasan & expected_salary per lamaran', () => {
  it('POST /jobs/:id/applications menyimpan expected_salary dan menolak nilai negatif', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'gaps.salary@example.com');
    const employer = await seedApplicationsEmployer(ctx, 'gaps.salary.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id);
    const cv = ctx.repo.seedCv(seeker.identity.seekerId);

    const ok = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        cv_id: cv.id,
        cover_letter: 'Halo tim HR',
        expected_salary: 15_000_000,
        confirmed: true,
      });
    expect(ok.status).toBe(201);
    expect(ok.body.expected_salary).toBe(15_000_000);
    expect(ctx.repo.applications.get(ok.body.id as string)?.expectedSalary).toBe(15_000_000);

    const invalid = await request(ctx.app)
      .post(`/api/v1/jobs/${job.id}/applications`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        cv_id: cv.id,
        expected_salary: -1,
        confirmed: true,
      });
    expect(invalid.status).toBe(422);
  });

  it('GET /me/applications menyertakan ringkasan lowongan, perusahaan, lokasi, nama CV, fit_score, expected_salary, dan history terbaru lebih dulu', async () => {
    const ctx = createApplicationsApiTestContext();
    const seeker = await seedApplicationsSeeker(ctx, 'gaps.applist@example.com', {
      fullName: 'Deco Akbar',
    });
    const employer = await seedApplicationsEmployer(ctx, 'gaps.applist.hr@example.com');
    const job = ctx.repo.seedJob(employer.user.id, {
      title: 'Software Engineer (Backend)',
      companyName: 'Google',
      location: 'Jakarta (Hybrid)',
    });
    const cv = ctx.repo.seedCv(seeker.identity.seekerId, {
      fileName: 'CV_Deco_Akbar_2026.pdf',
    });
    const app = ctx.repo.seedApplication({
      jobId: job.id,
      seekerId: seeker.identity.seekerId,
      cvId: cv.id,
      coverLetter: 'Yth. Tim Rekrutmen Google...',
      expectedSalary: 16_000_000,
      status: 'screening',
      appliedAt: new Date('2026-12-26T02:42:00.000Z'),
    });
    ctx.repo.seedMatchResult(job.id, seeker.identity.seekerId, { totalScore: 86 });
    ctx.repo.history.get(app.id)?.push({
      id: 'hist-screening',
      applicationId: app.id,
      status: 'screening',
      changedBy: employer.user.id,
      note: 'Profil teknis sesuai kualifikasi tahap awal.',
      changedAt: new Date('2026-12-26T03:15:00.000Z'),
    });

    const res = await request(ctx.app)
      .get('/api/v1/me/applications')
      .set('Cookie', seeker.auth.authedCookie);
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({
      id: app.id,
      job_id: job.id,
      seeker_id: seeker.identity.seekerId,
      cv_id: cv.id,
      job_title: 'Software Engineer (Backend)',
      company_name: 'Google',
      location: 'Jakarta (Hybrid)',
      cv_file_name: 'CV_Deco_Akbar_2026.pdf',
      fit_score: 86,
      expected_salary: 16_000_000,
      cover_letter: 'Yth. Tim Rekrutmen Google...',
      status: 'screening',
    });
    expect(res.body.data[0].history.map((item: { status: string }) => item.status)).toEqual([
      'screening',
      'submitted',
    ]);
    expect(res.body.data[0].history[0]).toMatchObject({
      application_id: app.id,
      status: 'screening',
      changed_by: employer.user.id,
      note: 'Profil teknis sesuai kualifikasi tahap awal.',
      changed_at: '2026-12-26T03:15:00.000Z',
    });
  });
});
