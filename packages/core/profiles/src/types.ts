export const JOB_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'freelance',
] as const;

export type JobType = (typeof JOB_TYPES)[number];

export const DEGREE_LEVELS = ['sma_smk', 'd3', 'd4', 's1', 's2', 's3'] as const;

export type DegreeLevel = (typeof DEGREE_LEVELS)[number];

export const VERIFICATION_STATUSES = ['pending', 'verified', 'rejected'] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export type ProfileUserRole = 'seeker' | 'employer' | 'admin';

export interface SkillResource {
  title: string;
  url?: string;
  type?: string;
}

export interface SeekerProfileRecord {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  location: string | null;
  preferredJobType: JobType | null;
  expectedSalary: number | null;
  headline: string | null;
  isSearchable: boolean;
  createdAt: Date;
}

export interface UpsertSeekerProfileData {
  fullName: string;
  phone: string | null;
  location: string | null;
  preferredJobType: JobType | null;
  expectedSalary: number | null;
  headline: string | null;
}

export interface SeekerProfileResponse {
  id: string;
  user_id: string;
  full_name: string;
  phone: string | null;
  location: string | null;
  preferred_job_type: JobType | null;
  expected_salary: number | null;
  headline: string | null;
  is_searchable: boolean;
  created_at: string;
}

export interface EducationRecord {
  id: string;
  seekerId: string;
  institution: string;
  degree: DegreeLevel;
  major: string | null;
  startDate: Date | null;
  endDate: Date | null;
}

export interface EducationWriteData {
  institution: string;
  degree: DegreeLevel;
  major: string | null;
  startDate: Date | null;
  endDate: Date | null;
}

export interface EducationResponse {
  id: string;
  seeker_id: string;
  institution: string;
  degree: DegreeLevel;
  major: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface ExperienceRecord {
  id: string;
  seekerId: string;
  companyName: string;
  position: string;
  description: string | null;
  startDate: Date;
  endDate: Date | null;
}

export interface ExperienceWriteData {
  companyName: string;
  position: string;
  description: string | null;
  startDate: Date;
  endDate: Date | null;
}

export interface ExperienceResponse {
  id: string;
  seeker_id: string;
  company_name: string;
  position: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
}

export interface CertificationRecord {
  id: string;
  seekerId: string;
  name: string;
  issuer: string | null;
  issuedDate: Date | null;
  expiryDate: Date | null;
}

export interface CertificationWriteData {
  name: string;
  issuer: string | null;
  issuedDate: Date | null;
  expiryDate: Date | null;
}

export interface CertificationResponse {
  id: string;
  seeker_id: string;
  name: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
}

export interface SkillRecord {
  id: string;
  name: string;
  category: string | null;
  learningResources: SkillResource[] | null;
}

export interface SkillResponse {
  id: string;
  name: string;
  category: string | null;
  learning_resources: SkillResource[];
}

export interface SkillCreateData {
  name: string;
  category: string | null;
  learningResources: SkillResource[] | null;
}

export interface SkillUpdateData {
  name: string;
  category?: string | null;
  learningResources?: SkillResource[] | null;
}

export interface SeekerSkillRecord {
  seekerId: string;
  skillId: string;
  skillName: string;
  level: number | null;
  years: number | null;
}

export interface SeekerSkillWriteData {
  skillId: string;
  level: number | null;
  years: number | null;
}

export interface SeekerSkillResponse {
  seeker_id: string;
  skill_id: string;
  name: string;
  level: number | null;
  years: number | null;
}

export interface CompanyRecord {
  id: string;
  ownerUserId: string;
  name: string;
  industry: string | null;
  location: string | null;
  description: string | null;
  logoUrl: string | null;
  verificationStatus: VerificationStatus;
  verificationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  ownerEmail?: string | null;
}

export interface CompanyWriteData {
  name: string;
  industry: string | null;
  location: string | null;
  description: string | null;
}

export interface CompanyResponse {
  id: string;
  owner_user_id: string;
  name: string;
  industry: string | null;
  location: string | null;
  description: string | null;
  logo_url: string | null;
  verification_status: VerificationStatus;
  verification_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyLogoStorageUploadInput {
  buffer: Buffer;
  companyId: string;
  originalName?: string;
  mimeType?: string;
}

export interface CompanyLogoStorage {
  uploadLogo(input: CompanyLogoStorageUploadInput): Promise<{ url: string }>;
}

export interface CompanyLogoUploadInput {
  buffer: Buffer;
  originalName?: string;
  mimeType?: string;
}

export interface CompanyLogoResponse {
  id: string;
  logo_url: string;
  updated_at: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
}

export interface SkillListResponse {
  data: SkillResponse[];
  meta: PaginationMeta;
}

export interface CompanyListResponse {
  data: CompanyResponse[];
  meta: PaginationMeta;
}

export interface SeekerSkillListResponse {
  data: SeekerSkillResponse[];
}

export interface EducationListResponse {
  data: EducationResponse[];
}

export interface ExperienceListResponse {
  data: ExperienceResponse[];
}

export interface CertificationListResponse {
  data: CertificationResponse[];
}

export interface VisibilityResponse {
  is_searchable: boolean;
}

export interface ProfileCompletenessResponse {
  percentage: number;
  missing_sections: string[];
}

export interface ProfileInitializationUser {
  id: string;
  email: string;
  role: ProfileUserRole;
}

/** Data hasil ekstraksi CV yang disetujui untuk disinkronkan ke profil (FR-CV-10). */
export interface CvProfileSyncEducation {
  institution: string;
  degree: DegreeLevel | null;
  major: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface CvProfileSyncExperience {
  company_name: string;
  position: string;
  description: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface CvProfileSyncSkill {
  name: string;
  level: number | null;
  years: number | null;
}

export interface CvProfileSyncCertification {
  name: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
}

export interface CvProfileSyncData {
  education: CvProfileSyncEducation[];
  experience: CvProfileSyncExperience[];
  skills: CvProfileSyncSkill[];
  certifications: CvProfileSyncCertification[];
}

export interface CvProfileSyncResult {
  educations_created: number;
  educations_updated: number;
  experiences_created: number;
  experiences_updated: number;
  certifications_created: number;
  certifications_updated: number;
  skills_added: number;
  skills_updated: number;
  catalog_skills_created: number;
}

export interface CompanyVerificationNotification {
  userId: string;
  companyId: string;
  companyName: string;
  status: 'verified' | 'rejected';
  reason?: string;
  recipientEmail?: string;
  recipientName?: string;
  idempotencyKey?: string;
  dashboardUrl?: string;
  requestId?: string;
}

/** Port notifikasi pemicu verifikasi perusahaan (diimplementasikan adapter di apps/api). */
export interface CompanyVerificationNotifier {
  companyVerificationDecided(input: CompanyVerificationNotification): Promise<void>;
}

export interface ProfilesRepository {
  createEmptySeekerProfileIfMissing(input: { userId: string; createdAt: Date }): Promise<void>;
  createEmptyCompanyIfMissing(input: { ownerUserId: string; createdAt: Date }): Promise<void>;

  findSeekerProfileByUserId(userId: string): Promise<SeekerProfileRecord | null>;
  findSeekerProfileById(id: string): Promise<SeekerProfileRecord | null>;
  upsertSeekerProfile(
    userId: string,
    input: UpsertSeekerProfileData,
    createdAt: Date,
  ): Promise<SeekerProfileRecord>;
  updateSeekerVisibility(
    userId: string,
    isSearchable: boolean,
  ): Promise<SeekerProfileRecord | null>;

  listEducations(seekerId: string): Promise<EducationRecord[]>;
  findEducationById(id: string): Promise<EducationRecord | null>;
  createEducation(seekerId: string, input: EducationWriteData): Promise<EducationRecord>;
  updateEducation(id: string, input: EducationWriteData): Promise<EducationRecord>;
  deleteEducation(id: string): Promise<void>;

  listExperiences(seekerId: string): Promise<ExperienceRecord[]>;
  findExperienceById(id: string): Promise<ExperienceRecord | null>;
  createExperience(seekerId: string, input: ExperienceWriteData): Promise<ExperienceRecord>;
  updateExperience(id: string, input: ExperienceWriteData): Promise<ExperienceRecord>;
  deleteExperience(id: string): Promise<void>;

  listCertifications(seekerId: string): Promise<CertificationRecord[]>;
  findCertificationById(id: string): Promise<CertificationRecord | null>;
  createCertification(seekerId: string, input: CertificationWriteData): Promise<CertificationRecord>;
  updateCertification(id: string, input: CertificationWriteData): Promise<CertificationRecord>;
  deleteCertification(id: string): Promise<void>;

  searchSkills(query: {
    q?: string;
    page: number;
    limit: number;
  }): Promise<{ data: SkillRecord[]; total: number }>;
  findSkillById(id: string): Promise<SkillRecord | null>;
  findSkillByNameCaseInsensitive(name: string): Promise<SkillRecord | null>;
  findSkillsByIds(ids: string[]): Promise<SkillRecord[]>;
  createSkill(input: SkillCreateData): Promise<SkillRecord>;
  updateSkill(id: string, input: SkillUpdateData): Promise<SkillRecord>;
  deleteSkill(id: string): Promise<void>;
  countSkillUsage(id: string): Promise<number>;

  listSeekerSkills(seekerId: string): Promise<SeekerSkillRecord[]>;
  replaceSeekerSkills(
    seekerId: string,
    items: SeekerSkillWriteData[],
  ): Promise<SeekerSkillRecord[]>;

  findCompanyByOwnerUserId(ownerUserId: string): Promise<CompanyRecord | null>;
  findCompanyById(id: string): Promise<CompanyRecord | null>;
  upsertCompany(
    ownerUserId: string,
    input: CompanyWriteData,
    createdAt: Date,
  ): Promise<CompanyRecord>;
  updateCompanyVerification(
    id: string,
    input: { status: VerificationStatus; reason: string | null },
  ): Promise<CompanyRecord>;
  updateCompanyLogo(
    ownerUserId: string,
    logoUrl: string,
    updatedAt: Date,
  ): Promise<CompanyRecord | null>;
  listCompanies(filter: {
    status?: VerificationStatus;
    page: number;
    limit: number;
  }): Promise<{ data: CompanyRecord[]; total: number }>;

  hasSeekerAppliedToCompanyJob(seekerProfileId: string, hrUserId: string): Promise<boolean>;
}
