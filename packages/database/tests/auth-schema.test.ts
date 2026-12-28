import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const refreshMigrationPath = `${packageRoot}/prisma/migrations/20261227154500_add_refresh_tokens/migration.sql`;
const resetMigrationPath = `${packageRoot}/prisma/migrations/20261228134500_add_password_reset_tokens/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-AUT-01 schema Prisma auth: users + refresh_tokens + password_reset_tokens', () => {
  it('User memiliki email unik dan consent_at wajib serta relasi token', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const userBlock = extractModelBlock(schema, 'User');

    assert.match(userBlock, /\bemail\s+String\s+@unique\s+@db\.VarChar\(320\)/);
    assert.match(userBlock, /\bconsentAt\s+DateTime\s+@map\("consent_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.doesNotMatch(userBlock, /\bconsentAt\s+DateTime\?/);
    assert.match(userBlock, /\brefreshTokens\s+RefreshToken\[\]/);
    assert.match(userBlock, /\bpasswordResetTokens\s+PasswordResetToken\[\]/);
    assert.match(userBlock, /@@map\("users"\)/);
  });

  it('RefreshToken dan PasswordResetToken sesuai TRD-01 §3 dengan token hash unik dan cascade', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const refreshBlock = extractModelBlock(schema, 'RefreshToken');
    assert.match(refreshBlock, /\buserId\s+String\s+@map\("user_id"\)\s+@db\.Uuid/);
    assert.match(refreshBlock, /\btokenHash\s+String\s+@unique\s+@map\("token_hash"\)\s+@db\.VarChar\(64\)/);
    assert.match(refreshBlock, /\bfamilyId\s+String\s+@map\("family_id"\)\s+@db\.Uuid/);
    assert.match(refreshBlock, /\bexpiresAt\s+DateTime\s+@map\("expires_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(refreshBlock, /\brevokedAt\s+DateTime\?\s+@map\("revoked_at"\)/);
    assert.match(refreshBlock, /\breplacedById\s+String\?\s+@map\("replaced_by_id"\)/);
    assert.match(refreshBlock, /onDelete:\s*Cascade/);
    assert.match(refreshBlock, /@@map\("refresh_tokens"\)/);

    const resetBlock = extractModelBlock(schema, 'PasswordResetToken');
    assert.match(resetBlock, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(resetBlock, /\buserId\s+String\s+@map\("user_id"\)\s+@db\.Uuid/);
    assert.match(resetBlock, /\btokenHash\s+String\s+@unique\s+@map\("token_hash"\)\s+@db\.VarChar\(64\)/);
    assert.match(resetBlock, /\bexpiresAt\s+DateTime\s+@map\("expires_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(resetBlock, /\busedAt\s+DateTime\?\s+@map\("used_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(resetBlock, /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)/);
    assert.match(resetBlock, /user\s+User\s+@relation\(fields:\s*\[userId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/);
    assert.match(resetBlock, /@@index\(\[userId\]\)/);
    assert.match(resetBlock, /@@index\(\[expiresAt\]\)/);
    assert.match(resetBlock, /@@map\("password_reset_tokens"\)/);
  });

  it('migrasi awal & lanjutan memuat email unik, consent_at NOT NULL, dan tabel password_reset_tokens', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    assert.match(initSql, /CREATE UNIQUE INDEX "users_email_key" ON "users"\("email"\)/);
    assert.match(initSql, /"consent_at" TIMESTAMPTZ\(6\) NOT NULL/);

    const refreshSql = readFileSync(refreshMigrationPath, 'utf8');
    assert.match(refreshSql, /CREATE TABLE "refresh_tokens"/);
    assert.match(refreshSql, /CREATE UNIQUE INDEX "refresh_tokens_token_hash_key"/);
    assert.match(refreshSql, /FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE/);

    assert.equal(existsSync(resetMigrationPath), true);
    const resetSql = readFileSync(resetMigrationPath, 'utf8');
    assert.match(resetSql, /CREATE TABLE "password_reset_tokens"/);
    assert.match(resetSql, /"id" UUID NOT NULL/);
    assert.match(resetSql, /"user_id" UUID NOT NULL/);
    assert.match(resetSql, /"token_hash" VARCHAR\(64\) NOT NULL/);
    assert.match(resetSql, /"expires_at" TIMESTAMPTZ\(6\) NOT NULL/);
    assert.match(resetSql, /"used_at" TIMESTAMPTZ\(6\)/);
    assert.match(resetSql, /"created_at" TIMESTAMPTZ\(6\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(resetSql, /CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"\("token_hash"\)/);
    assert.match(resetSql, /CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens"\("user_id"\)/);
    assert.match(resetSql, /CREATE INDEX "password_reset_tokens_expires_at_idx" ON "password_reset_tokens"\("expires_at"\)/);
    assert.match(
      resetSql,
      /ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY \("user_id"\) REFERENCES "users"\("id"\) ON DELETE CASCADE ON UPDATE CASCADE/,
    );
  });
});
