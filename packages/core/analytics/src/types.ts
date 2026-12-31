export type JobStatusKey = 'draft' | 'open' | 'closed';
export type ApplicationStatusKey =
  | 'submitted'
  | 'screening'
  | 'interview'
  | 'accepted'
  | 'rejected';

export const MARKET_SKILLS_MIN_GROUP_THRESHOLD = 5;

export interface RecruitmentAnalyticsFilters {
  companyId: string;
  from?: Date;
  to?: Date;
  jobId?: string;
}

export interface ApplicationStageTransition {
  applicationId: string;
  fromStatus: string;
  toStatus: string;
  fromChangedAt: Date;
  toChangedAt: Date;
}

export interface RecruitmentAggregates {
  jobsByStatus: Record<JobStatusKey, number>;
  applicationsPerJob: Array<{ jobId: string; title: string; count: number }>;
  applicationsByStatus: Record<ApplicationStatusKey, number>;
  averageApplicantScore: number | null;
  stageTransitions: ApplicationStageTransition[];
}

export interface MarketSkillAggregate {
  skillId: string;
  name: string;
  category: string | null;
  jobCount: number;
}

export interface AnalyticsRepository {
  findCompanyIdByOwnerUserId(ownerUserId: string): Promise<string | null>;
  getRecruitmentAggregates(
    filters: RecruitmentAnalyticsFilters,
  ): Promise<RecruitmentAggregates>;
  listOpenJobSkillCounts(): Promise<MarketSkillAggregate[]>;
}

export interface RecruitmentAnalyticsResponse {
  jobs_by_status: Record<JobStatusKey, number>;
  applications_per_job: Array<{ job_id: string; title: string; count: number }>;
  applications_by_status: Record<ApplicationStatusKey, number>;
  average_applicant_score: number | null;
  avg_days_per_stage: {
    submitted_to_screening: number | null;
    screening_to_interview: number | null;
    interview_to_accepted: number | null;
  };
}

export interface MarketSkillItem {
  skill_id: string;
  name: string;
  category: string | null;
  job_count: number;
}

export interface MarketSkillsAnalyticsResponse {
  skills: MarketSkillItem[];
  min_group_threshold: number;
}
