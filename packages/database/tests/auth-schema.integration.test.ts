import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-AUT-01 integrasi skema auth PostgreSQL', { skip }, () => {
  it('migrasi berjalan, email unik, consent_at wajib, dan token reset sekali pakai tersimpan', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const email = `auth.schema.${suffix}@example.com`;
    const tokenHashOne = randomUUID().replace(/-/g, '').padEnd(64, 'a').slice(0, 64);
    const tokenHashTwo = randomUUID().replace(/-/g, '').padEnd(64, 'b').slice(0, 64);

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date | null }>>`
        SELECT migration_name, finished_at
        FROM "_prisma_migrations"
        WHERE migration_name IN (
          '20261227153000_init',
          '20261227154500_add_refresh_tokens',
          '20261228134500_add_password_reset_tokens'
        )
        ORDER BY migration_name
      `;
      assert.deepEqual(
        applied.map((row) => row.migration_name),
        [
          '20261227153000_init',
          '20261227154500_add_refresh_tokens',
          '20261228134500_add_password_reset_tokens',
        ],
      );
      assert.equal(
        applied.every((row) => row.finished_at !== null),
        true,
      );

      const columns = await prisma.$queryRaw<
        Array<{ column_name: string; is_nullable: string; data_type: string; character_maximum_length: number | null }>
      >`
        SELECT column_name, is_nullable, data_type, character_maximum_length
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'password_reset_tokens'
        ORDER BY ordinal_position
      `;
      assert.deepEqual(
        columns.map((column) => [column.column_name, column.is_nullable]),
        [
          ['id', 'NO'],
          ['user_id', 'NO'],
          ['token_hash', 'NO'],
          ['expires_at', 'NO'],
          ['used_at', 'YES'],
          ['created_at', 'NO'],
        ],
      );
      assert.equal(
        columns.find((column) => column.column_name === 'token_hash')?.character_maximum_length,
        64,
      );

      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: '$argon2id$dummy-hash',
          role: 'seeker',
          consentAt: new Date('2026-12-28T00:00:00.000Z'),
        },
      });

      await assert.rejects(
        () =>
          prisma.user.create({
            data: {
              email,
              passwordHash: '$argon2id$dummy-hash',
              role: 'seeker',
              consentAt: new Date(),
            },
          }),
        (error: unknown) => {
          assert.equal((error as { code?: string }).code, 'P2002');
          return true;
        },
      );

      // consent_at wajib di level database (NOT NULL).
      await assert.rejects(
        () =>
          prisma.$executeRawUnsafe(
            `INSERT INTO users (id, email, password_hash, role) VALUES ($1::uuid, $2, $3, 'seeker')`,
            randomUUID(),
            `auth.schema.no-consent.${suffix}@example.com`,
            '$argon2id$dummy-hash',
          ),
        (error: unknown) => {
          const code = (error as { code?: string }).code;
          const message = error instanceof Error ? error.message : String(error);
          assert.ok(
            code === '23502' || code === 'P2010' || message.includes('consent_at'),
            `error tidak menunjukkan pelanggaran NOT NULL: ${message}`,
          );
          return true;
        },
      );

      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
      const first = await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: tokenHashOne,
          expiresAt,
        },
      });
      assert.equal(first.userId, user.id);
      assert.equal(first.tokenHash, tokenHashOne);
      assert.equal(first.expiresAt.getTime(), expiresAt.getTime());
      assert.equal(first.usedAt, null);
      assert.ok(first.createdAt instanceof Date);

      // token_hash unik secara global.
      await assert.rejects(
        () =>
          prisma.passwordResetToken.create({
            data: {
              userId: user.id,
              tokenHash: tokenHashOne,
              expiresAt,
            },
          }),
        (error: unknown) => {
          assert.equal((error as { code?: string }).code, 'P2002');
          return true;
        },
      );

      // Satu pengguna boleh memiliki beberapa token reset (riwayat/rotasi).
      const second = await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: tokenHashTwo,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
      assert.notEqual(second.id, first.id);

      const usedAt = new Date();
      const used = await prisma.passwordResetToken.update({
        where: { id: first.id },
        data: { usedAt },
      });
      assert.equal(used.usedAt?.getTime(), usedAt.getTime());

      // FK ON DELETE CASCADE: menghapus user menghapus token reset-nya.
      await prisma.user.delete({ where: { id: user.id } });
      const remaining = await prisma.passwordResetToken.count({ where: { userId: user.id } });
      assert.equal(remaining, 0);
    } finally {
      await prisma.user.deleteMany({ where: { email: { contains: suffix } } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });
});
