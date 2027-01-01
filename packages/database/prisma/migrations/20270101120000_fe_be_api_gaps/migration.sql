-- Menutup selisih kontrak FE-BE API (FE-BE-API-GAPS):
-- 1. companies.logo_url & companies.updated_at (POST /company/logo)
-- 2. cvs.file_name (cv_file_name ringkasan GET /me/applications)
-- 3. applications.expected_salary (POST /jobs/{id}/applications & GET /me/applications)
-- 4. saved_jobs & dismissed_jobs (POST/DELETE /me/saved-jobs/{jobId}, /me/dismissed-jobs/{jobId})

ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "logo_url" TEXT;
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "cvs" ADD COLUMN IF NOT EXISTS "file_name" VARCHAR(255);

ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "expected_salary" INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'applications_expected_salary_check') THEN
    ALTER TABLE "applications"
      ADD CONSTRAINT "applications_expected_salary_check"
      CHECK ("expected_salary" IS NULL OR "expected_salary" >= 0);
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "saved_jobs" (
    "seeker_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_jobs_pkey" PRIMARY KEY ("seeker_id", "job_id")
);

CREATE INDEX IF NOT EXISTS "saved_jobs_seeker_id_created_at_idx"
    ON "saved_jobs"("seeker_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "saved_jobs_job_id_idx"
    ON "saved_jobs"("job_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saved_jobs_seeker_id_fkey') THEN
    ALTER TABLE "saved_jobs"
      ADD CONSTRAINT "saved_jobs_seeker_id_fkey"
      FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'saved_jobs_job_id_fkey') THEN
    ALTER TABLE "saved_jobs"
      ADD CONSTRAINT "saved_jobs_job_id_fkey"
      FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "dismissed_jobs" (
    "seeker_id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dismissed_jobs_pkey" PRIMARY KEY ("seeker_id", "job_id")
);

CREATE INDEX IF NOT EXISTS "dismissed_jobs_seeker_id_created_at_idx"
    ON "dismissed_jobs"("seeker_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "dismissed_jobs_job_id_idx"
    ON "dismissed_jobs"("job_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dismissed_jobs_seeker_id_fkey') THEN
    ALTER TABLE "dismissed_jobs"
      ADD CONSTRAINT "dismissed_jobs_seeker_id_fkey"
      FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dismissed_jobs_job_id_fkey') THEN
    ALTER TABLE "dismissed_jobs"
      ADD CONSTRAINT "dismissed_jobs_job_id_fkey"
      FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
