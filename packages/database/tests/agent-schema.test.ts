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

describe('T-AGT-01 schema Prisma agent_runs & agent_actions', () => {
  it('model, enum state/risk_class, relasi, dan indeks sesuai TRD-12/SRS §6.4', () => {
    const schema = readFileSync(schemaPath, 'utf8');
    assert.match(
      schema,
      /enum AgentRunStatus \{\s*RUNNING\s+COMPLETED\s+STOPPED\s+FAILED\s*\}/,
    );
    assert.match(schema, /enum AgentRiskClass \{\s*read\s+draft\s+sensitive\s*\}/);
    assert.match(
      schema,
      /enum AgentActionState \{\s*PROPOSED\s+PENDING_APPROVAL\s+APPROVED\s+REJECTED\s+EXPIRED\s+EXECUTING\s+SUCCEEDED\s+FAILED\s*\}/,
    );

    const run = extractModelBlock(schema, 'AgentRun');
    assert.match(run, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(run, /\buserId\s+String\s+@map\("user_id"\)\s+@db\.Uuid/);
    assert.match(run, /\bpurpose\s+String\s+@db\.VarChar\(255\)/);
    assert.match(run, /\bstatus\s+AgentRunStatus\s+@default\(RUNNING\)/);
    assert.match(run, /\bmodelVersion\s+String\s+@map\("model_version"\)\s+@db\.VarChar\(255\)/);
    assert.match(
      run,
      /\bstartedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("started_at"\)\s+@db\.Timestamptz\(6\)/,
    );
    assert.match(run, /\bfinishedAt\s+DateTime\?\s+@map\("finished_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(run, /actions\s+AgentAction\[\]/);
    assert.match(run, /@@index\(\[userId\]\)/);
    assert.match(run, /@@map\("agent_runs"\)/);

    const action = extractModelBlock(schema, 'AgentAction');
    assert.match(action, /\bid\s+String\s+@id\s+@default\(uuid\(\)\)\s+@db\.Uuid/);
    assert.match(action, /\brunId\s+String\s+@map\("run_id"\)\s+@db\.Uuid/);
    assert.match(action, /\btoolName\s+String\s+@map\("tool_name"\)\s+@db\.VarChar\(255\)/);
    assert.match(action, /\briskClass\s+AgentRiskClass\s+@map\("risk_class"\)/);
    assert.match(action, /\barguments\s+Json\s+@db\.JsonB/);
    assert.match(action, /\bstate\s+AgentActionState\s+@default\(PROPOSED\)/);
    assert.match(action, /\bresult\s+Json\?\s+@db\.JsonB/);
    assert.match(action, /\bdecidedBy\s+String\?\s+@map\("decided_by"\)\s+@db\.Uuid/);
    assert.match(action, /\bdecidedAt\s+DateTime\?\s+@map\("decided_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(action, /\bexpiresAt\s+DateTime\?\s+@map\("expires_at"\)\s+@db\.Timestamptz\(6\)/);
    assert.match(action, /@@index\(\[runId\]\)/);
    assert.match(action, /@@index\(\[state,\s*expiresAt\]\)/);
    assert.match(action, /@@map\("agent_actions"\)/);
  });

  it('migrasi init memuat tabel, enum, indeks, dan FK agent', () => {
    const sql = readFileSync(initMigrationPath, 'utf8');
    assert.match(
      sql,
      /CREATE TYPE "AgentRunStatus" AS ENUM \('RUNNING', 'COMPLETED', 'STOPPED', 'FAILED'\)/,
    );
    assert.match(
      sql,
      /CREATE TYPE "AgentRiskClass" AS ENUM \('read', 'draft', 'sensitive'\)/,
    );
    assert.match(
      sql,
      /CREATE TYPE "AgentActionState" AS ENUM \('PROPOSED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'SUCCEEDED', 'FAILED'\)/,
    );
    assert.match(sql, /CREATE TABLE "agent_runs"/);
    assert.match(sql, /CREATE TABLE "agent_actions"/);
    assert.match(sql, /CREATE INDEX "agent_runs_user_id_idx" ON "agent_runs"\("user_id"\)/);
    assert.match(sql, /CREATE INDEX "agent_actions_run_id_idx" ON "agent_actions"\("run_id"\)/);
    assert.match(
      sql,
      /CREATE INDEX "agent_actions_state_expires_at_idx" ON "agent_actions"\("state", "expires_at"\)/,
    );
    assert.match(sql, /agent_runs_user_id_fkey/);
    assert.match(sql, /agent_actions_run_id_fkey/);
    assert.match(sql, /agent_actions_decided_by_fkey/);
  });
});
