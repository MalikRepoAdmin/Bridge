import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const cvMigrationPath = `${packageRoot}/prisma/migrations/20261229200000_cv_schema/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-CV-01 schema Prisma cvs', () => {
  it('model Cv memuat kolom, enum, relasi, dan index komposit sesuai TRD-03', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const cv = extractModelBlock(schema, 'Cv');

    assert.match(cv, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(cv, /\bseekerId\s+String\s+@map\("seeker_id"\)\s+@db\.Uuid/);
    assert.match(cv, /\bsource\s+CvSource/);
    assert.match(cv, /\bfileUrl\s+String\?\s+@map\("file_url"\)/);
    assert.match(cv, /\bparsedData\s+Json\?\s+@map\("parsed_data"\)\s+@db\.JsonB/);
    assert.match(cv, /\bparseStatus\s+ParseStatus\s+@default\(pending\)\s+@map\("parse_status"\)/);
    assert.match(cv, /embedding\s+Unsupported\("vector\(1536\)"\)\?/);
    assert.match(
      cv,
      /\bembeddingModelVersion\s+String\?\s+@map\("embedding_model_version"\)\s+@db\.VarChar\(255\)/,
    );
    assert.match(
      cv,
      /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)\s+@db\.Timestamptz\(6\)/,
    );
    assert.match(cv, /\bdeletedAt\s+DateTime\?\s+@map\("deleted_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(
      cv,
      /seeker\s+SeekerProfile\s+@relation\(fields:\s*\[seekerId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/,
    );
    assert.match(cv, /@@index\(\[seekerId,\s*deletedAt\]\)/);
    assert.match(cv, /@@map\("cvs"\)/);

    assert.match(schema, /enum CvSource \{\s*upload\s+builder\s*\}/);
    assert.match(schema, /enum ParseStatus \{\s*pending\s+processing\s+success\s+failed\s*\}/);
  });

  it('migrasi init memuat tabel cvs + HNSW; migrasi T-CV-01 menambah embedding_model_version dan index komposit', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    assert.match(initSql, /CREATE TABLE "cvs"/);
    assert.match(initSql, /"deleted_at" TIMESTAMPTZ\(6\)/);
    assert.match(initSql, /"embedding" vector\(1536\)/);
    assert.match(
      initSql,
      /CREATE INDEX "idx_cvs_embedding" ON "cvs" USING hnsw \("embedding" vector_cosine_ops\)/,
    );

    const sql = readFileSync(cvMigrationPath, 'utf8');
    assert.match(sql, /ALTER TABLE "cvs" ADD COLUMN IF NOT EXISTS "embedding_model_version" VARCHAR\(255\)/);
    assert.match(sql, /ALTER TABLE "cvs" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ\(6\)/);
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "cvs_seeker_id_deleted_at_idx" ON "cvs"\("seeker_id", "deleted_at"\)/,
    );
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "idx_cvs_embedding" ON "cvs" USING hnsw \("embedding" vector_cosine_ops\)/,
    );
  });
});
