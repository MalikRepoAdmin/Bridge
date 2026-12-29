import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createProfilesTestContext,
  loginTestUser,
  seedProfilesTestUser,
  type ProfilesTestContext,
} from './helpers/in-memory-profiles.js';

describe('T-PRF-04 visibilitas is_searchable + audit log perubahan (FR-PRF-08, AC-04)', () => {
  let ctx: ProfilesTestContext;

  beforeEach(() => {
    ctx = createProfilesTestContext();
  });

  it('default false, PATCH hanya eksplisit boolean, setiap perubahan tercatat audit dengan nilai lama & baru', async () => {
    const seeker = await seedProfilesTestUser(ctx, 'vis.seeker@example.com', 'seeker');
    await seedProfilesTestUser(ctx, 'vis.employer@example.com', 'employer');
    const auth = await loginTestUser(ctx.app, 'vis.seeker@example.com');
    const employerAuth = await loginTestUser(ctx.app, 'vis.employer@example.com');
    const profile = ctx.profilesRepo.seekerProfiles.find((p) => p.userId === seeker.id)!;

    expect(profile.isSearchable).toBe(false);

    for (const body of [{}, { is_searchable: 'true' }, { is_searchable: 1 }, { is_searchable: null }]) {
      const invalid = await request(ctx.app)
        .patch('/api/v1/me/visibility')
        .set('Cookie', auth.authedCookie)
        .set('X-CSRF-Token', auth.csrf)
        .send(body);
      expect(invalid.status).toBe(422);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(ctx.auditRepo.entries).toHaveLength(0);

    const enabled = await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ is_searchable: true });
    expect(enabled.status).toBe(200);
    expect(enabled.body).toEqual({ is_searchable: true });
    expect(ctx.profilesRepo.seekerProfiles.find((p) => p.id === profile.id)?.isSearchable).toBe(true);

    expect(ctx.auditRepo.entries).toHaveLength(1);
    expect(ctx.auditRepo.entries[0]).toMatchObject({
      userId: seeker.id,
      action: 'profile.visibility_changed',
      entity: 'seeker_profiles',
      entityId: profile.id,
      metadata: { old_value: false, new_value: true },
    });

    // Nilai sama tidak mengubah data & tidak menambah audit.
    const same = await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ is_searchable: true });
    expect(same.status).toBe(200);
    expect(same.body).toEqual({ is_searchable: true });
    expect(ctx.auditRepo.entries).toHaveLength(1);

    const disabled = await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ is_searchable: false });
    expect(disabled.status).toBe(200);
    expect(disabled.body).toEqual({ is_searchable: false });
    expect(ctx.auditRepo.entries).toHaveLength(2);
    expect(ctx.auditRepo.entries[1]).toMatchObject({
      userId: seeker.id,
      action: 'profile.visibility_changed',
      entity: 'seeker_profiles',
      entityId: profile.id,
      metadata: { old_value: true, new_value: false },
    });

    // Tidak ada PII mentah pada audit.
    const serialized = JSON.stringify(ctx.auditRepo.entries);
    expect(serialized).not.toContain('vis.seeker@example.com');
    expect(serialized).not.toContain('Rahasia123');

    const forbidden = await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({ is_searchable: true });
    expect(forbidden.status).toBe(403);
  });

  it('profil yang belum ada dibuat dengan default false terlebih dahulu (OpenAPI 200) dan patch false tidak mencatat audit', async () => {
    const seeker = await seedProfilesTestUser(ctx, 'vis.empty@example.com', 'seeker', {
      createProfile: false,
    });
    const auth = await loginTestUser(ctx.app, 'vis.empty@example.com');

    const res = await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ is_searchable: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ is_searchable: false });
    expect(ctx.profilesRepo.seekerProfiles).toHaveLength(1);
    expect(ctx.profilesRepo.seekerProfiles[0]).toMatchObject({
      userId: seeker.id,
      isSearchable: false,
    });
    expect(ctx.auditRepo.entries).toHaveLength(0);
  });

  it('PATCH tanpa CSRF ditolak 403 (NFR-SEC-09)', async () => {
    await seedProfilesTestUser(ctx, 'vis.csrf@example.com', 'seeker');
    const auth = await loginTestUser(ctx.app, 'vis.csrf@example.com');
    const res = await request(ctx.app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', auth.accessCookie)
      .send({ is_searchable: true });
    expect(res.status).toBe(403);
  });
});
