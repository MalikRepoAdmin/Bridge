import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const migrationPath = `${packageRoot}/prisma/migrations/20270101120000_fe_be_api_gaps/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('FE-BE-API-GAPS schema Prisma & migrasi', () => {
  it('schema memuat kolom/tabel baru untuk menutup selisih kontrak FE-BE', () => {
    const schema = readFileSync(schemaPath, 'utf8');

    const company = extractModelBlock(schema, 'Company');
    assert.match(company, /\blogoUrl\s+String\?\s+@map\("logo_url"\)/);
    assert.match(
      company,
      /\bupdatedAt\s+DateTime\s+@default\(now\(\)\)\s+@updatedAt\s+@map\("updated_at"\)/,
    );

    const cv = extractModelBlock(schema, 'Cv');
    assert.match(cv, /\bfileName\s+String\?\s+@map\("file_name"\)/);

    const application = extractModelBlock(schema, 'Application');
    assert.match(application, /\bexpectedSalary\s+Int\?\s+@map\("expected_salary"\)/);

    const savedJob = extractModelBlock(schema, 'SavedJob');
    assert.match(savedJob, /@@id\(\[seekerId,\s*jobId\]\)/);
    assert.match(savedJob, /@@map\("saved_jobs"\)/);

    const dismissedJob = extractModelBlock(schema, 'DismissedJob');
    assert.match(dismissedJob, /@@id\(\[seekerId,\s*jobId\]\)/);
    assert.match(dismissedJob, /@@map\("dismissed_jobs"\)/);
  });

  it('migrasi menambahkan kolom dan tabel secara idempoten', () => {
    const sql = readFileSync(migrationPath, 'utf8');
    assert.match(
      sql,
      /ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "logo_url" TEXT/,
    );
    assert.match(
      sql,
      /ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ\(6\)/,
    );
    assert.match(
      sql,
      /ALTER TABLE "cvs" ADD COLUMN IF NOT EXISTS "file_name" VARCHAR\(255\)/,
    );
    assert.match(
      sql,
      /ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "expected_salary" INTEGER/,
    );
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "saved_jobs"/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "dismissed_jobs"/);
  });
});
