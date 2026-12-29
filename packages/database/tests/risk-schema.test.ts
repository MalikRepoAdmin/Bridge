import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const riskMigrationPath = `${packageRoot}/prisma/migrations/20261230013000_risk_schema/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-GJR-01 schema Prisma ghost-job risk', () => {
  it('model JobRiskAssessment, RiskClarification, enum RiskLevel, relasi, dan indeks sesuai TRD-10', () => {
    const schema = readFileSync(schemaPath, 'utf8');

    assert.match(
      schema,
      /enum RiskLevel \{\s*low\s+medium\s+high\s+insufficient_data\s*\}/,
    );

    const assessment = extractModelBlock(schema, 'JobRiskAssessment');
    assert.match(assessment, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(assessment, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(
      assessment,
      /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/,
    );
    assert.ok(
      /riskScore\s+Decimal\?\s+@map\("risk_score"\)\s+@db\.Decimal\(5,\s*2\)/.test(
        assessment,
      ),
    );
    assert.match(assessment, /\briskLevel\s+RiskLevel\s+@map\("risk_level"\)/);
    assert.match(assessment, /\bsignals\s+Json\s+@db\.JsonB/);
    assert.match(
      assessment,
      /\bcomputedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("computed_at"\)\s+@db\.Timestamptz\(6\)/,
    );
    assert.match(assessment, /@@index\(\[jobId,\s*computedAt\(sort:\s*Desc\)\]\)/);
    assert.match(assessment, /@@index\(\[riskLevel\]\)/);
    assert.match(assessment, /@@map\("job_risk_assessments"\)/);

    const clarification = extractModelBlock(schema, 'RiskClarification');
    assert.match(clarification, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(clarification, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(
      clarification,
      /\bcompanyId\s+String\s+@map\("company_id"\)\s+@db\.Uuid/,
    );
    assert.match(clarification, /^\s*message\s+String\s*$/m);
    assert.match(
      clarification,
      /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)\s+@db\.Timestamptz\(6\)/,
    );
    assert.match(
      clarification,
      /job\s+Job\s+@relation\(fields:\s*\[jobId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/,
    );
    assert.match(
      clarification,
      /company\s+Company\s+@relation\(fields:\s*\[companyId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/,
    );
    assert.match(
      clarification,
      /@@index\(\[jobId,\s*createdAt\(sort:\s*Desc\)\]\)/,
    );
    assert.match(clarification, /@@map\("risk_clarifications"\)/);

    const job = extractModelBlock(schema, 'Job');
    assert.match(job, /\briskAssessments\s+JobRiskAssessment\[\]/);
    assert.match(job, /\briskClarifications\s+RiskClarification\[\]/);

    const company = extractModelBlock(schema, 'Company');
    assert.match(company, /\briskClarifications\s+RiskClarification\[\]/);
  });

  it('migrasi init memuat job_risk_assessments; migrasi T-GJR-01 menambah risk_clarifications dan indeks assessment', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    assert.match(
      initSql,
      /CREATE TYPE "RiskLevel" AS ENUM \('low', 'medium', 'high', 'insufficient_data'\)/,
    );
    assert.match(initSql, /CREATE TABLE "job_risk_assessments"/);
    assert.match(initSql, /"signals" JSONB NOT NULL/);
    assert.match(initSql, /"risk_score" DECIMAL\(5,2\)/);
    assert.match(
      initSql,
      /CREATE INDEX "job_risk_assessments_job_id_computed_at_idx" ON "job_risk_assessments"\("job_id", "computed_at" DESC\)/,
    );
    assert.match(
      initSql,
      /CREATE INDEX "job_risk_assessments_risk_level_idx" ON "job_risk_assessments"\("risk_level"\)/,
    );
    assert.match(initSql, /job_risk_assessments_risk_score_check/);

    const sql = readFileSync(riskMigrationPath, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "risk_clarifications"/);
    assert.match(sql, /"job_id" UUID NOT NULL/);
    assert.match(sql, /"company_id" UUID NOT NULL/);
    assert.match(sql, /"message" TEXT NOT NULL/);
    assert.match(
      sql,
      /"created_at" TIMESTAMPTZ\(6\) NOT NULL DEFAULT CURRENT_TIMESTAMP/,
    );
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "risk_clarifications_job_id_created_at_idx"\s+ON "risk_clarifications"\("job_id", "created_at" DESC\)/,
    );
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "job_risk_assessments_job_id_computed_at_idx"\s+ON "job_risk_assessments"\("job_id", "computed_at" DESC\)/,
    );
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "job_risk_assessments_risk_level_idx"\s+ON "job_risk_assessments"\("risk_level"\)/,
    );
    assert.match(sql, /risk_clarifications_job_id_fkey/);
    assert.match(sql, /risk_clarifications_company_id_fkey/);
  });
});
