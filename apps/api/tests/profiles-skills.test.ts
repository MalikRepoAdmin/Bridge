import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createProfilesTestContext,
  loginTestUser,
  seedProfilesTestUser,
  type ProfilesTestContext,
} from './helpers/in-memory-profiles.js';

describe('T-PRF-03 API /me/skills + katalog skill admin + pencarian GET /skills', () => {
  let ctx: ProfilesTestContext;

  beforeEach(() => {
    ctx = createProfilesTestContext();
  });

  async function seedUsers() {
    const admin = await seedProfilesTestUser(ctx, 'admin.skill@example.com', 'admin');
    const seeker = await seedProfilesTestUser(ctx, 'seeker.skill@example.com', 'seeker');
    const otherSeeker = await seedProfilesTestUser(ctx, 'seeker2.skill@example.com', 'seeker');
    const employer = await seedProfilesTestUser(ctx, 'employer.skill@example.com', 'employer');
    const adminAuth = await loginTestUser(ctx.app, admin.email);
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    const otherSeekerAuth = await loginTestUser(ctx.app, otherSeeker.email);
    const employerAuth = await loginTestUser(ctx.app, employer.email);
    return { admin, seeker, otherSeeker, employer, adminAuth, seekerAuth, otherSeekerAuth, employerAuth };
  }

  async function createSkill(
    adminAuth: { authedCookie: string; csrf: string },
    body: Record<string, unknown>,
  ) {
    const res = await request(ctx.app)
      .post('/api/v1/admin/skills')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send(body);
    expect(res.status).toBe(201);
    return res.body as { id: string; name: string; category: string | null; learning_resources: unknown[] };
  }

  it('admin tambah/ubah/hapus skill dengan nama unik case-insensitive dan validasi input', async () => {
    const { admin, seekerAuth, employerAuth, adminAuth } = await seedUsers();

    const createdRes = await request(ctx.app)
      .post('/api/v1/admin/skills')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({
        name: '  TypeScript  ',
        category: 'Backend',
        learning_resources: [
          { title: 'TypeScript Docs', url: 'https://www.typescriptlang.org/docs/', type: 'article' },
        ],
      });
    expect(createdRes.status).toBe(201);
    expect(createdRes.body).toMatchObject({
      name: 'TypeScript',
      category: 'Backend',
      learning_resources: [
        { title: 'TypeScript Docs', url: 'https://www.typescriptlang.org/docs/', type: 'article' },
      ],
    });
    const tsId = createdRes.body.id as string;
    expect(tsId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    // Duplikat nama beda kapitalisasi → 409.
    const duplicate = await request(ctx.app)
      .post('/api/v1/admin/skills')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ name: 'typescript', category: 'Lain' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    for (const invalid of [
      { name: '   ' },
      { name: 'Valid', learning_resources: [{ title: 'X', url: 'bukan-url' }] },
      { name: 'Valid', learning_resources: [{ url: 'https://example.com' }] },
      { name: 'Valid', category: 'x'.repeat(256) },
    ]) {
      const res = await request(ctx.app)
        .post('/api/v1/admin/skills')
        .set('Cookie', adminAuth.authedCookie)
        .set('X-CSRF-Token', adminAuth.csrf)
        .send(invalid);
      expect(res.status).toBe(422);
    }

    for (const auth of [seekerAuth, employerAuth]) {
      const forbidden = await request(ctx.app)
        .post('/api/v1/admin/skills')
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send({ name: 'Node.js' });
      expect(forbidden.status).toBe(403);
    }

    const node = await createSkill(adminAuth, { name: 'Node.js', category: 'Backend' });
    const patchRes = await request(ctx.app)
      .patch(`/api/v1/admin/skills/${node.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ name: 'Node.js 20', category: 'Runtime' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body).toMatchObject({
      id: node.id,
      name: 'Node.js 20',
      category: 'Runtime',
    });

    // PATCH tanpa category mempertahankan nilai sebelumnya.
    const patchPartial = await request(ctx.app)
      .patch(`/api/v1/admin/skills/${node.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ name: 'Node.js LTS' });
    expect(patchPartial.status).toBe(200);
    expect(patchPartial.body).toMatchObject({
      name: 'Node.js LTS',
      category: 'Runtime',
    });

    const patchDuplicate = await request(ctx.app)
      .patch(`/api/v1/admin/skills/${node.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ name: 'TYPESCRIPT' });
    expect(patchDuplicate.status).toBe(409);

    const patchMissing = await request(ctx.app)
      .patch('/api/v1/admin/skills/00000000-0000-4000-8000-000000000000')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ name: 'Apa Saja' });
    expect(patchMissing.status).toBe(404);

    const patchInvalidId = await request(ctx.app)
      .patch('/api/v1/admin/skills/bukan-uuid')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ name: 'Apa Saja' });
    expect(patchInvalidId.status).toBe(422);

    // Hapus skill yang belum dipakai → 204; tidak ditemukan → 404.
    const deleteRes = await request(ctx.app)
      .delete(`/api/v1/admin/skills/${tsId}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(deleteRes.status).toBe(204);
    const deleteAgain = await request(ctx.app)
      .delete(`/api/v1/admin/skills/${tsId}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(deleteAgain.status).toBe(404);
    expect(admin.email).toBeTruthy();
  });

  it('GET /skills mendukung pencarian ILIKE nama/kategori & paginasi untuk semua peran terautentikasi', async () => {
    const { adminAuth, seekerAuth, employerAuth } = await seedUsers();
    await createSkill(adminAuth, { name: 'TypeScript', category: 'Backend' });
    await createSkill(adminAuth, { name: 'Node.js', category: 'Backend' });
    await createSkill(adminAuth, { name: 'PostgreSQL', category: 'Database' });

    const search = await request(ctx.app)
      .get('/api/v1/skills?q=back')
      .set('Cookie', seekerAuth.accessCookie);
    expect(search.status).toBe(200);
    expect(search.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(search.body.data.map((item: { name: string }) => item.name)).toEqual([
      'Node.js',
      'TypeScript',
    ]);
    expect(search.body.data[0]).toMatchObject({
      category: 'Backend',
      learning_resources: [],
    });

    const caseInsensitive = await request(ctx.app)
      .get('/api/v1/skills?q=POSTGRES')
      .set('Cookie', employerAuth.accessCookie);
    expect(caseInsensitive.status).toBe(200);
    expect(caseInsensitive.body.data).toHaveLength(1);
    expect(caseInsensitive.body.data[0].name).toBe('PostgreSQL');

    const page1 = await request(ctx.app)
      .get('/api/v1/skills?page=1&limit=2')
      .set('Cookie', adminAuth.accessCookie);
    expect(page1.status).toBe(200);
    expect(page1.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
    expect(page1.body.data).toHaveLength(2);
    const page2 = await request(ctx.app)
      .get('/api/v1/skills?page=2&limit=2')
      .set('Cookie', adminAuth.accessCookie);
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(page2.body.data).toHaveLength(1);

    const defaultLimit = await request(ctx.app)
      .get('/api/v1/skills')
      .set('Cookie', seekerAuth.accessCookie);
    expect(defaultLimit.body.meta).toEqual({ page: 1, limit: 20, total: 3 });

    const invalidQuery = await request(ctx.app)
      .get('/api/v1/skills?limit=500')
      .set('Cookie', seekerAuth.accessCookie);
    expect(invalidQuery.status).toBe(422);

    const unauth = await request(ctx.app).get('/api/v1/skills');
    expect(unauth.status).toBe(401);
  });

  it('PUT /me/skills mengganti daftar secara transaksional dan menolak level/years/duplikat/skill tak dikenal', async () => {
    const { seeker, seekerAuth, otherSeekerAuth, employerAuth, adminAuth } = await seedUsers();
    const ts = await createSkill(adminAuth, { name: 'TypeScript', category: 'Backend' });
    const node = await createSkill(adminAuth, { name: 'Node.js', category: 'Backend' });
    const pg = await createSkill(adminAuth, { name: 'PostgreSQL', category: 'Database' });
    const profile = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seeker.id)!;

    const first = await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({
        skills: [
          { skill_id: ts.id, level: 5, years: 4.5 },
          { skill_id: node.id, level: null, years: null },
        ],
      });
    expect(first.status).toBe(200);
    expect(first.body.data).toEqual([
      {
        seeker_id: profile.id,
        skill_id: node.id,
        name: 'Node.js',
        level: null,
        years: null,
      },
      {
        seeker_id: profile.id,
        skill_id: ts.id,
        name: 'TypeScript',
        level: 5,
        years: 4.5,
      },
    ]);

    // Ganti seluruh daftar: skill lama terhapus, hanya PostgreSQL tersisa.
    const second = await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ skills: [{ skill_id: pg.id }] });
    expect(second.status).toBe(200);
    expect(second.body.data).toHaveLength(1);
    expect(second.body.data[0]).toMatchObject({
      skill_id: pg.id,
      name: 'PostgreSQL',
      level: null,
      years: null,
    });
    expect(ctx.profilesRepo.seekerSkills.filter((row) => row.seekerId === profile.id)).toHaveLength(1);

    // Gagal validasi tidak menghapus daftar lama (atomik).
    for (const invalid of [
      { skills: [{ skill_id: pg.id, level: 0 }] },
      { skills: [{ skill_id: pg.id, level: 6 }] },
      { skills: [{ skill_id: pg.id, years: -1 }] },
      { skills: [{ skill_id: pg.id }, { skill_id: pg.id }] },
      { skills: [{ skill_id: '00000000-0000-4000-8000-000000000000' }] },
      { skills: [{ skill_id: 'bukan-uuid' }] },
      { skills: [{ skill_id: pg.id, level: 2.5 }] },
    ]) {
      const res = await request(ctx.app)
        .put('/api/v1/me/skills')
        .set('Cookie', seekerAuth.authedCookie)
        .set('X-CSRF-Token', seekerAuth.csrf)
        .send(invalid);
      expect(res.status).toBe(422);
    }
    expect(ctx.profilesRepo.seekerSkills.filter((row) => row.seekerId === profile.id)).toHaveLength(1);

    // Array kosong menghapus semua skill.
    const cleared = await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ skills: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toEqual({ data: [] });
    expect(ctx.profilesRepo.seekerSkills.filter((row) => row.seekerId === profile.id)).toHaveLength(0);

    // Skill yang sedang dipakai tidak dapat dihapus admin (409).
    await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ skills: [{ skill_id: ts.id, level: 3 }] })
      .expect(200);
    const blockedDelete = await request(ctx.app)
      .delete(`/api/v1/admin/skills/${ts.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.body.error.code).toBe('CONFLICT');

    // Pemakaian pada job_skills juga memblokir hapus.
    ctx.profilesRepo.jobSkillUsage.add(node.id);
    const blockedJobDelete = await request(ctx.app)
      .delete(`/api/v1/admin/skills/${node.id}`)
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(blockedJobDelete.status).toBe(409);

    // Seeker lain boleh mengganti daftarnya sendiri; non-seeker ditolak 403 dan non-admin tidak boleh hapus.
    const other = await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', otherSeekerAuth.authedCookie)
      .set('X-CSRF-Token', otherSeekerAuth.csrf)
      .send({ skills: [] });
    expect(other.status).toBe(200);
    const forbiddenWrite = await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({ skills: [] });
    expect(forbiddenWrite.status).toBe(403);
    const forbiddenDelete = await request(ctx.app)
      .delete(`/api/v1/admin/skills/${pg.id}`)
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf);
    expect(forbiddenDelete.status).toBe(403);
  });
});
