import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-LOW-01 integrasi skema lowongan PostgreSQL', { skip }, () => {
  it('kolom baru, search_vector generated, indeks FTS/pgvector, dan constraint gaji/level/bobot berjalan', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const email = `jobs.schema.${suffix}@example.com`;
    const skillName = `JobSkill ${suffix}`;
    const companyName = `PT Jobs Schema ${suffix}`;
    let userId: string | undefined;
    let companyId: string | undefined;
    let skillId: string | undefined;
    let jobId: string | undefined;

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`
        SELECT migration_name
        FROM "_prisma_migrations"
        WHERE migration_name = '20261229183000_jobs_search_and_columns'
      `;
      assert.equal(applied.length, 1);

      const columns = await prisma.$queryRaw<
        Array<{ column_name: string; data_type: string; is_nullable: string }>
      >`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'jobs'
          AND column_name IN (
            'is_remote',
            'embedding_model_version',
            'updated_at',
            'search_vector',
            'embedding',
            'published_at'
          )
        ORDER BY column_name
      `;
      assert.deepEqual(
        columns.map((column) => column.column_name),
        [
          'embedding',
          'embedding_model_version',
          'is_remote',
          'published_at',
          'search_vector',
          'updated_at',
        ],
      );
      assert.equal(
        columns.find((column) => column.column_name === 'search_vector')?.data_type,
        'tsvector',
      );

      const indexes = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'jobs'
          AND indexname IN (
            'idx_jobs_search_vector',
            'idx_jobs_embedding',
            'jobs_status_created_at_idx'
          )
      `;
      const indexMap = new Map(indexes.map((row) => [row.indexname, row.indexdef]));
      assert.match(indexMap.get('idx_jobs_search_vector') ?? '', /USING gin/i);
      assert.match(indexMap.get('idx_jobs_embedding') ?? '', /USING hnsw/i);
      assert.match(indexMap.get('jobs_status_created_at_idx') ?? '', /status.*created_at/i);

      const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
        SELECT conname
        FROM pg_constraint
        WHERE conname IN (
          'jobs_salary_range_check',
          'job_skills_min_level_check',
          'job_criteria_weight_check'
        )
        ORDER BY conname
      `;
      assert.deepEqual(
        constraints.map((row) => row.conname),
        ['job_criteria_weight_check', 'job_skills_min_level_check', 'jobs_salary_range_check'],
      );

      userId = randomUUID();
      await prisma.user.create({
        data: {
          id: userId,
          email,
          passwordHash: '$argon2id$dummy-hash',
          role: 'employer',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });
      companyId = randomUUID();
      await prisma.company.create({
        data: {
          id: companyId,
          ownerUserId: userId,
          name: companyName,
          verificationStatus: 'verified',
        },
      });
      const skill = await prisma.skill.create({
        data: { name: skillName, category: 'Backend' },
      });
      skillId = skill.id;

      const job = await prisma.job.create({
        data: {
          companyId,
          title: 'Backend Engineer',
          qualifications: 'Menguasai PostgreSQL dan TypeScript',
          jobType: 'full_time',
          salaryMin: 10000000,
          salaryMax: 15000000,
        },
      });
      jobId = job.id;
      assert.ok(job.updatedAt instanceof Date);

      // search_vector generated otomatis dari title + qualifications.
      const matched = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM jobs
        WHERE id = ${jobId}::uuid
          AND search_vector @@ plainto_tsquery('simple', 'PostgreSQL')
      `;
      assert.equal(matched.length, 1);

      const updated = await prisma.job.update({
        where: { id: jobId },
        data: { title: 'Frontend Designer' },
      });
      assert.equal(updated.title, 'Frontend Designer');
      const oldTerm = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM jobs
        WHERE id = ${jobId}::uuid
          AND search_vector @@ plainto_tsquery('simple', 'Backend')
      `;
      assert.equal(oldTerm.length, 0);
      const newTerm = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM jobs
        WHERE id = ${jobId}::uuid
          AND search_vector @@ plainto_tsquery('simple', 'Frontend')
      `;
      assert.equal(newTerm.length, 1);

      // CHECK gaji: salary_min <= salary_max.
      await assert.rejects(
        () =>
          prisma.job.update({
            where: { id: jobId! },
            data: { salaryMin: 20000000, salaryMax: 10000000 },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('jobs_salary_range_check'),
            `error tidak menunjukkan CHECK gaji: ${message}`,
          );
          return true;
        },
      );

      // CHECK min_level 1..5.
      await assert.rejects(
        () =>
          prisma.jobSkill.create({
            data: { jobId: jobId!, skillId: skillId!, isRequired: true, minLevel: 6 },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('job_skills_min_level_check'),
            `error tidak menunjukkan CHECK min_level: ${message}`,
          );
          return true;
        },
      );

      // CHECK bobot 0..100.
      await assert.rejects(
        () =>
          prisma.jobCriterion.create({
            data: {
              jobId: jobId!,
              type: 'skill',
              description: 'Bobot berlebih',
              weight: 101,
              isMandatory: false,
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('job_criteria_weight_check'),
            `error tidak menunjukkan CHECK bobot: ${message}`,
          );
          return true;
        },
      );
    } finally {
      if (jobId) {
        await prisma.job.deleteMany({ where: { id: jobId } }).catch(() => undefined);
      }
      if (skillId) {
        await prisma.jobSkill.deleteMany({ where: { skillId } }).catch(() => undefined);
        await prisma.skill.deleteMany({ where: { id: skillId } }).catch(() => undefined);
      }
      if (userId) {
        await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });
});
