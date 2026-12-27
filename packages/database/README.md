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

# Typecheck & build
pnpm --filter @bridge/database typecheck
pnpm --filter @bridge/database build
```

## Catatan penting

- Migrasi awal (`prisma/migrations/*_init/migration.sql`) membuat 24 tabel (23 tabel SRS + `notifications`) beserta enum, FK, indeks, `CHECK` constraint, dan indeks HNSW pgvector (`idx_cvs_embedding`, `idx_jobs_embedding`).
- `CREATE EXTENSION IF NOT EXISTS vector;` ditulis manual di migrasi karena Prisma tidak menghasilkan ekstensi otomatis.
- Kolom `cvs.embedding` dan `jobs.embedding` bertipe `Unsupported("vector(1536)")?` di Prisma; akses vektor dilakukan lewat query SQL mentah (`$queryRaw`).
- `seed:admin` membuat akun admin lewat Prisma (bukan registrasi publik, FR-AUT-12) dan menyimpan hash `argon2id` (FR-AUT-05). Bila email sudah ada dengan peran `admin`, hash diperbarui; bila email terdaftar sebagai peran lain, seed ditolak.
- Untuk operasi database, gunakan `createDatabaseClient()` / `getDatabaseClient()` / `disconnectDatabase()` dari `@bridge/database`.
