-- T-PRF-01: melengkapi skema profil (TRD-02 §3, §5.1, §5.3, OpenAPI Company/Skill/SeekerProfile).
-- Tabel dasar 7 tabel profil sudah dibuat pada migrasi init T-ARC-04.

-- AlterTable: kolom kontrak API & verifikasi perusahaan
ALTER TABLE "seeker_profiles" ADD COLUMN "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "companies" ADD COLUMN "verification_reason" TEXT;
ALTER TABLE "companies" ADD COLUMN "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "skills" ADD COLUMN "learning_resources" JSONB;

-- CreateIndex: antrean verifikasi & pencarian kategori skill
CREATE INDEX "companies_verification_status_idx" ON "companies"("verification_status");
CREATE INDEX "skills_category_idx" ON "skills"("category");

-- Unique case-insensitive nama skill (TRD-02 §5.3, FR-PRF-14)
CREATE UNIQUE INDEX "skills_name_lower_key" ON "skills" (lower("name"));

-- CHECK batasan profil (TRD-02 §5.1).
-- Constraint level 1..5 (`seeker_skills_level_check`) sudah dibuat pada migrasi init.
ALTER TABLE "seeker_skills"
  ADD CONSTRAINT "seeker_skills_years_check" CHECK ("years" IS NULL OR "years" >= 0);

ALTER TABLE "seeker_profiles"
  ADD CONSTRAINT "seeker_profiles_expected_salary_check" CHECK ("expected_salary" IS NULL OR "expected_salary" >= 0);

ALTER TABLE "educations"
  ADD CONSTRAINT "educations_date_range_check"
  CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date");

ALTER TABLE "experiences"
  ADD CONSTRAINT "experiences_date_range_check"
  CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date");

ALTER TABLE "certifications"
  ADD CONSTRAINT "certifications_date_range_check"
  CHECK ("issued_date" IS NULL OR "expiry_date" IS NULL OR "issued_date" <= "expiry_date");
