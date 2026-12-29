-- T-GJR-01: schema risk assessment & klarifikasi risiko (TRD-10 §3).
-- Tabel job_risk_assessments + enum RiskLevel sudah dibuat pada migrasi init
-- T-ARC-04. Migrasi ini menambahkan tabel risk_clarifications (FR-GJR-05) dan
-- memverifikasi tabel/indeks/constraint assessment secara idempoten.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'RiskLevel') THEN
    CREATE TYPE "RiskLevel" AS ENUM ('low', 'medium', 'high', 'insufficient_data');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "job_risk_assessments" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "risk_score" DECIMAL(5,2),
    "risk_level" "RiskLevel" NOT NULL,
    "signals" JSONB NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_risk_assessments_pkey" PRIMARY KEY ("id")
);

-- Riwayat penilaian per waktu (TRD-10 §3): API mengambil assessment terbaru
-- per lowongan, antrean admin memfilter berdasarkan risk_level.
CREATE INDEX IF NOT EXISTS "job_risk_assessments_job_id_computed_at_idx"
    ON "job_risk_assessments"("job_id", "computed_at" DESC);
CREATE INDEX IF NOT EXISTS "job_risk_assessments_risk_level_idx"
    ON "job_risk_assessments"("risk_level");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_risk_assessments_risk_score_check') THEN
    ALTER TABLE "job_risk_assessments"
      ADD CONSTRAINT "job_risk_assessments_risk_score_check"
      CHECK ("risk_score" IS NULL OR ("risk_score" >= 0 AND "risk_score" <= 100));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_risk_assessments_job_id_fkey') THEN
    ALTER TABLE "job_risk_assessments"
      ADD CONSTRAINT "job_risk_assessments_job_id_fkey"
      FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "risk_clarifications" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_clarifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "risk_clarifications_job_id_created_at_idx"
    ON "risk_clarifications"("job_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "risk_clarifications_company_id_created_at_idx"
    ON "risk_clarifications"("company_id", "created_at" DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'risk_clarifications_job_id_fkey') THEN
    ALTER TABLE "risk_clarifications"
      ADD CONSTRAINT "risk_clarifications_job_id_fkey"
      FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'risk_clarifications_company_id_fkey') THEN
    ALTER TABLE "risk_clarifications"
      ADD CONSTRAINT "risk_clarifications_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
