import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

function errorMessage(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

function assertAppendOnlyError(error: unknown, context: string): void {
  const message = errorMessage(error);
  assert.ok(
    message.includes('audit_logs is append-only'),
    `${context}: error tidak menyebut audit_logs is append-only: ${message}`,
  );
}

describe('T-ANA-01 integrasi audit_logs PostgreSQL (append-only)', { skip }, () => {
  it('UPDATE/DELETE/TRUNCATE ditolak DB, metadata & indeks tersedia, anonimisasi user_id diizinkan', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const email = `audit.schema.${suffix}@example.com`;
    const emailOther = `audit.other.${suffix}@example.com`;
    const testAction = `test.audit_append_only.${suffix}`;

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date | null }>>`
        SELECT migration_name, finished_at
        FROM "_prisma_migrations"
        WHERE migration_name = '20261228135500_audit_logs_append_only'
      `;
      assert.equal(applied.length, 1);
      assert.notEqual(applied[0]?.finished_at, null);

      const columns = await prisma.$queryRaw<
        Array<{ column_name: string; is_nullable: string; data_type: string }>
      >`
        SELECT column_name, is_nullable, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'audit_logs'
        ORDER BY ordinal_position
      `;
      const columnMap = new Map(columns.map((column) => [column.column_name, column]));
      assert.deepEqual([...columnMap.keys()], [
        'id',
        'user_id',
        'action',
        'entity',
        'entity_id',
        'created_at',
        'metadata',
      ]);
      assert.equal(columnMap.get('metadata')?.is_nullable, 'YES');
      assert.equal(columnMap.get('metadata')?.data_type, 'jsonb');

      const indexes = await prisma.$queryRaw<Array<{ indexname: string }>>`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'audit_logs'
        ORDER BY indexname
      `;
      const indexNames = indexes.map((row) => row.indexname);
      for (const expected of [
        'audit_logs_entity_entity_id_idx',
        'audit_logs_created_at_idx',
        'audit_logs_user_id_idx',
        'audit_logs_pkey',
      ]) {
        assert.ok(indexNames.includes(expected), `indeks ${expected} tidak ditemukan`);
      }

      const triggers = await prisma.$queryRaw<Array<{ tgname: string }>>`
        SELECT t.tgname
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_proc p ON p.oid = t.tgfoid
        WHERE n.nspname = 'public'
          AND c.relname = 'audit_logs'
          AND p.proname = 'prevent_audit_mutation'
          AND NOT t.tgisinternal
        ORDER BY t.tgname
      `;
      assert.deepEqual(
        triggers.map((row) => row.tgname),
        ['trg_audit_append_only', 'trg_audit_append_only_truncate'],
      );

      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: '$argon2id$dummy-hash',
          role: 'seeker',
          consentAt: new Date(),
        },
      });
      const otherUser = await prisma.user.create({
        data: {
          email: emailOther,
          passwordHash: '$argon2id$dummy-hash',
          role: 'employer',
          consentAt: new Date(),
        },
      });

      const log = await prisma.auditLog.create({
        data: {
          userId: user.id,
          action: testAction,
          entity: 'users',
          entityId: user.id,
          metadata: { status_from: 'pending', status_to: 'verified', safe: true },
        },
      });
      assert.equal(log.userId, user.id);
      assert.deepEqual(log.metadata, {
        status_from: 'pending',
        status_to: 'verified',
        safe: true,
      });

      // metadata boleh kosong (nullable).
      const logNoMetadata = await prisma.auditLog.create({
        data: {
          action: testAction,
          entity: 'system',
        },
      });
      assert.equal(logNoMetadata.userId, null);
      assert.equal(logNoMetadata.metadata, null);

      await assert.rejects(
        () =>
          prisma.auditLog.update({
            where: { id: log.id },
            data: { action: `${testAction}.tampered` },
          }),
        (error: unknown) => {
          assertAppendOnlyError(error, 'update action');
          return true;
        },
      );

      await assert.rejects(
        () =>
          prisma.auditLog.update({
            where: { id: log.id },
            data: { metadata: { status_to: 'tampered' } },
          }),
        (error: unknown) => {
          assertAppendOnlyError(error, 'update metadata');
          return true;
        },
      );

      await assert.rejects(
        () =>
          prisma.auditLog.update({
            where: { id: log.id },
            data: { userId: otherUser.id },
          }),
        (error: unknown) => {
          assertAppendOnlyError(error, 'update user_id ke pengguna lain');
          return true;
        },
      );

      await assert.rejects(
        () => prisma.auditLog.delete({ where: { id: log.id } }),
        (error: unknown) => {
          assertAppendOnlyError(error, 'delete');
          return true;
        },
      );

      await assert.rejects(
        () => prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_logs"'),
        (error: unknown) => {
          assertAppendOnlyError(error, 'truncate');
          return true;
        },
      );

      // Record tetap utuh setelah semua penolakan.
      const intact = await prisma.auditLog.findUnique({ where: { id: log.id } });
      assert.ok(intact);
      assert.equal(intact.action, testAction);
      assert.equal(intact.userId, user.id);
      assert.deepEqual(intact.metadata, {
        status_from: 'pending',
        status_to: 'verified',
        safe: true,
      });

      // Anonimisasi user_id -> NULL (mis. ON DELETE SET NULL / NFR-PRV-04) diizinkan.
      await prisma.$executeRawUnsafe(
        'UPDATE "audit_logs" SET "user_id" = NULL WHERE "id" = $1::uuid',
        log.id,
      );
      const anonymized = await prisma.auditLog.findUnique({ where: { id: log.id } });
      assert.ok(anonymized);
      assert.equal(anonymized.userId, null);
      assert.equal(anonymized.action, testAction);
      assert.equal(anonymized.entityId, user.id);

      // FK ON DELETE SET NULL tetap berjalan melewati trigger (hanya user_id yang berubah).
      const cascadeLog = await prisma.auditLog.create({
        data: {
          userId: otherUser.id,
          action: testAction,
          entity: 'users',
          entityId: otherUser.id,
        },
      });
      await prisma.user.delete({ where: { id: otherUser.id } });
      const afterDeleteUser = await prisma.auditLog.findUnique({ where: { id: cascadeLog.id } });
      assert.ok(afterDeleteUser);
      assert.equal(afterDeleteUser.userId, null);
      await prisma.user.delete({ where: { id: user.id } }).catch(() => undefined);
    } finally {
      await prisma.user.deleteMany({ where: { email: { in: [email, emailOther] } } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });
});
