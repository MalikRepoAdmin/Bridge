import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-LAM-01 schema Prisma lamaran & autofill', () => {
  it('model Application/ApplicationStatusHistory/ApplicationDraft + enum sesuai TRD-06', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    const application = extractModelBlock(schema, 'Application');
    assert.match(application, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(application, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(application, /\bseekerId\s+String\s+@map\("seeker_id"\)\s+@db\.Uuid/);
    assert.match(application, /\bcvId\s+String\s+@map\("cv_id"\)\s+@db\.Uuid/);
    assert.match(application, /\bcoverLetter\s+String\?\s+@map\("cover_letter"\)/);
    assert.match(application, /\bstatus\s+ApplicationStatus\s+@default\(submitted\)/);
    assert.match(application, /\bappliedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("applied_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(application, /@@unique\(\[jobId,\s*seekerId\]\)/);
    assert.match(application, /@@index\(\[jobId,\s*status\]\)/);
    assert.match(application, /@@index\(\[seekerId\]\)/);
    assert.match(application, /@@map\("applications"\)/);

    const history = extractModelBlock(schema, 'ApplicationStatusHistory');
    assert.match(history, /\bapplicationId\s+String\s+@map\("application_id"\)\s+@db\.Uuid/);
    assert.match(history, /\bstatus\s+ApplicationStatus/);
    assert.match(history, /\bchangedBy\s+String\?\s+@map\("changed_by"\)\s+@db\.Uuid/);
    assert.match(history, /\bnote\s+String\?/);
    assert.match(history, /\bchangedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("changed_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(history, /@@index\(\[applicationId,\s*changedAt\]\)/);
    assert.match(history, /@@map\("application_status_history"\)/);

    const draft = extractModelBlock(schema, 'ApplicationDraft');
    assert.match(draft, /\bjobId\s+String\s+@map\("job_id"\)\s+@db\.Uuid/);
    assert.match(draft, /\bseekerId\s+String\s+@map\("seeker_id"\)\s+@db\.Uuid/);
    assert.match(draft, /\bcvId\s+String\s+@map\("cv_id"\)\s+@db\.Uuid/);
    assert.match(draft, /\bcontent\s+Json\s+@db\.JsonB/);
    assert.match(draft, /\bdiff\s+Json\s+@db\.JsonB/);
    assert.match(draft, /\bstatus\s+DraftStatus\s+@default\(pending_review\)/);
    assert.match(draft, /\bapprovedAt\s+DateTime\?\s+@map\("approved_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(draft, /@@index\(\[seekerId,\s*jobId\]\)/);
    assert.match(draft, /@@map\("application_drafts"\)/);

    assert.match(schema, /enum ApplicationStatus \{\s*submitted\s+screening\s+interview\s+accepted\s+rejected\s*\}/);
    assert.match(schema, /enum DraftStatus \{\s*pending_review\s+approved\s+discarded\s*\}/);
  });

  it('migrasi init memuat tabel, unique (job_id, seeker_id), JSONB draft, dan indeks lamaran', () => {
    const sql = readFileSync(initMigrationPath, 'utf8');
    assert.match(sql, /CREATE TABLE "applications"/);
    assert.match(sql, /CREATE TABLE "application_status_history"/);
    assert.match(sql, /CREATE TABLE "application_drafts"/);
    assert.match(sql, /"content" JSONB NOT NULL/);
    assert.match(sql, /"diff" JSONB NOT NULL/);
    assert.match(sql, /CREATE UNIQUE INDEX "applications_job_id_seeker_id_key" ON "applications"\("job_id", "seeker_id"\)/);
    assert.match(sql, /CREATE INDEX "applications_job_id_status_idx" ON "applications"\("job_id", "status"\)/);
    assert.match(sql, /CREATE INDEX "applications_seeker_id_idx" ON "applications"\("seeker_id"\)/);
    assert.match(sql, /CREATE INDEX "application_status_history_application_id_changed_at_idx"/);
    assert.match(sql, /CREATE INDEX "application_drafts_seeker_id_job_id_idx"/);
    assert.match(sql, /ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_fkey" FOREIGN KEY \("job_id"\) REFERENCES "jobs"\("id"\) ON DELETE RESTRICT/);
  });
});
