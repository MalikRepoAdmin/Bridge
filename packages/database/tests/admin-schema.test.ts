import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const migrationPath = `${packageRoot}/prisma/migrations/20261230030000_admin_disabled_at/migration.sql`;

describe('T-ADM-01 schema users.disabled_at (TRD-09)', () => {
  it('User memiliki kolom disabledAt nullable mapped disabled_at', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    assert.match(
      schema,
      /disabledAt\s+DateTime\?\s+@map\("disabled_at"\)\s+@db\.Timestamptz\(6\)/,
    );
  });

  it('migrasi menambah kolom disabled_at secara idempoten', () => {
    const sql = readFileSync(migrationPath, 'utf8');
    assert.match(
      sql,
      /ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "disabled_at" TIMESTAMPTZ\(6\);/,
    );
  });
});
