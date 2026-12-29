-- T-MAT-01: melengkapi skema matching & ranking (TRD-05 §3).
-- Tabel match_results, match_criterion_scores, enum MandatoryStatus, CHECK nilai,
-- dan indeks ranking lowongan sudah dibuat pada migrasi init T-ARC-04.
-- Yang belum ada: tabel match_failures (O-15/FR-MAT-07) dan indeks ranking
-- rekomendasi per seeker (FR-MAT-13).

CREATE TABLE IF NOT EXISTS "match_failures" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "error_code" VARCHAR(100) NOT NULL,
    "error_message" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "failed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_failures_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "match_failures_attempts_check" CHECK ("attempts" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "match_failures_job_id_seeker_id_key"
    ON "match_failures"("job_id", "seeker_id");
CREATE INDEX IF NOT EXISTS "match_failures_job_id_failed_at_idx"
    ON "match_failures"("job_id", "failed_at" DESC);
CREATE INDEX IF NOT EXISTS "match_failures_seeker_id_idx"
    ON "match_failures"("seeker_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'match_failures_job_id_fkey') THEN
    ALTER TABLE "match_failures" ADD CONSTRAINT "match_failures_job_id_fkey"
      FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'match_failures_seeker_id_fkey') THEN
    ALTER TABLE "match_failures" ADD CONSTRAINT "match_failures_seeker_id_fkey"
      FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

-- Indeks ranking rekomendasi lowongan seeker (total_score DESC per seeker).
CREATE INDEX IF NOT EXISTS "match_results_seeker_id_total_score_idx"
    ON "match_results"("seeker_id", "total_score" DESC);

-- Verifikasi defensif constraint unik & indeks ranking lowongan yang sudah ada di init.
CREATE UNIQUE INDEX IF NOT EXISTS "match_results_job_id_seeker_id_key"
    ON "match_results"("job_id", "seeker_id");
CREATE INDEX IF NOT EXISTS "match_results_job_id_total_score_idx"
    ON "match_results"("job_id", "total_score" DESC);
