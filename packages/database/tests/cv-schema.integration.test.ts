import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { createDatabaseClient, type DatabaseClient } from '../src/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-CV-01 integrasi skema CV PostgreSQL', { skip }, () => {
  it('kolom embedding_model_version/deleted_at/embedding, index HNSW, dan index komposit bekerja', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const email = `cv.schema.${suffix}@example.com`;
    const userId = randomUUID();
    const seekerProfileId = randomUUID();
    let cvId: string | undefined;

    try {
      const applied = await prisma.$queryRaw<Array<{ migration_name: string }>>`
        SELECT migration_name
        FROM "_prisma_migrations"
        WHERE migration_name = '20261229200000_cv_schema'
      `;
      assert.equal(applied.length, 1);

      const columns = await prisma.$queryRaw<
        Array<{
          column_name: string;
          data_type: string;
          udt_name: string;
          character_maximum_length: number | null;
          is_nullable: string;
        }>
      >`
        SELECT column_name, data_type, udt_name, character_maximum_length, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cvs'
          AND column_name IN (
            'embedding',
            'embedding_model_version',
            'deleted_at',
            'parse_status',
            'source',
            'file_url'
          )
        ORDER BY column_name
      `;
      assert.deepEqual(
        columns.map((column) => column.column_name),
        ['deleted_at', 'embedding', 'embedding_model_version', 'file_url', 'parse_status', 'source'],
      );
      const modelVersion = columns.find((column) => column.column_name === 'embedding_model_version');
      assert.equal(modelVersion?.data_type, 'character varying');
      assert.equal(modelVersion?.character_maximum_length, 255);
      assert.equal(modelVersion?.is_nullable, 'YES');
      const embedding = columns.find((column) => column.column_name === 'embedding');
      assert.equal(embedding?.udt_name, 'vector');
      const deletedAt = columns.find((column) => column.column_name === 'deleted_at');
      assert.match(deletedAt?.data_type ?? '', /timestamp with time zone/);

      const indexes = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'cvs'
          AND indexname IN (
            'idx_cvs_embedding',
            'cvs_seeker_id_deleted_at_idx',
            'cvs_seeker_id_idx'
          )
      `;
      const indexMap = new Map(indexes.map((row) => [row.indexname, row.indexdef]));
      assert.match(indexMap.get('idx_cvs_embedding') ?? '', /USING hnsw/i);
      assert.match(indexMap.get('idx_cvs_embedding') ?? '', /vector_cosine_ops/i);
      assert.match(indexMap.get('cvs_seeker_id_deleted_at_idx') ?? '', /seeker_id.*deleted_at/i);
      assert.equal(indexMap.has('cvs_seeker_id_idx'), false);

      await prisma.user.create({
        data: {
          id: userId,
          email,
          passwordHash: '$argon2id$dummy-hash',
          role: 'seeker',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });
      await prisma.seekerProfile.create({
        data: {
          id: seekerProfileId,
          userId,
          fullName: 'Kandidat CV Uji',
        },
      });

      const cv = await prisma.cv.create({
        data: {
          seekerId: seekerProfileId,
          source: 'upload',
          parseStatus: 'pending',
          embeddingModelVersion: 'embedding-test-v1',
        },
      });
      cvId = cv.id;
      assert.equal(cv.deletedAt, null);
      assert.equal(cv.embeddingModelVersion, 'embedding-test-v1');

      const rawRows = await prisma.$queryRaw<Array<{ embedding_is_null: boolean }>>`
        SELECT ("embedding" IS NULL) AS embedding_is_null
        FROM "cvs"
        WHERE "id" = ${cv.id}::uuid
      `;
      assert.equal(rawRows[0]?.embedding_is_null, true);

      await prisma.cv.update({
        where: { id: cv.id },
        data: { deletedAt: new Date('2026-12-29T12:00:00.000Z') },
      });
      const activeCvs = await prisma.cv.findMany({
        where: { seekerId: seekerProfileId, deletedAt: null },
      });
      assert.equal(activeCvs.length, 0);
      const softDeleted = await prisma.cv.findUniqueOrThrow({ where: { id: cv.id } });
      assert.ok(softDeleted.deletedAt instanceof Date);
    } finally {
      if (cvId) {
        await prisma.cv.deleteMany({ where: { id: cvId } }).catch(() => undefined);
      }
      await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
      await prisma.$disconnect();
    }
  });
});
