# @bridge/database

Paket database Bridge (PostgreSQL + ekstensi `pgvector`) berisi skema Prisma, migrasi SQL, dan seed admin awal.

## Prasyarat

- PostgreSQL dengan ekstensi **pgvector** tersedia (mis. image `pgvector/pgvector:pg16`).
- Salin `packages/database/.env.example` menjadi `packages/database/.env`, lalu sesuaikan `DATABASE_URL`, `ADMIN_EMAIL`, dan `ADMIN_PASSWORD`.

## Perintah

```bash
# Generate Prisma Client ke packages/database/generated/prisma (tidak di-commit)
pnpm --filter @bridge/database prisma:generate

# Validasi schema Prisma
pnpm --filter @bridge/database prisma:validate

# Terapkan migrasi (development / membuat migrasi baru)
pnpm --filter @bridge/database prisma:migrate

# Terapkan migrasi di environment (deploy / CI)
pnpm --filter @bridge/database prisma:deploy

# Seed akun admin awal (idempoten, memakai argon2id)
pnpm --filter @bridge/database seed:admin

# Uji seed admin (unit; tambahkan TEST_DATABASE_URL untuk uji integrasi PostgreSQL)
pnpm --filter @bridge/database test

# Typecheck & build
pnpm --filter @bridge/database typecheck
pnpm --filter @bridge/database build
```

## Backup, restore, dan seed admin (T-ARC-12)

- Prosedur backup harian (RPO 24 jam), restore (RTO 4 jam), enkripsi at-rest, dan
  uji restore berkala terdokumentasi di
  [`docs/operations/backup-restore.md`](../../docs/operations/backup-restore.md).
- Skrip ada di [`scripts/backend/`](../../scripts/backend/README.md):
  `backup-db.sh`, `restore-db.sh`, `verify-restore.sh`, `restore-drill.sh`.
- Dari root repo tersedia `pnpm run seed:admin`, `pnpm run db:backup`,
  `pnpm run db:restore`, `pnpm run db:verify-restore`, dan `pnpm run db:restore-drill`.

## Catatan penting

- Migrasi awal (`prisma/migrations/*_init/migration.sql`) membuat 24 tabel (23 tabel SRS + `notifications`) beserta enum, FK, indeks, `CHECK` constraint, dan indeks HNSW pgvector (`idx_cvs_embedding`, `idx_jobs_embedding`). Migrasi lanjutan menambahkan tabel pendukung `refresh_tokens` (T-ARC-05) dan `password_reset_tokens` (T-AUT-01, FR-AUT-14).
- Migrasi `audit_logs` (T-ANA-01, TRD-08 §3) menambahkan kolom `metadata` JSONB, memasang trigger append-only (`trg_audit_append_only` dan `trg_audit_append_only_truncate`) yang menolak `UPDATE`/`DELETE`/`TRUNCATE`, serta mencabut hak `UPDATE, DELETE` dari `PUBLIC`. Satu-satunya `UPDATE` yang diizinkan adalah anonimisasi `user_id` menjadi `NULL` (mis. `ON DELETE SET NULL` saat akun dihapus) tanpa mengubah kolom lain.
- `CREATE EXTENSION IF NOT EXISTS vector;` ditulis manual di migrasi karena Prisma tidak menghasilkan ekstensi otomatis.
- Kolom `cvs.embedding` dan `jobs.embedding` bertipe `Unsupported("vector(1536)")?` di Prisma; akses vektor dilakukan lewat query SQL mentah (`$queryRaw`).
- `seed:admin` membuat akun admin lewat perintah internal (bukan registrasi publik, FR-AUT-12) dengan hash `argon2id` (FR-AUT-05). Perintah ini idempoten: bila admin sudah ada dengan sandi cocok dan aktif tidak ada perubahan; bila sandi berbeda atau akun soft-deleted, hash/`deleted_at` diperbarui; bila email terdaftar sebagai peran non-admin, seed ditolak tanpa mengubah pengguna. Sandi tidak pernah dicetak ke log.
- Untuk operasi database, gunakan `createDatabaseClient()` / `getDatabaseClient()` / `disconnectDatabase()` dari `@bridge/database`.
