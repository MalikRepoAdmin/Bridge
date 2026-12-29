import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const matchingMigrationPath = `${packageRoot}/prisma/migrations/20261229210000_matching_schema/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-MAT-01 schema Prisma matching & ranking', () => {
  it('model MatchResult/MatchCriterionScore/MatchFailure + enum MandatoryStatus sesuai TRD-05', () => {
    const schema = readFileSync(schemaPath, 'utf8');

    const result = extractModelBlock(schema, 'MatchResult');
    assert.match(result, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(result, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(result, /\bseekerId\s+String\s+@map\("seeker_id"\)\s+@db\.Uuid/);
    assert.match(result, /\btotalScore\s+Decimal\s+@map\("total_score"\)\s+@db\.Decimal\(5, 2\)/);
    assert.match(result, /\bsummary\s+String\?/);
    assert.match(result, /\bmissingInfo\s+Json\?\s+@map\("missing_info"\)\s+@db\.JsonB/);
    assert.match(result, /\bcoverage\s+Decimal\s+@db\.Decimal\(5, 2\)/);
    assert.match(result, /\bmandatoryStatus\s+MandatoryStatus\s+@map\("mandatory_status"\)/);
    assert.match(result, /\bmodelVersion\s+String\s+@map\("model_version"\)\s+@db\.VarChar\(255\)/);
    assert.match(result, /\bcomputedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("computed_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(result, /@@unique\(\[jobId,\s*seekerId\]\)/);
    assert.match(result, /@@index\(\[jobId,\s*totalScore\(sort:\s*Desc\)\]\)/);
    assert.match(result, /@@index\(\[seekerId,\s*totalScore\(sort:\s*Desc\)\]\)/);
    assert.match(result, /@@map\("match_results"\)/);

    const criterionScore = extractModelBlock(schema, 'MatchCriterionScore');
    assert.match(criterionScore, /\bmatchResultId\s+String\s+@map\("match_result_id"\)\s+@db\.Uuid/);
    assert.match(criterionScore, /\bcriterionId\s+String\s+@map\("criterion_id"\)\s+@db\.Uuid/);
    assert.match(criterionScore, /\bscore\s+Decimal\?\s+@db\.Decimal\(5, 2\)/);
    assert.match(criterionScore, /\breason\s+String/);
    assert.match(criterionScore, /\bevidence\s+String\?/);
    assert.match(criterionScore, /@@unique\(\[matchResultId,\s*criterionId\]\)/);
    assert.match(criterionScore, /@@map\("match_criterion_scores"\)/);

    const failure = extractModelBlock(schema, 'MatchFailure');
    assert.match(failure, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(failure, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(failure, /\bseekerId\s+String\s+@map\("seeker_id"\)\s+@db\.Uuid/);
    assert.match(failure, /\berrorCode\s+String\s+@map\("error_code"\)/);
    assert.match(failure, /\berrorMsg\s+String\s+@map\("error_message"\)/);
    assert.match(failure, /\battempts\s+Int/);
    assert.match(failure, /\bfailedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("failed_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(failure, /@@unique\(\[jobId,\s*seekerId\]\)/);
    assert.match(failure, /@@map\("match_failures"\)/);

    assert.match(schema, /enum MandatoryStatus \{\s*all_met\s+not_met\s+unknown\s*\}/);
  });

  it('migrasi init memuat match_results/match_criterion_scores + indeks; migrasi T-MAT-01 menambah match_failures dan indeks ranking', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    assert.match(initSql, /CREATE TABLE "match_results"/);
    assert.match(initSql, /"missing_info" JSONB/);
    assert.match(initSql, /"coverage" DECIMAL\(5,2\) NOT NULL/);
    assert.match(initSql, /"mandatory_status" "MandatoryStatus" NOT NULL/);
    assert.match(initSql, /CREATE TABLE "match_criterion_scores"/);
    assert.match(initSql, /"score" DECIMAL\(5,2\)/);
    assert.match(initSql, /CREATE UNIQUE INDEX "match_results_job_id_seeker_id_key"/);
    assert.match(initSql, /CREATE INDEX "match_results_job_id_total_score_idx" ON "match_results"\("job_id", "total_score" DESC\)/);
    assert.match(initSql, /"match_results_total_score_check" CHECK \("total_score" >= 0 AND "total_score" <= 100\)/);
    assert.match(initSql, /"match_results_coverage_check" CHECK \("coverage" >= 0 AND "coverage" <= 100\)/);
    assert.match(initSql, /"match_criterion_scores_score_check" CHECK \("score" IS NULL OR \("score" >= 0 AND "score" <= 100\)\)/);

    const sql = readFileSync(matchingMigrationPath, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "match_failures"/);
    assert.match(sql, /"error_code" VARCHAR\(100\) NOT NULL/);
    assert.match(sql, /"error_message" TEXT NOT NULL/);
    assert.match(sql, /"attempts" INTEGER NOT NULL/);
    assert.match(sql, /"failed_at" TIMESTAMPTZ\(6\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /"match_failures_attempts_check" CHECK \("attempts" >= 1\)/);
    assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS "match_failures_job_id_seeker_id_key"/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "match_failures_job_id_failed_at_idx"/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "match_results_seeker_id_total_score_idx"/);
    assert.match(sql, /FOREIGN KEY \("job_id"\) REFERENCES "jobs"\("id"\) ON DELETE CASCADE/);
    assert.match(sql, /FOREIGN KEY \("seeker_id"\) REFERENCES "seeker_profiles"\("id"\) ON DELETE CASCADE/);
  });
});
