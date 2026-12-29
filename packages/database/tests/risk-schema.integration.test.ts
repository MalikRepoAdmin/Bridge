import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-GJR-01 integrasi skema ghost-job risk PostgreSQL', { skip }, () => {
  it('enum RiskLevel, tabel job_risk_assessments & risk_clarifications, indeks, constraint, dan FK bekerja', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const employerEmail = `risk.schema.emp.${suffix}@example.com`;
    let userId: string | undefined;
    let companyId: string | undefined;
    let jobId: string | undefined;

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`
        SELECT migration_name
        FROM "_prisma_migrations"
        WHERE migration_name = '20261230013000_risk_schema'
      `;
      assert.equal(applied.length, 1);

      const enumValues = await prisma.$queryRaw<Array<{ enumlabel: string }>>`
        SELECT e.enumlabel
        FROM pg_enum e
        JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'RiskLevel'
        ORDER BY e.enumsortorder
      `;
      assert.deepEqual(
        enumValues.map((row) => row.enumlabel),
        ['low', 'medium', 'high', 'insufficient_data'],
      );

      const clarificationColumns = await prisma.$queryRaw<
        Array<{ column_name: string; data_type: string; is_nullable: string }>
      >`
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'risk_clarifications'
          AND column_name IN ('id', 'job_id', 'company_id', 'message', 'created_at')
        ORDER BY column_name
      `;
      assert.deepEqual(
        clarificationColumns.map((column) => column.column_name),
        ['company_id', 'created_at', 'id', 'job_id', 'message'],
      );
      assert.equal(
        clarificationColumns.every((column) => column.is_nullable === 'NO'),
        true,
      );

      const indexes = await prisma.$queryRaw<
        Array<{ indexname: string; indexdef: string }>
      >`
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN (
            'job_risk_assessments_job_id_computed_at_idx',
            'job_risk_assessments_risk_level_idx',
            'risk_clarifications_job_id_created_at_idx',
            'risk_clarifications_company_id_created_at_idx'
          )
      `;
      const indexMap = new Map(indexes.map((row) => [row.indexname, row.indexdef]));
      assert.match(
        indexMap.get('job_risk_assessments_job_id_computed_at_idx') ?? '',
        /job_id.*computed_at.*DESC/i,
      );
      assert.match(
        indexMap.get('job_risk_assessments_risk_level_idx') ?? '',
        /risk_level/i,
      );
      assert.match(
        indexMap.get('risk_clarifications_job_id_created_at_idx') ?? '',
        /job_id.*created_at.*DESC/i,
      );
      assert.match(
        indexMap.get('risk_clarifications_company_id_created_at_idx') ?? '',
        /company_id.*created_at.*DESC/i,
      );

      const constraints = await prisma.$queryRaw<Array<{ conname: string }>>`
        SELECT conname
        FROM pg_constraint
        WHERE conname IN (
          'job_risk_assessments_risk_score_check',
          'job_risk_assessments_job_id_fkey',
          'risk_clarifications_job_id_fkey',
          'risk_clarifications_company_id_fkey'
        )
        ORDER BY conname
      `;
      assert.deepEqual(
        constraints.map((row) => row.conname),
        [
          'job_risk_assessments_job_id_fkey',
          'job_risk_assessments_risk_score_check',
          'risk_clarifications_company_id_fkey',
          'risk_clarifications_job_id_fkey',
        ],
      );

      const user = await prisma.user.create({
        data: {
          email: employerEmail,
          passwordHash: '$argon2id$dummy-hash',
          role: 'employer',
          consentAt: new Date('2026-12-30T00:00:00.000Z'),
        },
      });
      userId = user.id;
      const company = await prisma.company.create({
        data: {
          ownerUserId: user.id,
          name: `PT Risiko ${suffix}`,
          verificationStatus: 'verified',
        },
      });
      companyId = company.id;
      const job = await prisma.job.create({
        data: {
          companyId: company.id,
          title: `Risk Analyst ${suffix}`,
          jobType: 'full_time',
          status: 'open',
        },
      });
      jobId = job.id;

      const assessment = await prisma.jobRiskAssessment.create({
        data: {
          jobId: job.id,
          riskScore: 15,
          riskLevel: 'low',
          signals: [{ key: 'missing_salary', value: true, points: 15, reason: 'Rentang gaji tidak dicantumkan' }],
        },
      });
      assert.equal(assessment.riskLevel, 'low');

      const insufficient = await prisma.jobRiskAssessment.create({
        data: {
          jobId: job.id,
          riskScore: null,
          riskLevel: 'insufficient_data',
          signals: [{ key: 'posting_age', value: 1, points: 0, reason: 'data belum cukup' }],
        },
      });
      assert.equal(insufficient.riskScore, null);

      await assert.rejects(
        () =>
          prisma.jobRiskAssessment.create({
            data: {
              jobId: jobId!,
              riskScore: 101,
              riskLevel: 'high',
              signals: [],
            },
          }),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23514' || message.includes('job_risk_assessments_risk_score_check'),
            `error tidak menunjukkan CHECK risk_score: ${message}`,
          );
          return true;
        },
      );

      const clarification = await prisma.riskClarification.create({
        data: {
          jobId: job.id,
          companyId: company.id,
          message: 'Lowongan aktif dan masih dalam proses seleksi.',
        },
      });
      assert.equal(clarification.jobId, job.id);
      assert.equal(clarification.companyId, company.id);

      await prisma.job.delete({ where: { id: job.id } });
      jobId = undefined;
      assert.equal(
        await prisma.jobRiskAssessment.count({ where: { jobId: job.id } }),
        0,
      );
      assert.equal(
        await prisma.riskClarification.count({ where: { jobId: job.id } }),
        0,
      );
    } finally {
      if (jobId) {
        await prisma.job.deleteMany({ where: { id: jobId } }).catch(() => undefined);
      }
      if (companyId) {
        await prisma.company.deleteMany({ where: { id: companyId } }).catch(() => undefined);
      }
      if (userId) {
        await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });
});
