import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const jobsMigrationPath = `${packageRoot}/prisma/migrations/20261229183000_jobs_search_and_columns/migration.sql`;
const publishedAtMigrationPath = `${packageRoot}/prisma/migrations/20261229190000_jobs_published_at/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-LOW-01 schema Prisma lowongan, job_skills, job_criteria', () => {
  it('model Job/JobSkill/JobCriterion memuat kolom, enum, relasi, dan indeks sesuai TRD-04', () => {
    const schema = readFileSync(schemaPath, 'utf8');

    const job = extractModelBlock(schema, 'Job');
    assert.match(job, /\bcompanyId\s+String\s+@map\("company_id"\)\s+@db\.Uuid/);
    assert.match(job, /\bisRemote\s+Boolean\s+@default\(false\)\s+@map\("is_remote"\)/);
    assert.match(job, /\bjobType\s+JobType\s+@map\("job_type"\)/);
    assert.match(job, /\bsalaryMin\s+Int\?\s+@map\("salary_min"\)/);
    assert.match(job, /\bsalaryMax\s+Int\?\s+@map\("salary_max"\)/);
    assert.match(job, /\bstatus\s+JobStatus\s+@default\(draft\)/);
    assert.match(job, /\bpublishedAt\s+DateTime\?\s+@map\("published_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(job, /embedding\s+Unsupported\("vector\(1536\)"\)\?/);
    assert.match(job, /\bembeddingModelVersion\s+String\?\s+@map\("embedding_model_version"\)\s+@db\.VarChar\(255\)/);
    assert.match(job, /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(job, /\bupdatedAt\s+DateTime\s+@updatedAt\s+@map\("updated_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(job, /company\s+Company\s+@relation\(fields:\s*\[companyId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/);
    assert.match(job, /@@index\(\[status, companyId\]\)/);
    assert.match(job, /@@index\(\[status, createdAt\(sort: Desc\)\]\)/);
    assert.match(job, /@@index\(\[companyId\]\)/);
    assert.match(job, /@@map\("jobs"\)/);

    const jobSkill = extractModelBlock(schema, 'JobSkill');
    assert.match(jobSkill, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(jobSkill, /\bskillId\s+String\s+@map\("skill_id"\)\s+@db\.Uuid/);
    assert.match(jobSkill, /\bisRequired\s+Boolean\s+@default\(false\)\s+@map\("is_required"\)/);
    assert.match(jobSkill, /\bminLevel\s+Int\?\s+@map\("min_level"\)\s+@db\.SmallInt/);
    assert.match(jobSkill, /@@id\(\[jobId, skillId\]\)/);
    assert.match(jobSkill, /@@map\("job_skills"\)/);

    const criterion = extractModelBlock(schema, 'JobCriterion');
    assert.match(criterion, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(criterion, /\btype\s+CriterionType/);
    assert.match(criterion, /\bweight\s+Decimal\s+@db\.Decimal\(5, 2\)/);
    assert.match(criterion, /\bisMandatory\s+Boolean\s+@default\(false\)\s+@map\("is_mandatory"\)/);
    assert.match(criterion, /@@index\(\[jobId\]\)/);
    assert.match(criterion, /@@map\("job_criteria"\)/);

    assert.match(schema, /enum JobStatus \{\s*draft\s+open\s+closed\s*\}/);
    assert.match(schema, /enum JobType \{\s*full_time\s+part_time\s+contract\s+internship\s+freelance\s*\}/);
    assert.match(
      schema,
      /enum CriterionType \{\s*skill\s+experience\s+technical\s+education\s+certification\s+special\s*\}/,
    );
  });

  it('migrasi init memuat constraint gaji/level/bobot + pgvector; migrasi T-LOW-01 menambah kolom, FTS GIN, dan indeks katalog', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    assert.match(initSql, /"is_remote" BOOLEAN NOT NULL DEFAULT false/);
    assert.match(initSql, /"embedding" vector\(1536\)/);
    assert.match(initSql, /"jobs_salary_range_check" CHECK \("salary_min" IS NULL OR "salary_max" IS NULL OR "salary_min" <= "salary_max"\)/);
    assert.match(initSql, /"job_skills_min_level_check" CHECK \("min_level" IS NULL OR \("min_level" >= 1 AND "min_level" <= 5\)\)/);
    assert.match(initSql, /"job_criteria_weight_check" CHECK \("weight" >= 0 AND "weight" <= 100\)/);
    assert.match(initSql, /CREATE INDEX "idx_jobs_embedding" ON "jobs" USING hnsw \("embedding" vector_cosine_ops\)/);

    const sql = readFileSync(jobsMigrationPath, 'utf8');
    assert.match(sql, /ALTER TABLE "jobs" ADD COLUMN "embedding_model_version" VARCHAR\(255\)/);
    assert.match(sql, /ALTER TABLE "jobs" ADD COLUMN "updated_at" TIMESTAMPTZ\(6\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /ADD COLUMN IF NOT EXISTS "is_remote" BOOLEAN NOT NULL DEFAULT false/);
    assert.match(sql, /ADD COLUMN "search_vector" tsvector/);
    assert.match(sql, /to_tsvector\('simple', coalesce\("title", ''\) \|\| ' ' \|\| coalesce\("qualifications", ''\)\)/);
    assert.match(sql, /CREATE INDEX "idx_jobs_search_vector" ON "jobs" USING gin \("search_vector"\)/);
    assert.match(sql, /CREATE INDEX "jobs_status_created_at_idx" ON "jobs"\("status", "created_at" DESC\)/);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS "idx_jobs_embedding" ON "jobs" USING hnsw \("embedding" vector_cosine_ops\)/);

    const publishedSql = readFileSync(publishedAtMigrationPath, 'utf8');
    assert.match(publishedSql, /ALTER TABLE "jobs" ADD COLUMN "published_at" TIMESTAMPTZ\(6\)/);
  });
});
