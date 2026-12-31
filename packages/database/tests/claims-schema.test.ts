import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const claimsMigrationPath = `${packageRoot}/prisma/migrations/20261230020000_claims_schema/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-CLM-01 schema Prisma cv_claims & evidence_requests', () => {
  it('model CvClaim/EvidenceRequest, enum, relasi, dan indeks sesuai TRD-11', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    assert.match(
      schema,
      /enum ClaimType \{\s*skill\s+experience\s+education\s+certification\s*\}/,
    );
    assert.match(
      schema,
      /enum ClaimStatus \{\s*VERIFIED_CREDENTIAL\s+PROOF_LINK\s+UNVERIFIED_CLAIM\s*\}/,
    );
    assert.match(
      schema,
      /enum EvidenceStatus \{\s*draft\s+sent\s+responded\s+declined\s+expired\s*\}/,
    );

    const claim = extractModelBlock(schema, 'CvClaim');
    assert.match(claim, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(claim, /\bcvId\s+String\s+@map\("cv_id"\)\s+@db\.Uuid/);
    assert.match(claim, /\bclaimType\s+ClaimType\s+@map\("claim_type"\)/);
    assert.match(claim, /\bclaimText\s+String\s+@map\("claim_text"\)/);
    assert.match(
      claim,
      /\bstatus\s+ClaimStatus\s+@default\(UNVERIFIED_CLAIM\)/,
    );
    assert.match(claim, /\bproofUrl\s+String\?\s+@map\("proof_url"\)/);
    assert.match(claim, /\bsourceQuote\s+String\?\s+@map\("source_quote"\)/);
    assert.match(claim, /\bverifiedAt\s+DateTime\?\s+@map\("verified_at"\)/);
    assert.match(claim, /@@index\(\[cvId\]\)/);
    assert.match(claim, /@@map\("cv_claims"\)/);

    const evidence = extractModelBlock(schema, 'EvidenceRequest');
    assert.match(evidence, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(evidence, /\bclaimId\s+String\s+@map\("claim_id"\)\s+@db\.Uuid/);
    assert.match(evidence, /\breferenceName\s+String\s+@map\("reference_name"\)/);
    assert.match(evidence, /\breferenceEmail\s+String\s+@map\("reference_email"\)/);
    assert.match(evidence, /\bmessage\s+String\?/);
    assert.match(
      evidence,
      /\bstatus\s+EvidenceStatus\s+@default\(draft\)/,
    );
    assert.match(
      evidence,
      /\btokenHash\s+String\?\s+@unique\s+@map\("token_hash"\)/,
    );
    assert.match(evidence, /\bexpiresAt\s+DateTime\?\s+@map\("expires_at"\)/);
    assert.match(evidence, /\bsentAt\s+DateTime\?\s+@map\("sent_at"\)/);
    assert.match(evidence, /\brespondedAt\s+DateTime\?\s+@map\("responded_at"\)/);
    assert.match(evidence, /\bresponse\s+Json\?\s+@db\.JsonB/);
    assert.match(evidence, /@@index\(\[claimId\]\)/);
    assert.match(evidence, /@@map\("evidence_requests"\)/);
  });

  it('migrasi init memuat tabel/enum; migrasi T-CLM-01 menambah source_quote, token_hash unik, dan dedup klaim', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    assert.match(
      initSql,
      /CREATE TYPE "ClaimType" AS ENUM \('skill', 'experience', 'education', 'certification'\)/,
    );
    assert.match(
      initSql,
      /CREATE TYPE "ClaimStatus" AS ENUM \('VERIFIED_CREDENTIAL', 'PROOF_LINK', 'UNVERIFIED_CLAIM'\)/,
    );
    assert.match(
      initSql,
      /CREATE TYPE "EvidenceStatus" AS ENUM \('draft', 'sent', 'responded', 'declined', 'expired'\)/,
    );
    assert.match(initSql, /CREATE TABLE "cv_claims"/);
    assert.match(initSql, /CREATE TABLE "evidence_requests"/);

    const sql = readFileSync(claimsMigrationPath, 'utf8');
    assert.match(
      sql,
      /ALTER TABLE "cv_claims" ADD COLUMN IF NOT EXISTS "source_quote" TEXT/,
    );
    assert.match(
      sql,
      /CREATE UNIQUE INDEX IF NOT EXISTS "evidence_requests_token_hash_key"\s+ON "evidence_requests"\("token_hash"\)/,
    );
    assert.match(
      sql,
      /CREATE UNIQUE INDEX IF NOT EXISTS "cv_claims_cv_claim_dedup_key"\s+ON "cv_claims"\("cv_id", "claim_type", lower\(btrim\("claim_text"\)\)\)/,
    );
  });
});
