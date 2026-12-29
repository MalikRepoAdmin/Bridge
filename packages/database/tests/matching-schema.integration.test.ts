import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-MAT-01 integrasi skema matching PostgreSQL', { skip }, () => {
  it('tabel match_failures, kolom/enum/constraint, unique pair, CHECK nilai, dan indeks ranking bekerja', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const seekerEmail = `matching.schema.seeker.${suffix}@example.com`;
    const employerEmail = `matching.schema.emp.${suffix}@example.com`;
    const seekerUserId = randomUUID();
    const employerUserId = randomUUID();
    const seekerProfileId = randomUUID();
    const companyId = randomUUID();

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`
        SELECT migration_name
        FROM "_prisma_migrations"
        WHERE migration_name = '20261229210000_matching_schema'
      `;
      assert.equal(applied.length, 1);

      const enumValues = await prisma.$queryRaw<Array<{ enumlabel: string }>>`
        SELECT e.enumlabel
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'MandatoryStatus'
        ORDER BY e.enumsortorder
      `;
      assert.deepEqual(
        enumValues.map((row) => row.enumlabel),
        ['all_met', 'not_met', 'unknown'],
      );

      const failureColumns = await prisma.$queryRaw<
        Array<{ column_name: string; data_type: string; is_nullable: string }>
      >`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'match_failures'
          AND column_name IN ('job_id', 'seeker_id', 'error_code', 'error_message', 'attempts', 'failed_at')
        ORDER BY column_name
      `;
      assert.deepEqual(
        failureColumns.map((column) => column.column_name),
        ['attempts', 'error_code', 'error_message', 'failed_at', 'job_id', 'seeker_id'],
      );

      const indexes = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'match_results_job_id_total_score_idx',
            'match_results_seeker_id_total_score_idx',
            'match_results_job_id_seeker_id_key',
            'match_criterion_scores_match_result_id_criterion_id_key',
            'match_failures_job_id_seeker_id_key',
            'match_failures_job_id_failed_at_idx'
          )
      `;
      const indexMap = new Map(indexes.map((row) => [row.indexname, row.indexdef]));
      assert.match(indexMap.get('match_results_job_id_total_score_idx') ?? '', /job_id.*total_score.*DESC/i);
      assert.match(indexMap.get('match_results_seeker_id_total_score_idx') ?? '', /seeker_id.*total_score.*DESC/i);
      assert.match(indexMap.get('match_results_job_id_seeker_id_key') ?? '', /UNIQUE/i);
      assert.match(indexMap.get('match_criterion_scores_match_result_id_criterion_id_key') ?? '', /UNIQUE/i);
      assert.match(indexMap.get('match_failures_job_id_seeker_id_key') ?? '', /UNIQUE/i);
      assert.match(indexMap.get('match_failures_job_id_failed_at_idx') ?? '', /job_id.*failed_at/i);

      const checks = await prisma.$queryRaw<Array<{ conname: string }>>`
        SELECT conname
        FROM pg_constraint
        WHERE conname IN (
          'match_results_total_score_check',
          'match_results_coverage_check',
          'match_criterion_scores_score_check',
          'match_failures_attempts_check'
        )
        ORDER BY conname
      `;
      assert.deepEqual(
        checks.map((row) => row.conname),
        [
          'match_criterion_scores_score_check',
          'match_failures_attempts_check',
          'match_results_coverage_check',
          'match_results_total_score_check',
        ],
      );

      await prisma.user.create({
        data: {
          id: seekerUserId,
          email: seekerEmail,
          passwordHash: '$argon2id$dummy-hash',
          role: 'seeker',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });
      await prisma.seekerProfile.create({
        data: { id: seekerProfileId, userId: seekerUserId, fullName: 'Kandidat Match' },
      });
      await prisma.user.create({
        data: {
          id: employerUserId,
          email: employerEmail,
          passwordHash: '$argon2id$dummy-hash',
          role: 'employer',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });
      await prisma.company.create({
        data: {
          id: companyId,
          ownerUserId: employerUserId,
          name: `PT Matching ${suffix}`,
          verificationStatus: 'verified',
        },
      });

      const job = await prisma.job.create({
        data: {
          companyId,
          title: 'Backend Engineer',
          jobType: 'full_time',
          status: 'open',
        },
      });
      const criterion = await prisma.jobCriterion.create({
        data: {
          jobId: job.id,
          type: 'skill',
          description: 'Menguasai PostgreSQL',
          weight: 100,
          isMandatory: true,
        },
      });

      const created = await prisma.matchResult.create({
        data: {
          jobId: job.id,
          seekerId: seekerProfileId,
          totalScore: 72.5,
          coverage: 80,
          mandatoryStatus: 'all_met',
          summary: '2/3 indikator terisi.',
          missingInfo: [
            { criterion_id: criterion.id, description: 'Sertifikasi', reason: 'bukti tidak ditemukan' },
          ],
          modelVersion: 'test:model/indicator_scoring@v1',
        },
      });

      await prisma.matchCriterionScore.create({
        data: {
          matchResultId: created.id,
          criterionId: criterion.id,
          score: 80,
          reason: 'Bukti ditemukan.',
          evidence: 'PostgreSQL 3 tahun',
        },
      });

      // Upsert (job_id, seeker_id) memperbarui baris yang sama (AC-12).
      const updated = await prisma.matchResult.upsert({
        where: { jobId_seekerId: { jobId: job.id, seekerId: seekerProfileId } },
        create: {
          jobId: job.id,
          seekerId: seekerProfileId,
          totalScore: 0,
          coverage: 0,
          mandatoryStatus: 'unknown',
          modelVersion: 'unused',
        },
        update: {
          totalScore: 90,
          coverage: 100,
          mandatoryStatus: 'all_met',
          modelVersion: 'test:model/indicator_scoring@v2',
          computedAt: new Date('2026-12-29T12:00:00.000Z'),
        },
      });
      assert.equal(updated.id, created.id);
      const count = await prisma.matchResult.count({
        where: { jobId: job.id, seekerId: seekerProfileId },
      });
      assert.equal(count, 1);

      const failure = await prisma.matchFailure.create({
        data: {
          jobId: job.id,
          seekerId: seekerProfileId,
          errorCode: 'AI_OUTPUT_INVALID',
          errorMsg: 'Keluaran tidak sesuai skema.',
          attempts: 3,
        },
      });
      await assert.rejects(
        () =>
          prisma.matchFailure.create({
            data: {
              jobId: job.id,
              seekerId: seekerProfileId,
              errorCode: 'AI_OUTPUT_INVALID',
              errorMsg: 'Duplikat.',
              attempts: 1,
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === 'P2002' || code === '23505' || message.includes('match_failures_job_id_seeker_id_key'),
            `error tidak menunjukkan unique violation: ${message}`,
          );
          return true;
        },
      );

      await assert.rejects(
        () =>
          prisma.matchFailure.create({
            data: {
              jobId: job.id,
              seekerId: seekerProfileId,
              errorCode: 'TEST',
              errorMsg: 'Attempts 0',
              attempts: 0,
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('match_failures_attempts_check'),
            `error tidak menunjukkan CHECK attempts: ${message}`,
          );
          return true;
        },
      );

      await prisma.matchFailure.delete({ where: { id: failure.id } });
      assert.equal(
        await prisma.matchFailure.count({ where: { jobId: job.id, seekerId: seekerProfileId } }),
        0,
      );
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: [seekerUserId, employerUserId] } } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });
});
