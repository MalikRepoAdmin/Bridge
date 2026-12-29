import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-PRF-01 integrasi skema profil PostgreSQL', { skip }, () => {
  it('constraint level, years, tanggal, expected_salary, dan unique skill case-insensitive berjalan', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const email = `profiles.schema.${suffix}@example.com`;
    const skillName = `Skill ${suffix}`;
    const userId = randomUUID();
    const seekerProfileId = randomUUID();
    let skillId: string | undefined;
    let educationId: string | undefined;
    let experienceId: string | undefined;
    let certificationId: string | undefined;

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`
        SELECT migration_name
        FROM "_prisma_migrations"
        WHERE migration_name = '20261229120000_profiles_constraints'
      `;
      assert.equal(applied.length, 1);

      const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
        SELECT conname
        FROM pg_constraint
        WHERE conname IN (
          'seeker_skills_level_check',
          'seeker_skills_years_check',
          'seeker_profiles_expected_salary_check',
          'educations_date_range_check',
          'experiences_date_range_check',
          'certifications_date_range_check'
        )
        ORDER BY conname
      `;
      assert.deepEqual(
        constraints.map((row) => row.conname),
        [
          'certifications_date_range_check',
          'educations_date_range_check',
          'experiences_date_range_check',
          'seeker_profiles_expected_salary_check',
          'seeker_skills_level_check',
          'seeker_skills_years_check',
        ],
      );

      await prisma.user.create({
        data: {
          id: userId,
          email,
          passwordHash: '$argon2id$dummy-hash',
          role: 'seeker',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });

      await prisma.seekerProfile.create({
        data: {
          id: seekerProfileId,
          userId,
          fullName: 'Kandidat Uji',
        },
      });

      await assert.rejects(
        () =>
          prisma.$executeRawUnsafe(
            `UPDATE seeker_profiles SET expected_salary = -1 WHERE id = $1::uuid`,
            seekerProfileId,
          ),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('seeker_profiles_expected_salary_check'),
            `error tidak menunjukkan CHECK expected_salary: ${message}`,
          );
          return true;
        },
      );

      const skill = await prisma.skill.create({
        data: { name: skillName, category: 'Backend' },
      });
      skillId = skill.id;

      // Nama skill unik case-insensitive melalui unique index lower(name).
      await assert.rejects(
        () =>
          prisma.skill.create({
            data: { name: skillName.toUpperCase(), category: 'Backend' },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === 'P2002' || code === '23505' || message.includes('skills_name_lower_key'),
            `error tidak menunjukkan duplikat skill case-insensitive: ${message}`,
          );
          return true;
        },
      );

      // Level di luar 1..5 ditolak.
      for (const level of [0, 6]) {
        await assert.rejects(
          () =>
            prisma.seekerSkill.create({
              data: { seekerId: seekerProfileId, skillId: skillId!, level },
            }),
          (error: unknown) => {
            const code = (error as { code?: string }).code;
            const message = error instanceof Error ? error.message : String(error);
            assert.ok(
              code === '23514' || message.includes('seeker_skills_level_check'),
              `error tidak menunjukkan CHECK level: ${message}`,
            );
            return true;
          },
        );
      }

      // years negatif ditolak.
      await assert.rejects(
        () =>
          prisma.seekerSkill.create({
            data: { seekerId: seekerProfileId, skillId: skillId!, years: -0.5 },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('seeker_skills_years_check'),
            `error tidak menunjukkan CHECK years: ${message}`,
          );
          return true;
        },
      );

      await prisma.seekerSkill.create({
        data: { seekerId: seekerProfileId, skillId, level: 4, years: 2.5 },
      });

      // Rentang tanggal pendidikan, pengalaman, dan sertifikasi divalidasi DB.
      await assert.rejects(
        () =>
          prisma.education.create({
            data: {
              seekerId: seekerProfileId,
              institution: 'Universitas Uji',
              degree: 's1',
              startDate: new Date('2024-01-01T00:00:00.000Z'),
              endDate: new Date('2023-01-01T00:00:00.000Z'),
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('educations_date_range_check'),
            `error tidak menunjukkan CHECK tanggal pendidikan: ${message}`,
          );
          return true;
        },
      );

      const education = await prisma.education.create({
        data: {
          seekerId: seekerProfileId,
          institution: 'Universitas Uji',
          degree: 's1',
          startDate: new Date('2020-08-01T00:00:00.000Z'),
          endDate: new Date('2024-08-01T00:00:00.000Z'),
        },
      });
      educationId = education.id;

      await assert.rejects(
        () =>
          prisma.experience.create({
            data: {
              seekerId: seekerProfileId,
              companyName: 'PT Uji',
              position: 'Engineer',
              startDate: new Date('2024-02-01T00:00:00.000Z'),
              endDate: new Date('2024-01-01T00:00:00.000Z'),
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('experiences_date_range_check'),
            `error tidak menunjukkan CHECK tanggal pengalaman: ${message}`,
          );
          return true;
        },
      );

      const experience = await prisma.experience.create({
        data: {
          seekerId: seekerProfileId,
          companyName: 'PT Uji',
          position: 'Engineer',
          startDate: new Date('2024-01-01T00:00:00.000Z'),
          endDate: null,
        },
      });
      experienceId = experience.id;

      await assert.rejects(
        () =>
          prisma.certification.create({
            data: {
              seekerId: seekerProfileId,
              name: 'Sertifikasi Uji',
              issuedDate: new Date('2025-01-01T00:00:00.000Z'),
              expiryDate: new Date('2024-01-01T00:00:00.000Z'),
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('certifications_date_range_check'),
            `error tidak menunjukkan CHECK tanggal sertifikasi: ${message}`,
          );
          return true;
        },
      );

      const certification = await prisma.certification.create({
        data: {
          seekerId: seekerProfileId,
          name: 'Sertifikasi Uji',
          issuedDate: new Date('2024-01-01T00:00:00.000Z'),
          expiryDate: new Date('2026-01-01T00:00:00.000Z'),
        },
      });
      certificationId = certification.id;
    } finally {
      if (certificationId) {
        await prisma.certification.deleteMany({ where: { id: certificationId } }).catch(() => undefined);
      }
      if (experienceId) {
        await prisma.experience.deleteMany({ where: { id: experienceId } }).catch(() => undefined);
      }
      if (educationId) {
        await prisma.education.deleteMany({ where: { id: educationId } }).catch(() => undefined);
      }
      if (skillId) {
        await prisma.seekerSkill.deleteMany({ where: { skillId } }).catch(() => undefined);
        await prisma.skill.deleteMany({ where: { id: skillId } }).catch(() => undefined);
      }
      await prisma.user.deleteMany({ where: { email } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });
});
