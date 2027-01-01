import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createProfilesTestContext,
  loginTestUser,
  seedProfilesTestUser,
  type ProfilesTestContext,
} from './helpers/in-memory-profiles.js';

describe('T-PRF-05 profil perusahaan, verifikasi, notifikasi, dan akses HR (FR-PRF-09..13)', () => {
  let ctx: ProfilesTestContext;

  beforeEach(() => {
    ctx = createProfilesTestContext();
  });

  it('GET/PUT /company: satu perusahaan per employer, status verifikasi tidak berubah lewat PUT, RBAC & validasi', async () => {
    const employer = await seedProfilesTestUser(ctx, 'company.e1@example.com', 'employer', {
      createProfile: false,
    });
    const seeker = await seedProfilesTestUser(ctx, 'company.s1@example.com', 'seeker');
    const auth = await loginTestUser(ctx.app, 'company.e1@example.com');
    const seekerAuth = await loginTestUser(ctx.app, 'company.s1@example.com');
    expect(seeker.id).toBeTruthy();

    const notFound = await request(ctx.app)
      .get('/api/v1/company')
      .set('Cookie', auth.accessCookie);
    expect(notFound.status).toBe(404);

    const created = await request(ctx.app)
      .put('/api/v1/company')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({
        name: 'PT Maju Jaya',
        industry: 'Teknologi',
        location: 'Jakarta',
        description: 'Perusahaan rintisan',
      });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      owner_user_id: employer.id,
      name: 'PT Maju Jaya',
      industry: 'Teknologi',
      location: 'Jakarta',
      description: 'Perusahaan rintisan',
      verification_status: 'pending',
      verification_reason: null,
      created_at: ctx.clock.toISOString(),
    });
    const companyId = created.body.id as string;

    const updated = await request(ctx.app)
      .put('/api/v1/company')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({
        name: 'PT Maju Jaya Tbk',
        industry: 'Teknologi',
        location: 'Bandung',
        description: null,
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: companyId,
      owner_user_id: employer.id,
      name: 'PT Maju Jaya Tbk',
      location: 'Bandung',
      description: null,
    });
    expect(ctx.profilesRepo.companies.filter((c) => c.ownerUserId === employer.id)).toHaveLength(1);

    const fetched = await request(ctx.app)
      .get('/api/v1/company')
      .set('Cookie', auth.accessCookie);
    expect(fetched.status).toBe(200);
    expect(fetched.body.name).toBe('PT Maju Jaya Tbk');

    const invalid = await request(ctx.app)
      .put('/api/v1/company')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ name: '   ' });
    expect(invalid.status).toBe(422);

    const forbidden = await request(ctx.app)
      .get('/api/v1/company')
      .set('Cookie', seekerAuth.accessCookie);
    expect(forbidden.status).toBe(403);
  });

  it('alur pengajuan verifikasi pending → rejected → resubmit pending → verified + audit + notifikasi', async () => {
    const admin = await seedProfilesTestUser(ctx, 'verify.admin@example.com', 'admin');
    const employer = await seedProfilesTestUser(ctx, 'verify.emp@example.com', 'employer');
    const adminAuth = await loginTestUser(ctx.app, admin.email);
    const employerAuth = await loginTestUser(ctx.app, employer.email);
    const company = ctx.profilesRepo.companies.find((c) => c.ownerUserId === employer.id)!;

    // Perusahaan kosong hasil registrasi belum boleh diajukan.
    const incomplete = await request(ctx.app)
      .post('/api/v1/company/verification')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf);
    expect(incomplete.status).toBe(422);
    expect(incomplete.body.error.details[0].code).toBe('profile_incomplete');

    await request(ctx.app)
      .put('/api/v1/company')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({ name: 'PT Maju Jaya', industry: 'Teknologi', location: 'Jakarta' })
      .expect(200);

    const submitted = await request(ctx.app)
      .post('/api/v1/company/verification')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf);
    expect(submitted.status).toBe(200);
    expect(submitted.body).toMatchObject({
      id: company.id,
      verification_status: 'pending',
      verification_reason: null,
    });
    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: employer.id,
      action: 'company.verification_submitted',
      entity: 'companies',
      entityId: company.id,
      metadata: { status_from: 'pending', status_to: 'pending' },
    });

    // Ajukan ulang saat sudah pending tetap 200 idempoten.
    const resubmitPending = await request(ctx.app)
      .post('/api/v1/company/verification')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf);
    expect(resubmitPending.status).toBe(200);
    expect(resubmitPending.body.verification_status).toBe('pending');

    // Admin melihat antrean pending.
    const pendingList = await request(ctx.app)
      .get('/api/v1/admin/verifications?status=pending')
      .set('Cookie', adminAuth.accessCookie);
    expect(pendingList.status).toBe(200);
    expect(pendingList.body.meta).toEqual({ page: 1, limit: 20, total: 1 });
    expect(pendingList.body.data[0]).toMatchObject({
      id: company.id,
      name: 'PT Maju Jaya',
      verification_status: 'pending',
    });

    const forbiddenList = await request(ctx.app)
      .get('/api/v1/admin/verifications')
      .set('Cookie', employerAuth.accessCookie);
    expect(forbiddenList.status).toBe(403);

    const invalidStatusQuery = await request(ctx.app)
      .get('/api/v1/admin/verifications?status=unknown')
      .set('Cookie', adminAuth.accessCookie);
    expect(invalidStatusQuery.status).toBe(422);

    // Admin menolak dengan alasan.
    const rejected = await request(ctx.app)
      .patch(`/api/v1/admin/verifications/${company.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('X-Request-ID', 'req-verify-reject')
      .send({ decision: 'rejected', reason: 'Dokumen legalitas belum lengkap' });
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({
      id: company.id,
      verification_status: 'rejected',
      verification_reason: 'Dokumen legalitas belum lengkap',
    });

    expect(ctx.auditRepo.entries.at(-1)).toMatchObject({
      userId: admin.id,
      action: 'company.verification_decided',
      entity: 'companies',
      entityId: company.id,
      metadata: {
        status_from: 'pending',
        status_to: 'rejected',
        decision: 'rejected',
        has_reason: true,
      },
    });
    expect(ctx.notifier.calls).toHaveLength(1);
    expect(ctx.notifier.calls[0]).toMatchObject({
      userId: employer.id,
      companyId: company.id,
      companyName: 'PT Maju Jaya',
      status: 'rejected',
      reason: 'Dokumen legalitas belum lengkap',
      recipientEmail: employer.email,
      idempotencyKey: `company.verification_decided:${company.id}:rejected:${employer.email}`,
      dashboardUrl: 'https://app.bridge.id/hr/company',
      requestId: 'req-verify-reject',
    });

    // Employer memperbaiki data lalu mengajukan ulang → status kembali pending, alasan dibersihkan.
    await request(ctx.app)
      .put('/api/v1/company')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({ name: 'PT Maju Jaya Tbk', industry: 'Teknologi', location: 'Jakarta' })
      .expect(200);
    const resubmitted = await request(ctx.app)
      .post('/api/v1/company/verification')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf);
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body).toMatchObject({
      verification_status: 'pending',
      verification_reason: null,
    });
    expect(ctx.auditRepo.entries.at(-1)).toMatchObject({
      action: 'company.verification_submitted',
      metadata: { status_from: 'rejected', status_to: 'pending' },
    });

    // Admin menyetujui tanpa alasan → reason null, notifikasi verified terkirim.
    const verified = await request(ctx.app)
      .patch(`/api/v1/admin/verifications/${company.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .set('X-Request-ID', 'req-verify-approve')
      .send({ decision: 'verified' });
    expect(verified.status).toBe(200);
    expect(verified.body).toMatchObject({
      verification_status: 'verified',
      verification_reason: null,
    });
    expect(ctx.notifier.calls).toHaveLength(2);
    expect(ctx.notifier.calls[1]).toMatchObject({
      userId: employer.id,
      companyId: company.id,
      status: 'verified',
      recipientEmail: employer.email,
      idempotencyKey: `company.verification_decided:${company.id}:verified:${employer.email}`,
      requestId: 'req-verify-approve',
    });
    expect(ctx.notifier.calls[1].reason).toBeUndefined();
    expect(ctx.auditRepo.entries.at(-1)).toMatchObject({
      userId: admin.id,
      action: 'company.verification_decided',
      metadata: {
        status_from: 'pending',
        status_to: 'verified',
        decision: 'verified',
        has_reason: false,
      },
    });

    // Pengajuan ulang setelah verified ditolak 409.
    const submitVerified = await request(ctx.app)
      .post('/api/v1/company/verification')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf);
    expect(submitVerified.status).toBe(409);
    expect(submitVerified.body.error.code).toBe('CONFLICT');

    // Daftar verified & filter.
    const verifiedList = await request(ctx.app)
      .get('/api/v1/admin/verifications?status=verified')
      .set('Cookie', adminAuth.accessCookie);
    expect(verifiedList.status).toBe(200);
    expect(verifiedList.body.data.map((item: { id: string }) => item.id)).toEqual([company.id]);
    const pendingEmpty = await request(ctx.app)
      .get('/api/v1/admin/verifications?status=pending')
      .set('Cookie', adminAuth.accessCookie);
    expect(pendingEmpty.body.data).toEqual([]);

    // Validasi keputusan & 404.
    for (const body of [{ decision: 'pending' }, {}, { decision: 'rejected', reason: 123 }]) {
      const res = await request(ctx.app)
        .patch(`/api/v1/admin/verifications/${company.id}`)
        .set('Cookie', adminAuth.authedCookie)
        .set('X-CSRF-Token', adminAuth.csrf)
        .send(body);
      expect(res.status).toBe(422);
    }
    const missing = await request(ctx.app)
      .patch('/api/v1/admin/verifications/00000000-0000-4000-8000-000000000000')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ decision: 'verified' });
    expect(missing.status).toBe(404);
    const forbiddenDecision = await request(ctx.app)
      .patch(`/api/v1/admin/verifications/${company.id}`)
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({ decision: 'verified' });
    expect(forbiddenDecision.status).toBe(403);
  });

  it('kegagalan notifikasi tidak menggagalkan keputusan verifikasi', async () => {
    const admin = await seedProfilesTestUser(ctx, 'notif.admin@example.com', 'admin');
    const employer = await seedProfilesTestUser(ctx, 'notif.emp@example.com', 'employer');
    const adminAuth = await loginTestUser(ctx.app, admin.email);
    const company = ctx.profilesRepo.companies.find((c) => c.ownerUserId === employer.id)!;
    ctx.notifier.shouldThrow = true;

    const res = await request(ctx.app)
      .patch(`/api/v1/admin/verifications/${company.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ decision: 'verified' });
    expect(res.status).toBe(200);
    expect(res.body.verification_status).toBe('verified');
    expect(ctx.notifier.calls).toHaveLength(1);
    expect(ctx.auditRepo.entries.at(-1)?.action).toBe('company.verification_decided');
  });

  it('GET /seekers/{id}: HR hanya boleh melihat pelamar lowongannya atau profil is_searchable=true (FR-PRF-13, AC-04)', async () => {
    const employerA = await seedProfilesTestUser(ctx, 'hr.a@example.com', 'employer');
    const employerB = await seedProfilesTestUser(ctx, 'hr.b@example.com', 'employer');
    const seeker1 = await seedProfilesTestUser(ctx, 'seeker1.hr@example.com', 'seeker');
    const seeker2 = await seedProfilesTestUser(ctx, 'seeker2.hr@example.com', 'seeker');
    const hrA = await loginTestUser(ctx.app, employerA.email);
    const hrB = await loginTestUser(ctx.app, employerB.email);
    const seeker1Auth = await loginTestUser(ctx.app, seeker1.email);
    const profile1 = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seeker1.id)!;
    const profile2 = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seeker2.id)!;

    // Default false: bukan pelamar → 403 untuk semua HR.
    expect(profile1.isSearchable).toBe(false);
    const deniedA = await request(ctx.app)
      .get(`/api/v1/seekers/${profile1.id}`)
      .set('Cookie', hrA.accessCookie);
    expect(deniedA.status).toBe(403);
    expect(deniedA.body.error.code).toBe('FORBIDDEN');

    // Pelamar ke lowongan perusahaan HR A → boleh melihat meski is_searchable=false.
    ctx.profilesRepo.applications.push({
      seekerProfileId: profile2.id,
      hrUserId: employerA.id,
    });
    const applicantAllowed = await request(ctx.app)
      .get(`/api/v1/seekers/${profile2.id}`)
      .set('Cookie', hrA.accessCookie);
    expect(applicantAllowed.status).toBe(200);
    expect(applicantAllowed.body).toMatchObject({
      id: profile2.id,
      user_id: seeker2.id,
      is_searchable: false,
    });

    // HR B bukan pemilik lowongan tempat kandidat melamar → 403.
    const deniedB = await request(ctx.app)
      .get(`/api/v1/seekers/${profile2.id}`)
      .set('Cookie', hrB.accessCookie);
    expect(deniedB.status).toBe(403);

    // Kandidat menyalakan is_searchable → semua HR boleh melihat.
    await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', seeker1Auth.authedCookie)
      .set('X-CSRF-Token', seeker1Auth.csrf)
      .send({ is_searchable: true })
      .expect(200);
    const searchableAllowed = await request(ctx.app)
      .get(`/api/v1/seekers/${profile1.id}`)
      .set('Cookie', hrB.accessCookie);
    expect(searchableAllowed.status).toBe(200);
    expect(searchableAllowed.body).toMatchObject({
      id: profile1.id,
      is_searchable: true,
    });

    // Menarik visibilitas → kembali 403 bagi HR yang tidak berhak.
    await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', seeker1Auth.authedCookie)
      .set('X-CSRF-Token', seeker1Auth.csrf)
      .send({ is_searchable: false })
      .expect(200);
    const deniedAfterWithdraw = await request(ctx.app)
      .get(`/api/v1/seekers/${profile1.id}`)
      .set('Cookie', hrB.accessCookie);
    expect(deniedAfterWithdraw.status).toBe(403);

    const notFound = await request(ctx.app)
      .get('/api/v1/seekers/00000000-0000-4000-8000-000000000000')
      .set('Cookie', hrA.accessCookie);
    expect(notFound.status).toBe(404);

    const invalidUuid = await request(ctx.app)
      .get('/api/v1/seekers/bukan-uuid')
      .set('Cookie', hrA.accessCookie);
    expect(invalidUuid.status).toBe(422);

    const seekerForbidden = await request(ctx.app)
      .get(`/api/v1/seekers/${profile1.id}`)
      .set('Cookie', seeker1Auth.accessCookie);
    expect(seekerForbidden.status).toBe(403);
  });
});

describe('FE-BE-API-GAPS: POST /company/logo unggah logo perusahaan', () => {
  let ctx: ProfilesTestContext;

  beforeEach(() => {
    ctx = createProfilesTestContext();
  });

  it('mengunggah PNG/SVG valid, menyimpan logo_url, mencatat audit, serta menolak format/ukuran/RBAC salah', async () => {
    const employer = await seedProfilesTestUser(ctx, 'logo.emp@example.com', 'employer');
    const seeker = await seedProfilesTestUser(ctx, 'logo.seeker@example.com', 'seeker');
    const employerAuth = await loginTestUser(ctx.app, employer.email);
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    const company = ctx.profilesRepo.companies.find((item) => item.ownerUserId === employer.id)!;

    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00,
    ]);
    const uploaded = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .attach('file', pngBuffer, {
        filename: 'logo-perusahaan.png',
        contentType: 'image/png',
      });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body).toEqual({
      id: company.id,
      logo_url: `https://cdn.bridge.id/companies/${company.id}/logo.webp`,
      updated_at: ctx.clock.toISOString(),
    });
    expect(ctx.logoStorage.uploads).toEqual([
      { companyId: company.id, originalName: 'logo-perusahaan.png', mimeType: 'image/png' },
    ]);
    expect(ctx.profilesRepo.companies.find((item) => item.id === company.id)?.logoUrl).toBe(
      uploaded.body.logo_url,
    );
    expect(ctx.auditRepo.entries.at(-1)).toMatchObject({
      userId: employer.id,
      action: 'company.logo_updated',
      entity: 'companies',
      entityId: company.id,
      metadata: { company_id: company.id, has_logo_url: true },
    });

    const companyRes = await request(ctx.app)
      .get('/api/v1/company')
      .set('Cookie', employerAuth.accessCookie);
    expect(companyRes.status).toBe(200);
    expect(companyRes.body).toMatchObject({
      id: company.id,
      logo_url: uploaded.body.logo_url,
      updated_at: ctx.clock.toISOString(),
    });

    const svgBuffer = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
    );
    const svgRes = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .attach('file', svgBuffer, { filename: 'logo.svg', contentType: 'image/svg+xml' });
    expect(svgRes.status).toBe(200);

    const unsafeSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const unsafe = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .attach('file', unsafeSvg, { filename: 'logo.svg', contentType: 'image/svg+xml' });
    expect(unsafe.status).toBe(422);

    const fakePng = Buffer.from('bukan-png');
    const invalidMagic = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .attach('file', fakePng, { filename: 'logo.png', contentType: 'image/png' });
    expect(invalidMagic.status).toBe(422);

    const wrongType = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .attach('file', Buffer.from('teks'), { filename: 'logo.txt', contentType: 'text/plain' });
    expect(wrongType.status).toBe(415);

    const tooLarge = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1, 0x41), {
        filename: 'logo.png',
        contentType: 'image/png',
      });
    expect(tooLarge.status).toBe(413);

    const missing = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf);
    expect(missing.status).toBe(422);

    const seekerForbidden = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .attach('file', pngBuffer, { filename: 'logo.png', contentType: 'image/png' });
    expect(seekerForbidden.status).toBe(403);

    const unauth = await request(ctx.app)
      .post('/api/v1/company/logo')
      .set('Cookie', 'bridge_csrf=csrf-test')
      .set('X-CSRF-Token', 'csrf-test');
    expect(unauth.status).toBe(401);
  });
});
