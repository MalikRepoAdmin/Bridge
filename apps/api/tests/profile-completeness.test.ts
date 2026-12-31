import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createProfilesTestContext,
  loginTestUser,
  seedProfilesTestUser,
} from './helpers/in-memory-profiles.js';

describe('T-PRF-06 kelengkapan profil pencari kerja (FR-PRF-06)', () => {
  it('menghitung persentase & missing_sections dari 4 bagian wajib', async () => {
    const ctx = createProfilesTestContext();
    await seedProfilesTestUser(ctx, 'lengkap@example.com', 'seeker');
    const auth = await loginTestUser(ctx.app, 'lengkap@example.com');

    const empty = await request(ctx.app)
      .get('/api/v1/me/profile/completeness')
      .set('Cookie', auth.authedCookie);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({
      percentage: 0,
      missing_sections: ['personal_data', 'education', 'experience', 'skills'],
    });

    const profile = await request(ctx.app)
      .put('/api/v1/me/profile')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ full_name: 'Budi Santoso', location: 'Jakarta' });
    expect(profile.status).toBe(200);

    const afterPersonal = await request(ctx.app)
      .get('/api/v1/me/profile/completeness')
      .set('Cookie', auth.authedCookie);
    expect(afterPersonal.body).toEqual({
      percentage: 25,
      missing_sections: ['education', 'experience', 'skills'],
    });

    const education = await request(ctx.app)
      .post('/api/v1/me/educations')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ institution: 'Universitas Indonesia', degree: 's1', major: 'Informatika' });
    expect(education.status).toBe(201);

    const experience = await request(ctx.app)
      .post('/api/v1/me/experiences')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({
        company_name: 'PT Maju',
        position: 'Backend Engineer',
        start_date: '2023-01-01',
      });
    expect(experience.status).toBe(201);

    const skillId = randomUUID();
    ctx.profilesRepo.skills.push({
      id: skillId,
      name: 'TypeScript',
      category: 'Programming',
      learningResources: null,
    });
    const skills = await request(ctx.app)
      .put('/api/v1/me/skills')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ skills: [{ skill_id: skillId, level: 4, years: 2 }] });
    expect(skills.status).toBe(200);

    const complete = await request(ctx.app)
      .get('/api/v1/me/profile/completeness')
      .set('Cookie', auth.authedCookie);
    expect(complete.body).toEqual({ percentage: 100, missing_sections: [] });
  });

  it('hanya untuk seeker terautentikasi (401/403)', async () => {
    const ctx = createProfilesTestContext();
    await seedProfilesTestUser(ctx, 'emp@example.com', 'employer');
    const employerAuth = await loginTestUser(ctx.app, 'emp@example.com');

    const unauth = await request(ctx.app).get('/api/v1/me/profile/completeness');
    expect(unauth.status).toBe(401);

    const forbidden = await request(ctx.app)
      .get('/api/v1/me/profile/completeness')
      .set('Cookie', employerAuth.authedCookie);
    expect(forbidden.status).toBe(403);
  });
});
