export const JOB_TYPES = [
  'full_time',
  'part_time',
  'contract',
  'internship',
  'freelance',
] as const;

export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ['draft', 'open', 'closed'] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const CRITERION_TYPES = [
  'skill',
  'experience',
  'technical',
  'education',
  'certification',
  'special',
] as const;

export type CriterionType = (typeof CRITERION_TYPES)[number];

export type CompanyVerificationStatus = 'pending' | 'verified' | 'rejected';

/**
 * Bobot awal indikator seleksi (FR-LOW-05).
 * Nilai dapat diubah HR per lowongan melalui `PUT /jobs/{id}/criteria`.
 */
export const DEFAULT_CRITERIA_WEIGHTS: Readonly<Record<CriterionType, number>> =
  Object.freeze({
    skill: 30,
    experience: 25,
    technical: 20,
    education: 10,
    special: 10,
    certification: 5,
  });

export interface JobCriterionTemplate {
  type: CriterionType;
  description: string;
  weight: number;
  is_mandatory: boolean;
}

export interface CriteriaTemplateResponse {
  weights: Record<CriterionType, number>;
  criteria: JobCriterionTemplate[];
}

export const DEFAULT_JOB_CRITERIA_TEMPLATE: readonly JobCriterionTemplate[] =
  Object.freeze([
    {
      type: 'skill',
      description: 'Keterampilan teknis yang relevan dengan posisi',
      weight: DEFAULT_CRITERIA_WEIGHTS.skill,
      is_mandatory: true,
    },
    {
      type: 'experience',
      description: 'Relevansi pengalaman kerja',
      weight: DEFAULT_CRITERIA_WEIGHTS.experience,
      is_mandatory: false,
    },
    {
      type: 'technical',
      description: 'Kemampuan teknis atau penggunaan perangkat',
      weight: DEFAULT_CRITERIA_WEIGHTS.technical,
      is_mandatory: false,
    },
    {
      type: 'education',
      description: 'Latar belakang pendidikan',
      weight: DEFAULT_CRITERIA_WEIGHTS.education,
      is_mandatory: false,
    },
    {
      type: 'special',
      description: 'Persyaratan khusus posisi',
      weight: DEFAULT_CRITERIA_WEIGHTS.special,
      is_mandatory: false,
    },
    {
      type: 'certification',
      description: 'Sertifikasi profesional yang relevan',
      weight: DEFAULT_CRITERIA_WEIGHTS.certification,
      is_mandatory: false,
    },
  ]);

export interface JobCompanySummary {
  id: string;
  ownerUserId: string;
  name: string;
  verificationStatus: CompanyVerificationStatus;
}

export interface SkillSummary {
  id: string;
  name: string;
}

export interface JobSkillRecord {
  skillId: string;
  name: string;
  isRequired: boolean;
  minLevel: number | null;
}

export interface JobCriterionRecord {
  id: string;
  type: CriterionType;
  description: string;
  weight: number;
  isMandatory: boolean;
}

export interface JobRecord {
  id: string;
  companyId: string;
  companyName: string;
  companyOwnerUserId: string;
  companyVerificationStatus: CompanyVerificationStatus;
  companyLogoUrl: string | null;
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  isRemote: boolean;
  jobType: JobType;
  salaryMin: number | null;
  salaryMax: number | null;
  status: JobStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  skills: JobSkillRecord[];
  criteria: JobCriterionRecord[];
}

export interface JobWriteData {
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  isRemote: boolean;
  jobType: JobType;
  salaryMin: number | null;
  salaryMax: number | null;
}

export interface JobSkillWriteData {
  skillId: string;
  isRequired: boolean;
  minLevel: number | null;
}

export interface JobCriterionWriteData {
  type: CriterionType;
  description: string;
  weight: number;
  isMandatory: boolean;
}

export interface JobSkillResponse {
  skill_id: string;
  name: string;
  is_required: boolean;
  min_level: number | null;
}

export interface JobCriterionResponse {
  id: string;
  type: CriterionType;
  description: string;
  weight: number;
  is_mandatory: boolean;
}

export interface JobResponse {
  id: string;
  company_id: string;
  company_name: string;
  company_verified: boolean;
  company_logo_url: string | null;
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  is_remote: boolean;
  job_type: JobType;
  salary_min: number | null;
  salary_max: number | null;
  status: JobStatus;
  published_at: string | null;
  skills: JobSkillResponse[];
  criteria: JobCriterionResponse[];
  created_at: string;
  updated_at: string;
}

export interface JobListResponse {
  data: JobResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface JobCriteriaResponse {
  criteria: JobCriterionResponse[];
  total_weight: number;
  is_valid: boolean;
}

export interface PublishJobResponse {
  id: string;
  status: 'open';
  embedding_status: 'processing';
}

export interface AnalyzeJobResponse {
  task_id: string;
}

export interface PublicJobSearchFilters {
  q?: string;
  location?: string;
  jobType?: JobType;
  salaryMin?: number;
  salaryMax?: number;
  isRemote?: boolean;
  page: number;
  limit: number;
}

export interface JobsRepository {
  findCompanyByOwnerUserId(ownerUserId: string): Promise<JobCompanySummary | null>;

  createJob(
    companyId: string,
    input: JobWriteData,
    createdAt: Date,
  ): Promise<JobRecord>;
  findJobById(id: string): Promise<JobRecord | null>;
  listJobsByCompany(
    companyId: string,
    filter: { status?: JobStatus; page: number; limit: number },
  ): Promise<{ data: JobRecord[]; total: number }>;
  updateJob(id: string, input: JobWriteData): Promise<JobRecord>;
  replaceJobSkills(jobId: string, items: JobSkillWriteData[]): Promise<JobRecord>;
  replaceJobCriteria(
    jobId: string,
    items: JobCriterionWriteData[],
  ): Promise<JobRecord>;
  /** Transisi atomik draft → open + isi published_at; null bila status sudah bukan draft. */
  publishJobIfDraft(id: string, publishedAt: Date): Promise<JobRecord | null>;
  /** Transisi atomik open → closed; null bila status sudah bukan open. */
  closeJobIfOpen(id: string, closedAt: Date): Promise<JobRecord | null>;
  /** Kembalikan lowongan open ke draft (mis. bila enqueue pemicu gagal). */
  revertPublishedJobToDraft(id: string): Promise<void>;
  findSkillsByIds(ids: string[]): Promise<SkillSummary[]>;
  searchPublicJobs(
    filters: PublicJobSearchFilters,
  ): Promise<{ data: JobRecord[]; total: number }>;
  findPublicJobById(id: string): Promise<JobRecord | null>;
}
