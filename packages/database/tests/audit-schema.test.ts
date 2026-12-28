import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const auditMigrationPath = `${packageRoot}/prisma/migrations/20261228135500_audit_logs_append_only/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-ANA-01 schema audit_logs + trigger/REVOKE append-only', () => {
  it('AuditLog memiliki metadata opsional, relasi user ON DELETE SET NULL, dan indeks penelusuran', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const block = extractModelBlock(schema, 'AuditLog');

    assert.match(block, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(block, /\buserId\s+String\?\s+@map\("user_id"\)\s+@db\.Uuid/);
    assert.match(block, /\baction\s+String\s+@db\.VarChar\(100\)/);
    assert.match(block, /\bentity\s+String\s+@db\.VarChar\(100\)/);
    assert.match(block, /\bentityId\s+String\?\s+@map\("entity_id"\)\s+@db\.Uuid/);
    assert.match(block, /\bmetadata\s+Json\?\s+@db\.JsonB/);
    assert.match(block, /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(block, /user\s+User\?\s+@relation\(fields:\s*\[userId\],\s*references:\s*\[id\],\s*onDelete:\s*SetNull\)/);
    assert.match(block, /@@index\(\[entity, entityId\]\)/);
    assert.match(block, /@@index\(\[createdAt\]\)/);
    assert.match(block, /@@index\(\[userId\]\)/);
    assert.match(block, /@@map\("audit_logs"\)/);
  });

  it('migrasi menambahkan metadata, indeks, function, trigger UPDATE/DELETE/TRUNCATE, dan REVOKE', () => {
    assert.equal(existsSync(auditMigrationPath), true);
    const sql = readFileSync(auditMigrationPath, 'utf8');

    assert.match(sql, /ALTER TABLE "audit_logs" ADD COLUMN "metadata" JSONB/);
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "audit_logs_entity_entity_id_idx" ON "audit_logs"\("entity", "entity_id"\)/,
    );
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx" ON "audit_logs"\("created_at"\)/,
    );
    assert.match(
      sql,
      /CREATE INDEX IF NOT EXISTS "audit_logs_user_id_idx" ON "audit_logs"\("user_id"\)/,
    );

    assert.match(sql, /CREATE OR REPLACE FUNCTION prevent_audit_mutation\(\) RETURNS trigger/);
    assert.match(sql, /RAISE EXCEPTION 'audit_logs is append-only'/);
    assert.match(
      sql,
      /CREATE TRIGGER "trg_audit_append_only"\s+BEFORE UPDATE OR DELETE ON "audit_logs"\s+FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation\(\)/,
    );
    assert.match(
      sql,
      /CREATE TRIGGER "trg_audit_append_only_truncate"\s+BEFORE TRUNCATE ON "audit_logs"\s+FOR EACH STATEMENT EXECUTE FUNCTION prevent_audit_mutation\(\)/,
    );
    assert.match(sql, /REVOKE UPDATE, DELETE ON TABLE "audit_logs" FROM PUBLIC/);

    // Satu-satunya UPDATE yang diizinkan: anonimisasi user_id -> NULL tanpa perubahan kolom lain.
    assert.match(sql, /TG_OP = 'UPDATE'/);
    assert.match(sql, /OLD\.user_id IS NOT NULL\s+AND NEW\.user_id IS NULL/);
    assert.match(sql, /NEW\.action IS NOT DISTINCT FROM OLD\.action/);
  });
});
