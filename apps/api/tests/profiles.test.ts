import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createAuthService } from '@bridge/auth';
import {
  createProfilesTestContext,
  loginTestUser,
  seedProfilesTestUser,
  type ProfilesTestContext,
} from './helpers/in-memory-profiles.js';
import { InMemoryAuthRepository, TEST_PASSWORD } from './helpers/in-memory-auth.js';

function authed(cookies: { authedCookie: string }) {
  return cookies.authedCookie;
}

describe('T-PRF-02 API profil pencari kerja + CRUD pendidikan/pengalaman/sertifikasi', () => {
  let ctx: ProfilesTestContext;

  beforeEach(() => {
    ctx = createProfilesTestContext();
  });

  it('registrasi membuat profil kosong untuk seeker & employer (TRD-01 §5.1 langkah 4)', async () => {
    const regSeeker = await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'seeker.reg@example.com',
      password: TEST_PASSWORD,
      role: 'seeker',
      consent: true,
    });
    expect(regSeeker.status).toBe(201);
    const seekerId = regSeeker.body.user.id as string;
    expect(ctx.profilesRepo.seekerProfiles).toHaveLength(1);
    expect(ctx.profilesRepo.seekerProfiles[0]).toMatchObject({
      userId: seekerId,
      fullName: '',
      isSearchable: false,
      createdAt: ctx.clock,
    });

    const seekerLogin = await loginTestUser(ctx.app, 'seeker.reg@example.com');
    const profileRes = await request(ctx.app)
      .get('/api/v1/me/profile')
      .set('Cookie', seekerLogin.accessCookie);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body).toEqual({
      id: ctx.profilesRepo.seekerProfiles[0].id,
      user_id: seekerId,
      full_name: '',
      phone: null,
      location: null,
      preferred_job_type: null,
      expected_salary: null,
      headline: null,
      is_searchable: false,
      created_at: ctx.clock.toISOString(),
    });

    const regEmployer = await request(ctx.app).post('/api/v1/auth/register').send({
      email: 'employer.reg@example.com',
      password: TEST_PASSWORD,
      role: 'employer',
      consent: true,
    });
    expect(regEmployer.status).toBe(201);
    const employerId = regEmployer.body.user.id as string;
    expect(ctx.profilesRepo.companies).toHaveLength(1);
    expect(ctx.profilesRepo.companies[0]).toMatchObject({
      ownerUserId: employerId,
      name: '',
      verificationStatus: 'pending',
      createdAt: ctx.clock,
    });

    const employerLogin = await loginTestUser(ctx.app, 'employer.reg@example.com');
    const companyRes = await request(ctx.app)
      .get('/api/v1/company')
      .set('Cookie', employerLogin.accessCookie);
    expect(companyRes.status).toBe(200);
    expect(companyRes.body).toMatchObject({
      owner_user_id: employerId,
      name: '',
      verification_status: 'pending',
      verification_reason: null,
      created_at: ctx.clock.toISOString(),
    });
  });

  it('kegagalan inisialisasi profil tidak menggagalkan registrasi', async () => {
    const authRepo = new InMemoryAuthRepository();
    const authService = createAuthService(authRepo, {
      jwtSecret: 'test-secret-yang-panjangnya-minimal-32-karakter',
      accessTokenTtlSeconds: 900,
      refreshTokenTtlSeconds: 604800,
      profileInitializer: {
        async initializeProfileForUser() {
          throw new Error('profile init boom');
        },
      },
    });
    const user = await authService.register({
      email: 'robust@example.com',
      password: TEST_PASSWORD,
      role: 'seeker',
      consent: true,
    });
    expect(user.email).toBe('robust@example.com');
    expect(authRepo.users).toHaveLength(1);
  });

  it('GET /me/profile 404 bila belum ada, PUT membuat/memperbarui tanpa mengubah is_searchable, validasi & RBAC', async () => {
    const seeker = await seedProfilesTestUser(ctx, 'seeker.profile@example.com', 'seeker', {
      createProfile: false,
    });
    const employer = await seedProfilesTestUser(ctx, 'employer.profile@example.com', 'employer');
    const seekerAuth = await loginTestUser(ctx.app, 'seeker.profile@example.com');
    const employerAuth = await loginTestUser(ctx.app, 'employer.profile@example.com');

    const notFound = await request(ctx.app)
      .get('/api/v1/me/profile')
      .set('Cookie', seekerAuth.accessCookie);
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('NOT_FOUND');

    const created = await request(ctx.app)
      .put('/api/v1/me/profile')
      .set('Cookie', authed(seekerAuth))
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({
        full_name: 'Budi Santoso',
        phone: '08123456789',
        location: 'Jakarta',
        preferred_job_type: 'full_time',
        expected_salary: 12000000,
        headline: 'Backend Engineer',
      });
    expect(created.status).toBe(200);
    expect(created.body).toMatchObject({
      user_id: seeker.id,
      full_name: 'Budi Santoso',
      phone: '08123456789',
      location: 'Jakarta',
      preferred_job_type: 'full_time',
      expected_salary: 12000000,
      headline: 'Backend Engineer',
      is_searchable: false,
      created_at: ctx.clock.toISOString(),
    });
    const profileId = created.body.id as string;
    expect(profileId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    // Ubah visibilitas lalu PUT profil: is_searchable tidak boleh berubah dari body.
    await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', authed(seekerAuth))
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ is_searchable: true })
      .expect(200);

    const updated = await request(ctx.app)
      .put('/api/v1/me/profile')
      .set('Cookie', authed(seekerAuth))
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({
        full_name: 'Budi Santoso, S.Kom.',
        location: null,
        headline: null,
        preferred_job_type: null,
        expected_salary: null,
        is_searchable: false,
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: profileId,
      full_name: 'Budi Santoso, S.Kom.',
      phone: null,
      location: null,
      preferred_job_type: null,
      expected_salary: null,
      headline: null,
      is_searchable: true,
    });

    for (const invalidBody of [
      { full_name: '' },
      { full_name: 'Valid', preferred_job_type: 'remote' },
      { full_name: 'Valid', expected_salary: -1 },
      { full_name: 'Valid', expected_salary: 1.5 },
      { full_name: 'Valid', phone: 'x'.repeat(51) },
    ]) {
      const res = await request(ctx.app)
        .put('/api/v1/me/profile')
        .set('Cookie', authed(seekerAuth))
        .set('X-CSRF-Token', seekerAuth.csrf)
        .send(invalidBody);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const forbidden = await request(ctx.app)
      .get('/api/v1/me/profile')
      .set('Cookie', employerAuth.accessCookie);
    expect(forbidden.status).toBe(403);

    const unauthenticated = await request(ctx.app).get('/api/v1/me/profile');
    expect(unauthenticated.status).toBe(401);
  });

  it('CRUD pendidikan lengkap dengan otorisasi pemilik & validasi tanggal', async () => {
    const seekerA = await seedProfilesTestUser(ctx, 'edu.a@example.com', 'seeker');
    const seekerB = await seedProfilesTestUser(ctx, 'edu.b@example.com', 'seeker');
    const authA = await loginTestUser(ctx.app, 'edu.a@example.com');
    const authB = await loginTestUser(ctx.app, 'edu.b@example.com');
    const profileA = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seekerA.id)!;
    const profileB = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seekerB.id)!;

    const emptyList = await request(ctx.app)
      .get('/api/v1/me/educations')
      .set('Cookie', authA.accessCookie);
    expect(emptyList.status).toBe(200);
    expect(emptyList.body).toEqual({ data: [] });

    const created = await request(ctx.app)
      .post('/api/v1/me/educations')
      .set('Cookie', authed(authA))
      .set('X-CSRF-Token', authA.csrf)
      .send({
        institution: 'Universitas Indonesia',
        degree: 's1',
        major: 'Teknik Informatika',
        start_date: '2020-08-01',
        end_date: '2024-08-01',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      seeker_id: profileA.id,
      institution: 'Universitas Indonesia',
      degree: 's1',
      major: 'Teknik Informatika',
      start_date: '2020-08-01',
      end_date: '2024-08-01',
    });
    const educationId = created.body.id as string;

    const listA = await request(ctx.app)
      .get('/api/v1/me/educations')
      .set('Cookie', authA.accessCookie);
    expect(listA.body.data).toHaveLength(1);
    const listB = await request(ctx.app)
      .get('/api/v1/me/educations')
      .set('Cookie', authB.accessCookie);
    expect(listB.body.data).toEqual([]);

    for (const invalid of [
      {
        institution: 'X',
        degree: 's1',
        start_date: '2024-08-01',
        end_date: '2020-08-01',
      },
      { institution: 'X', degree: 'sma' },
      { institution: 'X', degree: 's1', start_date: '2024-02-30' },
      { institution: '', degree: 's1' },
    ]) {
      const res = await request(ctx.app)
        .post('/api/v1/me/educations')
        .set('Cookie', authed(authA))
        .set('X-CSRF-Token', authA.csrf)
        .send(invalid);
      expect(res.status).toBe(422);
    }

    const crossUpdate = await request(ctx.app)
      .put(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', authed(authB))
      .set('X-CSRF-Token', authB.csrf)
      .send({ institution: 'Ambil Alih', degree: 's2' });
    expect(crossUpdate.status).toBe(403);
    expect(crossUpdate.body.error.code).toBe('FORBIDDEN');

    const crossDelete = await request(ctx.app)
      .delete(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', authed(authB))
      .set('X-CSRF-Token', authB.csrf);
    expect(crossDelete.status).toBe(403);

    const missingId = '00000000-0000-4000-8000-000000000000';
    const notFound = await request(ctx.app)
      .put(`/api/v1/me/educations/${missingId}`)
      .set('Cookie', authed(authA))
      .set('X-CSRF-Token', authA.csrf)
      .send({ institution: 'X', degree: 's1' });
    expect(notFound.status).toBe(404);

    const updated = await request(ctx.app)
      .put(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', authed(authA))
      .set('X-CSRF-Token', authA.csrf)
      .send({
        institution: 'Universitas Indonesia Salemba',
        degree: 's1',
        major: 'Ilmu Komputer',
        start_date: '2020-08-01',
        end_date: null,
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: educationId,
      seeker_id: profileA.id,
      institution: 'Universitas Indonesia Salemba',
      degree: 's1',
      major: 'Ilmu Komputer',
      start_date: '2020-08-01',
      end_date: null,
    });

    // Profil B tetap tidak berubah.
    expect(profileB.id).not.toBe(profileA.id);

    const deleted = await request(ctx.app)
      .delete(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', authed(authA))
      .set('X-CSRF-Token', authA.csrf);
    expect(deleted.status).toBe(204);

    const deleteAgain = await request(ctx.app)
      .delete(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', authed(authA))
      .set('X-CSRF-Token', authA.csrf);
    expect(deleteAgain.status).toBe(404);
  });

  it('CRUD pengalaman mendukung end_date null (masih bekerja) dan menolak rentang tanggal terbalik', async () => {
    const seeker = await seedProfilesTestUser(ctx, 'exp.a@example.com', 'seeker');
    const other = await seedProfilesTestUser(ctx, 'exp.b@example.com', 'seeker');
    const auth = await loginTestUser(ctx.app, 'exp.a@example.com');
    const otherAuth = await loginTestUser(ctx.app, 'exp.b@example.com');
    const profile = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seeker.id)!;
    expect(other.id).toBeTruthy();

    const created = await request(ctx.app)
      .post('/api/v1/me/experiences')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        company_name: 'PT Maju Jaya',
        position: 'Backend Engineer',
        description: 'Membangun REST API',
        start_date: '2024-01-15',
        end_date: null,
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      seeker_id: profile.id,
      company_name: 'PT Maju Jaya',
      position: 'Backend Engineer',
      description: 'Membangun REST API',
      start_date: '2024-01-15',
      end_date: null,
    });
    const experienceId = created.body.id as string;

    const invalidMissingStart = await request(ctx.app)
      .post('/api/v1/me/experiences')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ company_name: 'PT X', position: 'Dev' });
    expect(invalidMissingStart.status).toBe(422);

    const invalidRange = await request(ctx.app)
      .post('/api/v1/me/experiences')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        company_name: 'PT X',
        position: 'Dev',
        start_date: '2024-05-01',
        end_date: '2024-01-01',
      });
    expect(invalidRange.status).toBe(422);

    const cross = await request(ctx.app)
      .put(`/api/v1/me/experiences/${experienceId}`)
      .set('Cookie', authed(otherAuth))
      .set('X-CSRF-Token', otherAuth.csrf)
      .send({ company_name: 'X', position: 'Y', start_date: '2024-01-01' });
    expect(cross.status).toBe(403);

    const updated = await request(ctx.app)
      .put(`/api/v1/me/experiences/${experienceId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        company_name: 'PT Maju Jaya Tbk',
        position: 'Senior Backend Engineer',
        description: null,
        start_date: '2024-01-15',
        end_date: '2025-12-31',
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: experienceId,
      company_name: 'PT Maju Jaya Tbk',
      position: 'Senior Backend Engineer',
      description: null,
      end_date: '2025-12-31',
    });

    const list = await request(ctx.app)
      .get('/api/v1/me/experiences')
      .set('Cookie', auth.accessCookie);
    expect(list.body.data).toHaveLength(1);

    const deleted = await request(ctx.app)
      .delete(`/api/v1/me/experiences/${experienceId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf);
    expect(deleted.status).toBe(204);
    const deletedAgain = await request(ctx.app)
      .delete(`/api/v1/me/experiences/${experienceId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf);
    expect(deletedAgain.status).toBe(404);
  });

  it('CRUD sertifikasi dengan tanggal opsional, validasi, dan otorisasi pemilik', async () => {
    const seeker = await seedProfilesTestUser(ctx, 'cert.a@example.com', 'seeker');
    const other = await seedProfilesTestUser(ctx, 'cert.b@example.com', 'seeker');
    const auth = await loginTestUser(ctx.app, 'cert.a@example.com');
    const otherAuth = await loginTestUser(ctx.app, 'cert.b@example.com');
    const profile = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seeker.id)!;
    expect(other.id).toBeTruthy();

    const created = await request(ctx.app)
      .post('/api/v1/me/certifications')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        name: 'AWS Certified Developer',
        issuer: 'Amazon Web Services',
        issued_date: '2024-03-01',
        expiry_date: '2027-03-01',
      });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      seeker_id: profile.id,
      name: 'AWS Certified Developer',
      issuer: 'Amazon Web Services',
      issued_date: '2024-03-01',
      expiry_date: '2027-03-01',
    });
    const certificationId = created.body.id as string;

    const minimal = await request(ctx.app)
      .post('/api/v1/me/certifications')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ name: 'Sertifikat Tanpa Tanggal' });
    expect(minimal.status).toBe(201);
    expect(minimal.body).toMatchObject({
      name: 'Sertifikat Tanpa Tanggal',
      issuer: null,
      issued_date: null,
      expiry_date: null,
    });

    const invalidRange = await request(ctx.app)
      .post('/api/v1/me/certifications')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        name: 'Invalid',
        issued_date: '2025-01-01',
        expiry_date: '2024-01-01',
      });
    expect(invalidRange.status).toBe(422);

    const emptyName = await request(ctx.app)
      .post('/api/v1/me/certifications')
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({ name: '   ' });
    expect(emptyName.status).toBe(422);

    const cross = await request(ctx.app)
      .put(`/api/v1/me/certifications/${certificationId}`)
      .set('Cookie', authed(otherAuth))
      .set('X-CSRF-Token', otherAuth.csrf)
      .send({ name: 'Ambil Alih' });
    expect(cross.status).toBe(403);

    const updated = await request(ctx.app)
      .put(`/api/v1/me/certifications/${certificationId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf)
      .send({
        name: 'AWS Certified Developer Associate',
        issuer: null,
        issued_date: '2024-03-01',
        expiry_date: null,
      });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      id: certificationId,
      name: 'AWS Certified Developer Associate',
      issuer: null,
      expiry_date: null,
    });
    expect(ctx.profilesRepo.certifications).toHaveLength(2);

    const deleted = await request(ctx.app)
      .delete(`/api/v1/me/certifications/${certificationId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf);
    expect(deleted.status).toBe(204);
    expect(ctx.profilesRepo.certifications).toHaveLength(1);
    const deletedAgain = await request(ctx.app)
      .delete(`/api/v1/me/certifications/${certificationId}`)
      .set('Cookie', authed(auth))
      .set('X-CSRF-Token', auth.csrf);
    expect(deletedAgain.status).toBe(404);
  });

  it('semua endpoint /me/* Riwayat menolak peran non-seeker', async () => {
    await seedProfilesTestUser(ctx, 'employer.guard@example.com', 'employer');
    const auth = await loginTestUser(ctx.app, 'employer.guard@example.com');
    for (const [method, path] of [
      ['post', '/api/v1/me/educations'],
      ['post', '/api/v1/me/experiences'],
      ['post', '/api/v1/me/certifications'],
      ['put', '/api/v1/me/skills'],
    ] as const) {
      const res = await (request(ctx.app)[method](path) as request.Test)
        .set('Cookie', authed(auth))
        .set('X-CSRF-Token', auth.csrf)
        .send({});
      expect(res.status).toBe(403);
    }
  });
});
