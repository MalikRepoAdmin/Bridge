import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const schemaPath = `${packageRoot}/prisma/schema.prisma`;
const initMigrationPath = `${packageRoot}/prisma/migrations/20261227153000_init/migration.sql`;
const profilesMigrationPath = `${packageRoot}/prisma/migrations/20261229120000_profiles_constraints/migration.sql`;

function extractModelBlock(schema: string, modelName: string): string {
  const pattern = new RegExp(`model\\s+${modelName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = schema.match(pattern);
  assert.ok(match, `model ${modelName} tidak ditemukan di schema.prisma`);
  return match[1];
}

describe('T-PRF-01 schema Prisma profil dan verifikasi perusahaan', () => {
  it('7 model profil memuat relasi users, kolom kontrak API, dan enum yang sesuai SRS', () => {
    const schema = readFileSync(schemaPath, 'utf8');

    const seeker = extractModelBlock(schema, 'SeekerProfile');
    assert.match(seeker, /\buserId\s+String\s+@unique\s+@map\("user_id"\)\s+@db\.Uuid/);
    assert.match(seeker, /\bfullName\s+String\s+@map\("full_name"\)\s+@db\.VarChar\(255\)/);
    assert.match(seeker, /\bpreferredJobType\s+JobType\?\s+@map\("preferred_job_type"\)/);
    assert.match(seeker, /\bexpectedSalary\s+Int\?\s+@map\("expected_salary"\)/);
    assert.match(seeker, /\bisSearchable\s+Boolean\s+@default\(false\)\s+@map\("is_searchable"\)/);
    assert.match(seeker, /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)/);
    assert.match(seeker, /user\s+User\s+@relation\(fields:\s*\[userId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/);
    assert.match(seeker, /@@index\(\[isSearchable\]\)/);
    assert.match(seeker, /@@map\("seeker_profiles"\)/);

    const company = extractModelBlock(schema, 'Company');
    assert.match(company, /\bownerUserId\s+String\s+@unique\s+@map\("owner_user_id"\)\s+@db\.Uuid/);
    assert.match(company, /\bverificationStatus\s+VerificationStatus\s+@default\(pending\)/);
    assert.match(company, /\bverificationReason\s+String\?\s+@map\("verification_reason"\)/);
    assert.match(company, /\bcreatedAt\s+DateTime\s+@default\(now\(\)\)\s+@map\("created_at"\)/);
    assert.match(company, /owner\s+User\s+@relation\(fields:\s*\[ownerUserId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/);
    assert.match(company, /@@index\(\[verificationStatus\]\)/);
    assert.match(company, /@@map\("companies"\)/);

    const education = extractModelBlock(schema, 'Education');
    assert.match(education, /\bseekerId\s+String\s+@map\("seeker_id"\)\s+@db\.Uuid/);
    assert.match(education, /\bdegree\s+Degree/);
    assert.match(education, /\bstartDate\s+DateTime\?\s+@map\("start_date"\)\s+@db\.Date/);
    assert.match(education, /seeker\s+SeekerProfile\s+@relation\(fields:\s*\[seekerId\],\s*references:\s*\[id\],\s*onDelete:\s*Cascade\)/);
    assert.match(education, /@@map\("educations"\)/);

    const experience = extractModelBlock(schema, 'Experience');
    assert.match(experience, /\bcompanyName\s+String\s+@map\("company_name"\)/);
    assert.match(experience, /\bposition\s+String/);
    assert.match(experience, /\bstartDate\s+DateTime\s+@map\("start_date"\)\s+@db\.Date/);
    assert.match(experience, /\bendDate\s+DateTime\?\s+@map\("end_date"\)\s+@db\.Date/);
    assert.match(experience, /@@map\("experiences"\)/);

    const certification = extractModelBlock(schema, 'Certification');
    assert.match(certification, /\bissuedDate\s+DateTime\?\s+@map\("issued_date"\)\s+@db\.Date/);
    assert.match(certification, /\bexpiryDate\s+DateTime\?\s+@map\("expiry_date"\)\s+@db\.Date/);
    assert.match(certification, /@@map\("certifications"\)/);

    const skill = extractModelBlock(schema, 'Skill');
    assert.match(skill, /\bname\s+String\s+@unique\s+@db\.VarChar\(255\)/);
    assert.match(skill, /\bcategory\s+String\?\s+@db\.VarChar\(255\)/);
    assert.match(skill, /\blearningResources\s+Json\?\s+@map\("learning_resources"\)\s+@db\.JsonB/);
    assert.match(skill, /@@map\("skills"\)/);

    const seekerSkill = extractModelBlock(schema, 'SeekerSkill');
    assert.match(seekerSkill, /\blevel\s+Int\?\s+@db\.SmallInt/);
    assert.match(seekerSkill, /\byears\s+Decimal\?\s+@db\.Decimal\(4,\s*1\)/);
    assert.match(seekerSkill, /@@id\(\[seekerId,\s*skillId\]\)/);
    assert.match(seekerSkill, /@@map\("seeker_skills"\)/);

    assert.match(schema, /enum VerificationStatus \{\s*pending\s+verified\s+rejected\s*\}/);
    assert.match(schema, /enum JobType \{\s*full_time\s+part_time\s+contract\s+internship\s+freelance\s*\}/);
    assert.match(schema, /enum Degree \{\s*sma_smk\s+d3\s+d4\s+s1\s+s2\s+s3\s*\}/);
  });

  it('migrasi init memuat 7 tabel profil dan level 1..5; migrasi T-PRF-01 menambah constraint years/unique/tanggal', () => {
    const initSql = readFileSync(initMigrationPath, 'utf8');
    for (const table of [
      'seeker_profiles',
      'companies',
      'educations',
      'experiences',
      'certifications',
      'skills',
      'seeker_skills',
    ]) {
      assert.match(initSql, new RegExp(`CREATE TABLE "${table}"`));
    }
    assert.match(initSql, /"seeker_skills_level_check" CHECK \("level" IS NULL OR \("level" >= 1 AND "level" <= 5\)\)/);
    assert.match(initSql, /CREATE UNIQUE INDEX "skills_name_key" ON "skills"\("name"\)/);

    const sql = readFileSync(profilesMigrationPath, 'utf8');
    assert.match(sql, /ALTER TABLE "seeker_profiles" ADD COLUMN "created_at" TIMESTAMPTZ\(6\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /ALTER TABLE "companies" ADD COLUMN "verification_reason" TEXT/);
    assert.match(sql, /ALTER TABLE "companies" ADD COLUMN "created_at" TIMESTAMPTZ\(6\) NOT NULL DEFAULT CURRENT_TIMESTAMP/);
    assert.match(sql, /ALTER TABLE "skills" ADD COLUMN "learning_resources" JSONB/);
    assert.match(sql, /CREATE UNIQUE INDEX "skills_name_lower_key" ON "skills" \(lower\("name"\)\)/);
    assert.match(sql, /"seeker_skills_years_check" CHECK \("years" IS NULL OR "years" >= 0\)/);
    assert.match(sql, /"seeker_profiles_expected_salary_check" CHECK \("expected_salary" IS NULL OR "expected_salary" >= 0\)/);
    assert.match(sql, /"educations_date_range_check"[\s\S]*?"start_date" <= "end_date"/);
    assert.match(sql, /"experiences_date_range_check"[\s\S]*?"start_date" <= "end_date"/);
    assert.match(sql, /"certifications_date_range_check"[\s\S]*?"issued_date" <= "expiry_date"/);
  });
});
