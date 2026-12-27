-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- Ekstensi pgvector (dibutuhkan kolom embedding di cvs & jobs)
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('seeker', 'employer', 'admin');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('pending', 'verified', 'rejected');

-- CreateEnum
CREATE TYPE "CvSource" AS ENUM ('upload', 'builder');

-- CreateEnum
CREATE TYPE "ParseStatus" AS ENUM ('pending', 'processing', 'success', 'failed');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('draft', 'open', 'closed');

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('full_time', 'part_time', 'contract', 'internship', 'freelance');

-- CreateEnum
CREATE TYPE "Degree" AS ENUM ('sma_smk', 'd3', 'd4', 's1', 's2', 's3');

-- CreateEnum
CREATE TYPE "CriterionType" AS ENUM ('skill', 'experience', 'technical', 'education', 'certification', 'special');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('submitted', 'screening', 'interview', 'accepted', 'rejected');

-- CreateEnum
CREATE TYPE "MandatoryStatus" AS ENUM ('all_met', 'not_met', 'unknown');

-- CreateEnum
CREATE TYPE "RiskLevel" AS ENUM ('low', 'medium', 'high', 'insufficient_data');

-- CreateEnum
CREATE TYPE "ClaimType" AS ENUM ('skill', 'experience', 'education', 'certification');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('VERIFIED_CREDENTIAL', 'PROOF_LINK', 'UNVERIFIED_CLAIM');

-- CreateEnum
CREATE TYPE "EvidenceStatus" AS ENUM ('draft', 'sent', 'responded', 'declined', 'expired');

-- CreateEnum
CREATE TYPE "DraftStatus" AS ENUM ('pending_review', 'approved', 'discarded');

-- CreateEnum
CREATE TYPE "AgentRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'STOPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentRiskClass" AS ENUM ('read', 'draft', 'sensitive');

-- CreateEnum
CREATE TYPE "AgentActionState" AS ENUM ('PROPOSED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('in_app', 'email');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('pending', 'sent', 'failed');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL,
    "consent_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seeker_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "full_name" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(50),
    "location" VARCHAR(255),
    "preferred_job_type" "JobType",
    "expected_salary" INTEGER,
    "headline" TEXT,
    "is_searchable" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "seeker_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "industry" VARCHAR(255),
    "location" VARCHAR(255),
    "description" TEXT,
    "verification_status" "VerificationStatus" NOT NULL DEFAULT 'pending',

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "educations" (
    "id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "institution" VARCHAR(255) NOT NULL,
    "degree" "Degree" NOT NULL,
    "major" VARCHAR(255),
    "start_date" DATE,
    "end_date" DATE,

    CONSTRAINT "educations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "experiences" (
    "id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "company_name" VARCHAR(255) NOT NULL,
    "position" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE,

    CONSTRAINT "experiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certifications" (
    "id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "issuer" VARCHAR(255),
    "issued_date" DATE,
    "expiry_date" DATE,

    CONSTRAINT "certifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "category" VARCHAR(255),

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seeker_skills" (
    "seeker_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "level" SMALLINT,
    "years" DECIMAL(4,1),

    CONSTRAINT "seeker_skills_pkey" PRIMARY KEY ("seeker_id","skill_id")
);

-- CreateTable
CREATE TABLE "cvs" (
    "id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "source" "CvSource" NOT NULL,
    "file_url" TEXT,
    "parsed_data" JSONB,
    "parse_status" "ParseStatus" NOT NULL DEFAULT 'pending',
    "embedding" vector(1536),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "cvs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cv_claims" (
    "id" UUID NOT NULL,
    "cv_id" UUID NOT NULL,
    "claim_type" "ClaimType" NOT NULL,
    "claim_text" TEXT NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'UNVERIFIED_CLAIM',
    "proof_url" TEXT,
    "verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cv_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_requests" (
    "id" UUID NOT NULL,
    "claim_id" UUID NOT NULL,
    "reference_name" VARCHAR(255) NOT NULL,
    "reference_email" VARCHAR(320) NOT NULL,
    "message" TEXT,
    "status" "EvidenceStatus" NOT NULL DEFAULT 'draft',
    "token_hash" VARCHAR(255),
    "expires_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "responded_at" TIMESTAMPTZ(6),
    "response" JSONB,

    CONSTRAINT "evidence_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "responsibilities" TEXT,
    "qualifications" TEXT,
    "location" VARCHAR(255),
    "is_remote" BOOLEAN NOT NULL DEFAULT false,
    "job_type" "JobType" NOT NULL,
    "salary_min" INTEGER,
    "salary_max" INTEGER,
    "status" "JobStatus" NOT NULL DEFAULT 'draft',
    "embedding" vector(1536),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_skills" (
    "job_id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "min_level" SMALLINT,

    CONSTRAINT "job_skills_pkey" PRIMARY KEY ("job_id","skill_id")
);

-- CreateTable
CREATE TABLE "job_criteria" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "type" "CriterionType" NOT NULL,
    "description" TEXT NOT NULL,
    "weight" DECIMAL(5,2) NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "job_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "cv_id" UUID NOT NULL,
    "cover_letter" TEXT,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'submitted',
    "applied_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_status_history" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "status" "ApplicationStatus" NOT NULL,
    "changed_by" UUID,
    "note" TEXT,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_drafts" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "cv_id" UUID NOT NULL,
    "content" JSONB NOT NULL,
    "diff" JSONB NOT NULL,
    "status" "DraftStatus" NOT NULL DEFAULT 'pending_review',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approved_at" TIMESTAMPTZ(6),

    CONSTRAINT "application_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_results" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "seeker_id" UUID NOT NULL,
    "total_score" DECIMAL(5,2) NOT NULL,
    "summary" TEXT,
    "missing_info" JSONB,
    "coverage" DECIMAL(5,2) NOT NULL,
    "mandatory_status" "MandatoryStatus" NOT NULL,
    "model_version" VARCHAR(255) NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_criterion_scores" (
    "id" UUID NOT NULL,
    "match_result_id" UUID NOT NULL,
    "criterion_id" UUID NOT NULL,
    "score" DECIMAL(5,2),
    "reason" TEXT NOT NULL,
    "evidence" TEXT,

    CONSTRAINT "match_criterion_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_risk_assessments" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "risk_score" DECIMAL(5,2),
    "risk_level" "RiskLevel" NOT NULL,
    "signals" JSONB NOT NULL,
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_risk_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "action" VARCHAR(100) NOT NULL,
    "entity" VARCHAR(100) NOT NULL,
    "entity_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_runs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" VARCHAR(255) NOT NULL,
    "status" "AgentRunStatus" NOT NULL DEFAULT 'RUNNING',
    "model_version" VARCHAR(255) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_actions" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "tool_name" VARCHAR(255) NOT NULL,
    "risk_class" "AgentRiskClass" NOT NULL,
    "arguments" JSONB NOT NULL,
    "state" "AgentActionState" NOT NULL DEFAULT 'PROPOSED',
    "result" JSONB,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_actions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "status" "NotificationStatus" NOT NULL DEFAULT 'pending',
    "read_at" TIMESTAMPTZ(6),
    "sent_at" TIMESTAMPTZ(6),
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "seeker_profiles_user_id_key" ON "seeker_profiles"("user_id");

-- CreateIndex
CREATE INDEX "seeker_profiles_is_searchable_idx" ON "seeker_profiles"("is_searchable");

-- CreateIndex
CREATE UNIQUE INDEX "companies_owner_user_id_key" ON "companies"("owner_user_id");

-- CreateIndex
CREATE INDEX "educations_seeker_id_idx" ON "educations"("seeker_id");

-- CreateIndex
CREATE INDEX "experiences_seeker_id_idx" ON "experiences"("seeker_id");

-- CreateIndex
CREATE INDEX "certifications_seeker_id_idx" ON "certifications"("seeker_id");

-- CreateIndex
CREATE UNIQUE INDEX "skills_name_key" ON "skills"("name");

-- CreateIndex
CREATE INDEX "seeker_skills_skill_id_idx" ON "seeker_skills"("skill_id");

-- CreateIndex
CREATE INDEX "cvs_seeker_id_idx" ON "cvs"("seeker_id");

-- CreateIndex
CREATE INDEX "cv_claims_cv_id_idx" ON "cv_claims"("cv_id");

-- CreateIndex
CREATE INDEX "evidence_requests_claim_id_idx" ON "evidence_requests"("claim_id");

-- CreateIndex
CREATE INDEX "evidence_requests_token_hash_idx" ON "evidence_requests"("token_hash");

-- CreateIndex
CREATE INDEX "jobs_status_company_id_idx" ON "jobs"("status", "company_id");

-- CreateIndex
CREATE INDEX "jobs_company_id_idx" ON "jobs"("company_id");

-- CreateIndex
CREATE INDEX "job_skills_skill_id_idx" ON "job_skills"("skill_id");

-- CreateIndex
CREATE INDEX "job_criteria_job_id_idx" ON "job_criteria"("job_id");

-- CreateIndex
CREATE INDEX "applications_job_id_status_idx" ON "applications"("job_id", "status");

-- CreateIndex
CREATE INDEX "applications_seeker_id_idx" ON "applications"("seeker_id");

-- CreateIndex
CREATE INDEX "applications_cv_id_idx" ON "applications"("cv_id");

-- CreateIndex
CREATE UNIQUE INDEX "applications_job_id_seeker_id_key" ON "applications"("job_id", "seeker_id");

-- CreateIndex
CREATE INDEX "application_status_history_application_id_changed_at_idx" ON "application_status_history"("application_id", "changed_at");

-- CreateIndex
CREATE INDEX "application_status_history_changed_by_idx" ON "application_status_history"("changed_by");

-- CreateIndex
CREATE INDEX "application_drafts_seeker_id_job_id_idx" ON "application_drafts"("seeker_id", "job_id");

-- CreateIndex
CREATE INDEX "application_drafts_job_id_idx" ON "application_drafts"("job_id");

-- CreateIndex
CREATE INDEX "application_drafts_cv_id_idx" ON "application_drafts"("cv_id");

-- CreateIndex
CREATE INDEX "match_results_job_id_total_score_idx" ON "match_results"("job_id", "total_score" DESC);

-- CreateIndex
CREATE INDEX "match_results_seeker_id_idx" ON "match_results"("seeker_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_results_job_id_seeker_id_key" ON "match_results"("job_id", "seeker_id");

-- CreateIndex
CREATE INDEX "match_criterion_scores_criterion_id_idx" ON "match_criterion_scores"("criterion_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_criterion_scores_match_result_id_criterion_id_key" ON "match_criterion_scores"("match_result_id", "criterion_id");

-- CreateIndex
CREATE INDEX "job_risk_assessments_job_id_computed_at_idx" ON "job_risk_assessments"("job_id", "computed_at" DESC);

-- CreateIndex
CREATE INDEX "job_risk_assessments_risk_level_idx" ON "job_risk_assessments"("risk_level");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_idx" ON "audit_logs"("user_id");

-- CreateIndex
CREATE INDEX "agent_runs_user_id_idx" ON "agent_runs"("user_id");

-- CreateIndex
CREATE INDEX "agent_actions_run_id_idx" ON "agent_actions"("run_id");

-- CreateIndex
CREATE INDEX "agent_actions_state_expires_at_idx" ON "agent_actions"("state", "expires_at");

-- CreateIndex
CREATE INDEX "agent_actions_decided_by_idx" ON "agent_actions"("decided_by");

-- CreateIndex
CREATE INDEX "notifications_user_id_channel_created_at_idx" ON "notifications"("user_id", "channel", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_status_idx" ON "notifications"("status");

-- AddForeignKey
ALTER TABLE "seeker_profiles" ADD CONSTRAINT "seeker_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "companies" ADD CONSTRAINT "companies_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "educations" ADD CONSTRAINT "educations_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "experiences" ADD CONSTRAINT "experiences_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certifications" ADD CONSTRAINT "certifications_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seeker_skills" ADD CONSTRAINT "seeker_skills_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seeker_skills" ADD CONSTRAINT "seeker_skills_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cvs" ADD CONSTRAINT "cvs_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cv_claims" ADD CONSTRAINT "cv_claims_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "cvs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_requests" ADD CONSTRAINT "evidence_requests_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "cv_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_skills" ADD CONSTRAINT "job_skills_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_skills" ADD CONSTRAINT "job_skills_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_criteria" ADD CONSTRAINT "job_criteria_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "cvs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_status_history" ADD CONSTRAINT "application_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_drafts" ADD CONSTRAINT "application_drafts_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_drafts" ADD CONSTRAINT "application_drafts_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_drafts" ADD CONSTRAINT "application_drafts_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "cvs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_results" ADD CONSTRAINT "match_results_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_results" ADD CONSTRAINT "match_results_seeker_id_fkey" FOREIGN KEY ("seeker_id") REFERENCES "seeker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_criterion_scores" ADD CONSTRAINT "match_criterion_scores_match_result_id_fkey" FOREIGN KEY ("match_result_id") REFERENCES "match_results"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_criterion_scores" ADD CONSTRAINT "match_criterion_scores_criterion_id_fkey" FOREIGN KEY ("criterion_id") REFERENCES "job_criteria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_risk_assessments" ADD CONSTRAINT "job_risk_assessments_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_actions" ADD CONSTRAINT "agent_actions_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "agent_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_actions" ADD CONSTRAINT "agent_actions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Manual SQL (TRD-00 §6 & SRS §5.5): CHECK constraints, indeks HNSW pgvector
-- ---------------------------------------------------------------------------

-- Batasan nilai (CHECK)
ALTER TABLE "job_criteria"
  ADD CONSTRAINT "job_criteria_weight_check" CHECK ("weight" >= 0 AND "weight" <= 100);

ALTER TABLE "match_criterion_scores"
  ADD CONSTRAINT "match_criterion_scores_score_check" CHECK ("score" IS NULL OR ("score" >= 0 AND "score" <= 100));

ALTER TABLE "match_results"
  ADD CONSTRAINT "match_results_total_score_check" CHECK ("total_score" >= 0 AND "total_score" <= 100);

ALTER TABLE "match_results"
  ADD CONSTRAINT "match_results_coverage_check" CHECK ("coverage" >= 0 AND "coverage" <= 100);

ALTER TABLE "seeker_skills"
  ADD CONSTRAINT "seeker_skills_level_check" CHECK ("level" IS NULL OR ("level" >= 1 AND "level" <= 5));

ALTER TABLE "job_skills"
  ADD CONSTRAINT "job_skills_min_level_check" CHECK ("min_level" IS NULL OR ("min_level" >= 1 AND "min_level" <= 5));

ALTER TABLE "jobs"
  ADD CONSTRAINT "jobs_salary_range_check" CHECK ("salary_min" IS NULL OR "salary_max" IS NULL OR "salary_min" <= "salary_max");

ALTER TABLE "job_risk_assessments"
  ADD CONSTRAINT "job_risk_assessments_risk_score_check" CHECK ("risk_score" IS NULL OR ("risk_score" >= 0 AND "risk_score" <= 100));

-- Indeks vektor HNSW (FR-MAT-05, NFR-SKL-03)
CREATE INDEX "idx_cvs_embedding" ON "cvs" USING hnsw ("embedding" vector_cosine_ops);
CREATE INDEX "idx_jobs_embedding" ON "jobs" USING hnsw ("embedding" vector_cosine_ops);
