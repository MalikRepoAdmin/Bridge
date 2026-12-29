-- T-CV-01: melengkapi skema CV (TRD-03 §3).
-- Tabel cvs, kolom deleted_at, embedding vector(1536), dan index HNSW
-- idx_cvs_embedding sudah dibuat pada migrasi init T-ARC-04.
-- Kolom embedding_model_version belum ada pada model awal.

ALTER TABLE "cvs" ADD COLUMN IF NOT EXISTS "embedding_model_version" VARCHAR(255);

-- Index komposit untuk daftar CV aktif milik seeker (exclude soft-deleted, O-18).
-- Index lama seeker_id saja redundan karena sudah tercakup sebagai prefix komposit.
DROP INDEX IF EXISTS "cvs_seeker_id_idx";
CREATE INDEX IF NOT EXISTS "cvs_seeker_id_deleted_at_idx" ON "cvs"("seeker_id", "deleted_at");

-- Verifikasi defensif: kolom deleted_at (O-18) dan index pgvector HNSW (NFR-SKL-03).
ALTER TABLE "cvs" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ(6);
CREATE INDEX IF NOT EXISTS "idx_cvs_embedding" ON "cvs" USING hnsw ("embedding" vector_cosine_ops);
