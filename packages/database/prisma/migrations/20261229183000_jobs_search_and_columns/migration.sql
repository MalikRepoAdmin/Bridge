-- T-LOW-01: melengkapi skema lowongan (TRD-04 §3).
-- Tabel jobs, job_skills, job_criteria (termasuk is_remote, embedding pgvector,
-- dan CHECK gaji/level/bobot) sudah dibuat pada migrasi init T-ARC-04.

-- Kolom yang belum ada pada model awal (TRD-04 §3): model versi embedding & updated_at.
ALTER TABLE "jobs" ADD COLUMN "embedding_model_version" VARCHAR(255);
ALTER TABLE "jobs" ADD COLUMN "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Verifikasi defensif: is_remote wajib tersedia untuk FR-LOW-06 (O-17).
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "is_remote" BOOLEAN NOT NULL DEFAULT false;

-- FR-LOW-12: kolom generated full-text search judul + kualifikasi (TRD-04 §3 & §5.7).
ALTER TABLE "jobs" ADD COLUMN "search_vector" tsvector
  GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("qualifications", ''))
  ) STORED;

-- Indeks FTS (GIN) dan urutan katalog publik (status, created_at DESC).
CREATE INDEX "idx_jobs_search_vector" ON "jobs" USING gin ("search_vector");
CREATE INDEX "jobs_status_created_at_idx" ON "jobs"("status", "created_at" DESC);

-- Indeks vektor HNSW (NFR-SKL-03); idempoten karena sudah dibuat pada migrasi init.
CREATE INDEX IF NOT EXISTS "idx_jobs_embedding" ON "jobs" USING hnsw ("embedding" vector_cosine_ops);

-- Constraint gaji/level/bobot (FR-LOW-11, FR-LOW-13, FR-LOW-03):
-- sudah dibuat pada migrasi init; verifikasi & pastikan ada secara idempoten.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_salary_range_check') THEN
    ALTER TABLE "jobs" ADD CONSTRAINT "jobs_salary_range_check"
      CHECK ("salary_min" IS NULL OR "salary_max" IS NULL OR "salary_min" <= "salary_max");
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_skills_min_level_check') THEN
    ALTER TABLE "job_skills" ADD CONSTRAINT "job_skills_min_level_check"
      CHECK ("min_level" IS NULL OR ("min_level" >= 1 AND "min_level" <= 5));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_criteria_weight_check') THEN
    ALTER TABLE "job_criteria" ADD CONSTRAINT "job_criteria_weight_check"
      CHECK ("weight" >= 0 AND "weight" <= 100);
  END IF;
END
$$;
