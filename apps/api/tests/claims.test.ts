import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { hashEvidenceToken } from '@bridge/core/claims';
import { createInMemoryEvidenceRateLimiter } from '../src/modules/claims/in-memory-evidence-rate-limiter.js';
import {
  createClaimsApiTestContext,
  seedClaimsSeeker,
  seedClaimsUser,
} from './helpers/in-memory-claims.js';

const UUID_MISSING = '00000000-0000-4000-8000-000000000000';

describe('T-CLM-03 API daftar klaim & tautan bukti (FR-CLM-01, FR-CLM-03)', () => {
  it('pemilik CV dan HR pelamar dapat melihat daftar klaim; pihak lain ditolak', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.list.seeker@example.com', {
      seekerName: 'Budi Santoso',
    });
    const otherSeeker = await seedClaimsSeeker(ctx, 'claim.list.other@example.com');
    const hr = await seedClaimsUser(ctx, 'claim.list.hr@example.com', 'employer');
    const otherHr = await seedClaimsUser(ctx, 'claim.list.otherhr@example.com', 'employer');

    const claim = ctx.repo.seedClaim({
      cvId: seeker.cv.id,
      claimText: 'Menguasai TypeScript',
      sourceQuote: 'TypeScript 5 tahun',
      status: 'UNVERIFIED_CLAIM',
    });
    ctx.repo.grantHrAccess(hr.user.id, seeker.cv.id);

    const ownerRes = await request(ctx.app)
      .get(`/api/v1/cvs/${seeker.cv.id}/claims`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.data).toHaveLength(1);
    expect(ownerRes.body.data[0]).toMatchObject({
      id: claim.id,
      cv_id: seeker.cv.id,
      claim_type: 'skill',
      claim_text: 'Menguasai TypeScript',
      source_quote: 'TypeScript 5 tahun',
      status: 'UNVERIFIED_CLAIM',
      proof_url: null,
      verified_at: null,
    });
    expect(typeof ownerRes.body.data[0].created_at).toBe('string');

    const hrRes = await request(ctx.app)
      .get(`/api/v1/cvs/${seeker.cv.id}/claims`)
      .set('Cookie', hr.auth.accessCookie);
    expect(hrRes.status).toBe(200);
    expect(hrRes.body.data).toHaveLength(1);

    const otherSeekerRes = await request(ctx.app)
      .get(`/api/v1/cvs/${seeker.cv.id}/claims`)
      .set('Cookie', otherSeeker.auth.accessCookie);
    expect(otherSeekerRes.status).toBe(403);

    const otherHrRes = await request(ctx.app)
      .get(`/api/v1/cvs/${seeker.cv.id}/claims`)
      .set('Cookie', otherHr.auth.accessCookie);
    expect(otherHrRes.status).toBe(403);

    const missingRes = await request(ctx.app)
      .get(`/api/v1/cvs/${UUID_MISSING}/claims`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(missingRes.status).toBe(404);

    const noAuthRes = await request(ctx.app).get(`/api/v1/cvs/${seeker.cv.id}/claims`);
    expect(noAuthRes.status).toBe(401);
  });

  it('menambah tautan bukti https memvalidasi URL/ownership dan mencatat audit claim.proof_added', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.proof.seeker@example.com');
    const otherSeeker = await seedClaimsSeeker(ctx, 'claim.proof.other@example.com');
    const employer = await seedClaimsUser(ctx, 'claim.proof.hr@example.com', 'employer');
    const claim = ctx.repo.seedClaim({
      cvId: seeker.cv.id,
      claimText: 'Sertifikasi AWS',
      status: 'UNVERIFIED_CLAIM',
    });

    const okRes = await request(ctx.app)
      .put(`/api/v1/claims/${claim.id}/proof`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ proof_url: 'https://example.com/sertifikat-aws' });
    expect(okRes.status).toBe(200);
    expect(okRes.body).toMatchObject({
      id: claim.id,
      status: 'PROOF_LINK',
      proof_url: 'https://example.com/sertifikat-aws',
      verified_at: null,
    });
    expect(ctx.repo.claims.get(claim.id)?.status).toBe('PROOF_LINK');
    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: seeker.user.id,
      action: AUDIT_ACTIONS.CLAIM_PROOF_ADDED,
      entity: 'cv_claims',
      entityId: claim.id,
      metadata: {
        claim_id: claim.id,
        cv_id: seeker.cv.id,
        status_from: 'UNVERIFIED_CLAIM',
        status_to: 'PROOF_LINK',
      },
    });
    expect(JSON.stringify(ctx.auditRepo.entries[0]?.metadata)).not.toContain(
      'https://example.com/sertifikat-aws',
    );

    const httpRes = await request(ctx.app)
      .put(`/api/v1/claims/${claim.id}/proof`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ proof_url: 'http://example.com/sertifikat' });
    expect(httpRes.status).toBe(422);

    const credentialRes = await request(ctx.app)
      .put(`/api/v1/claims/${claim.id}/proof`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ proof_url: 'https://user:pass@example.com/sertifikat' });
    expect(credentialRes.status).toBe(422);

    const otherRes = await request(ctx.app)
      .put(`/api/v1/claims/${claim.id}/proof`)
      .set('Cookie', otherSeeker.auth.authedCookie)
      .set('X-CSRF-Token', otherSeeker.auth.csrf)
      .send({ proof_url: 'https://example.com/sertifikat-lain' });
    expect(otherRes.status).toBe(403);

    const missingRes = await request(ctx.app)
      .put(`/api/v1/claims/${UUID_MISSING}/proof`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ proof_url: 'https://example.com/sertifikat' });
    expect(missingRes.status).toBe(404);

    const wrongRoleRes = await request(ctx.app)
      .put(`/api/v1/claims/${claim.id}/proof`)
      .set('Cookie', employer.auth.authedCookie)
      .set('X-CSRF-Token', employer.auth.csrf)
      .send({ proof_url: 'https://example.com/sertifikat' });
    expect(wrongRoleRes.status).toBe(403);
  });
});

describe('T-CLM-04 API permintaan bukti: draft → approve → job send_evidence_request', () => {
  it('draft 201 belum mengirim email; approve membuat token sekali pakai, hash, expiry 7 hari, audit, dan notifikasi in-app', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.evidence.seeker@example.com');
    const otherSeeker = await seedClaimsSeeker(ctx, 'claim.evidence.other@example.com');
    const claim = ctx.repo.seedClaim({
      cvId: seeker.cv.id,
      claimText: 'Backend Engineer di PT Teknologi',
      claimType: 'experience',
    });

    const draftRes = await request(ctx.app)
      .post(`/api/v1/claims/${claim.id}/evidence-requests`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        reference_name: 'Andi Wijaya',
        reference_email: 'andi@example.com',
        message: 'Mohon konfirmasi pengalaman kerja',
      });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body).toMatchObject({
      claim_id: claim.id,
      reference_name: 'Andi Wijaya',
      reference_email: 'andi@example.com',
      message: 'Mohon konfirmasi pengalaman kerja',
      status: 'draft',
      expires_at: null,
      sent_at: null,
      responded_at: null,
      response: null,
    });
    expect(draftRes.body).not.toHaveProperty('token_hash');
    expect(draftRes.body).not.toHaveProperty('tokenHash');
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.notificationPort.emails).toHaveLength(0);
    expect(ctx.notificationPort.inApp).toHaveLength(0);

    const invalidRes = await request(ctx.app)
      .post(`/api/v1/claims/${claim.id}/evidence-requests`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ reference_name: 'Andi', reference_email: 'bukan-email' });
    expect(invalidRes.status).toBe(422);

    const otherDraftRes = await request(ctx.app)
      .post(`/api/v1/claims/${claim.id}/evidence-requests`)
      .set('Cookie', otherSeeker.auth.authedCookie)
      .set('X-CSRF-Token', otherSeeker.auth.csrf)
      .send({ reference_name: 'Andi', reference_email: 'andi@example.com' });
    expect(otherDraftRes.status).toBe(403);

    const approveRes = await request(ctx.app)
      .post(`/api/v1/evidence-requests/${draftRes.body.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(approveRes.status).toBe(202);
    expect(approveRes.body).toEqual({ task_id: 'task-1' });

    const stored = ctx.repo.evidenceRequests.get(draftRes.body.id)!;
    expect(stored.status).toBe('sent');
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.sentAt?.toISOString()).toBe(ctx.clock.toISOString());
    expect(stored.expiresAt?.toISOString()).toBe(
      new Date(ctx.clock.getTime() + 7 * 86_400_000).toISOString(),
    );

    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    const job = ctx.taskQueue.enqueued[0]!;
    expect(job.name).toBe('send_evidence_request');
    const payload = job.payload as {
      evidenceRequestId: string;
      claimId: string;
      seekerId: string;
      token: string;
    };
    expect(payload).toMatchObject({
      evidenceRequestId: draftRes.body.id,
      claimId: claim.id,
      seekerId: seeker.cv.seekerId,
    });
    expect(payload.token).not.toBe(stored.tokenHash);
    expect(hashEvidenceToken(payload.token)).toBe(stored.tokenHash);

    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: seeker.user.id,
      action: AUDIT_ACTIONS.CLAIM_EVIDENCE_REQUESTED,
      entity: 'cv_claims',
      entityId: claim.id,
      metadata: {
        claim_id: claim.id,
        evidence_request_id: draftRes.body.id,
        status_from: 'draft',
        status_to: 'sent',
      },
    });
    expect(JSON.stringify(ctx.auditRepo.entries[0])).not.toContain(payload.token);

    expect(ctx.notificationPort.inApp).toHaveLength(1);
    expect(ctx.notificationPort.inApp[0]).toMatchObject({
      userId: seeker.user.id,
      type: 'claim.evidence_requested',
      data: { entity_id: draftRes.body.id, claim_id: claim.id, status: 'sent' },
    });
    expect(ctx.notificationPort.emails).toHaveLength(0);

    const repeatRes = await request(ctx.app)
      .post(`/api/v1/evidence-requests/${draftRes.body.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(repeatRes.status).toBe(409);

    const otherApproveRes = await request(ctx.app)
      .post(`/api/v1/evidence-requests/${draftRes.body.id}/approve`)
      .set('Cookie', otherSeeker.auth.authedCookie)
      .set('X-CSRF-Token', otherSeeker.auth.csrf);
    expect(otherApproveRes.status).toBe(403);

    const missingApproveRes = await request(ctx.app)
      .post(`/api/v1/evidence-requests/${UUID_MISSING}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(missingApproveRes.status).toBe(404);
  });

  it('mengembalikan status draft bila enqueue gagal', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.evidence.fail@example.com');
    const claim = ctx.repo.seedClaim({ cvId: seeker.cv.id });

    const draftRes = await request(ctx.app)
      .post(`/api/v1/claims/${claim.id}/evidence-requests`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ reference_name: 'Andi', reference_email: 'andi@example.com' });
    expect(draftRes.status).toBe(201);

    ctx.taskQueue.failNext = true;
    const approveRes = await request(ctx.app)
      .post(`/api/v1/evidence-requests/${draftRes.body.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(approveRes.status).toBe(500);

    const stored = ctx.repo.evidenceRequests.get(draftRes.body.id)!;
    expect(stored.status).toBe('draft');
    expect(stored.tokenHash).toBeNull();
    expect(stored.expiresAt).toBeNull();
    expect(stored.sentAt).toBeNull();
    expect(ctx.auditRepo.entries).toHaveLength(0);
    expect(ctx.notificationPort.inApp).toHaveLength(0);
  });
});

describe('T-CLM-05 endpoint publik referensi /evidence/{token} (FR-CLM-05)', () => {
  async function createApprovedEvidenceToken(
    ctx: ReturnType<typeof createClaimsApiTestContext>,
    seeker: Awaited<ReturnType<typeof seedClaimsSeeker>>,
  ): Promise<{ claimId: string; requestId: string; token: string }> {
    const claim = ctx.repo.seedClaim({
      cvId: seeker.cv.id,
      claimText: 'Menguasai TypeScript dan Node.js',
    });
    const draftRes = await request(ctx.app)
      .post(`/api/v1/claims/${claim.id}/evidence-requests`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({
        reference_name: 'Andi Wijaya',
        reference_email: 'andi@example.com',
        message: 'Mohon konfirmasi',
      });
    expect(draftRes.status).toBe(201);
    const approveRes = await request(ctx.app)
      .post(`/api/v1/evidence-requests/${draftRes.body.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(approveRes.status).toBe(202);
    const job = ctx.taskQueue.enqueued[ctx.taskQueue.enqueued.length - 1]!;
    const token = (job.payload as { token: string }).token;
    return { claimId: claim.id, requestId: draftRes.body.id as string, token };
  }

  it('GET publik menampilkan info minimal; respond menyimpan jawaban, sekali pakai, dan status klaim maksimal PROOF_LINK', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.public.seeker@example.com', {
      seekerName: 'Budi Santoso',
    });
    const { claimId, requestId, token } = await createApprovedEvidenceToken(ctx, seeker);

    const getRes = await request(ctx.app).get(`/api/v1/evidence/${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body).toEqual({
      requester_name: 'Budi Santoso',
      message: 'Menguasai TypeScript dan Node.js',
      status: 'sent',
      expires_at: new Date(ctx.clock.getTime() + 7 * 86_400_000).toISOString(),
    });
    expect(JSON.stringify(getRes.body)).not.toContain('andi@example.com');

    const unknownRes = await request(ctx.app).get('/api/v1/evidence/token-tidak-ada');
    expect(unknownRes.status).toBe(404);

    // POST publik tanpa cookie/CSRF (dikecualikan CSRF) menyimpan jawaban.
    const respondRes = await request(ctx.app)
      .post(`/api/v1/evidence/${token}`)
      .send({
        decision: 'respond',
        note: 'Benar, saya atasannya langsung',
        evidence_text: 'Andi bekerja sebagai Backend Engineer di PT Teknologi.',
      });
    expect(respondRes.status).toBe(200);
    expect(respondRes.body).toEqual({
      status: 'responded',
      responded_at: ctx.clock.toISOString(),
    });

    const stored = ctx.repo.evidenceRequests.get(requestId)!;
    expect(stored.status).toBe('responded');
    expect(stored.respondedAt?.toISOString()).toBe(ctx.clock.toISOString());
    expect(stored.response).toMatchObject({
      decision: 'respond',
      note: 'Benar, saya atasannya langsung',
      evidence_text: 'Andi bekerja sebagai Backend Engineer di PT Teknologi.',
    });
    // Bukti dari referensi tidak otomatis menjadi VERIFIED_CREDENTIAL.
    expect(ctx.repo.claims.get(claimId)?.status).toBe('PROOF_LINK');
    const statusAudit = ctx.auditRepo.entries.find(
      (entry) => entry.action === AUDIT_ACTIONS.CLAIM_STATUS_CHANGED,
    );
    expect(statusAudit).toMatchObject({
      userId: null,
      entity: 'cv_claims',
      entityId: claimId,
      metadata: {
        claim_id: claimId,
        evidence_request_id: requestId,
        status_from: 'UNVERIFIED_CLAIM',
        status_to: 'PROOF_LINK',
      },
    });

    const secondGet = await request(ctx.app).get(`/api/v1/evidence/${token}`);
    expect(secondGet.status).toBe(410);
    expect(secondGet.body.error.code).toBe('GONE');

    const secondPost = await request(ctx.app)
      .post(`/api/v1/evidence/${token}`)
      .send({ decision: 'decline' });
    expect(secondPost.status).toBe(410);
    expect(ctx.repo.evidenceRequests.get(requestId)?.response).toMatchObject({
      decision: 'respond',
    });
  });

  it('respond tanpa evidence_text tidak menaikkan status klaim; decline menyimpan status declined', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.public.decline@example.com');

    const first = await createApprovedEvidenceToken(ctx, seeker);
    const respondNoEvidence = await request(ctx.app)
      .post(`/api/v1/evidence/${first.token}`)
      .send({ decision: 'respond', note: 'Konfirmasi tanpa teks bukti' });
    expect(respondNoEvidence.status).toBe(200);
    expect(ctx.repo.claims.get(first.claimId)?.status).toBe('UNVERIFIED_CLAIM');

    const second = await createApprovedEvidenceToken(ctx, seeker);
    const declineRes = await request(ctx.app)
      .post(`/api/v1/evidence/${second.token}`)
      .send({ decision: 'decline', note: 'Tidak mengenali permintaan ini' });
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.status).toBe('declined');
    expect(ctx.repo.claims.get(second.claimId)?.status).toBe('UNVERIFIED_CLAIM');
    expect(ctx.repo.evidenceRequests.get(second.requestId)?.status).toBe('declined');

    const invalidRes = await request(ctx.app)
      .post(`/api/v1/evidence/${second.token}`)
      .send({ decision: 'maybe' });
    expect(invalidRes.status).toBe(422);
  });

  it('token kedaluwarsa ditandai expired dan ditolak 410; endpoint publik dibatasi rate limit 429', async () => {
    const ctx = createClaimsApiTestContext();
    const seeker = await seedClaimsSeeker(ctx, 'claim.public.expired@example.com');
    const claim = ctx.repo.seedClaim({ cvId: seeker.cv.id });
    const expiredToken = 'token-kedaluwarsa-uji';
    const expired = ctx.repo.seedEvidenceRequest({
      claimId: claim.id,
      status: 'sent',
      tokenHash: hashEvidenceToken(expiredToken),
      expiresAt: new Date(ctx.clock.getTime() - 1000),
      sentAt: new Date(ctx.clock.getTime() - 8 * 86_400_000),
    });

    const getExpired = await request(ctx.app).get(`/api/v1/evidence/${expiredToken}`);
    expect(getExpired.status).toBe(410);
    expect(ctx.repo.evidenceRequests.get(expired.id)?.status).toBe('expired');

    const postExpired = await request(ctx.app)
      .post(`/api/v1/evidence/${expiredToken}`)
      .send({ decision: 'respond' });
    expect(postExpired.status).toBe(410);

    const limitedCtx = createClaimsApiTestContext({
      rateLimiter: createInMemoryEvidenceRateLimiter({
        maxRequests: 1,
        windowSeconds: 60,
        now: () => new Date('2026-12-30T10:00:00.000Z'),
      }),
    });
    const first = await request(limitedCtx.app).get('/api/v1/evidence/token-apa-saja');
    expect(first.status).toBe(404);
    const second = await request(limitedCtx.app).get('/api/v1/evidence/token-apa-saja');
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('RATE_LIMITED');
    expect(second.headers['retry-after']).toBeDefined();
    expect(second.body.error.details[0]).toMatchObject({
      field: 'token',
      code: 'EVIDENCE_RATE_LIMITED',
    });
  });
});
