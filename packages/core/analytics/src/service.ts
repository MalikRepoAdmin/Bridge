import type { RecruitmentAnalyticsQuery } from './schemas.js';
import {
  MARKET_SKILLS_MIN_GROUP_THRESHOLD,
  type AnalyticsRepository,
  type ApplicationStageTransition,
  type MarketSkillsAnalyticsResponse,
  type RecruitmentAggregates,
  type RecruitmentAnalyticsResponse,
} from './types.js';

export interface AnalyticsService {
  getRecruitmentAnalytics(
    employerUserId: string,
    query: RecruitmentAnalyticsQuery,
  ): Promise<RecruitmentAnalyticsResponse>;
  getMarketSkillsAnalytics(): Promise<MarketSkillsAnalyticsResponse>;
}

function emptyAggregates(): RecruitmentAggregates {
  return {
    jobsByStatus: { draft: 0, open: 0, closed: 0 },
    applicationsPerJob: [],
    applicationsByStatus: {
      submitted: 0,
      screening: 0,
      interview: 0,
      accepted: 0,
      rejected: 0,
    },
    averageApplicantScore: null,
    stageTransitions: [],
  };
}

function averageDays(transitions: ApplicationStageTransition[], from: string, to: string): number | null {
  const values: number[] = [];
  for (const transition of transitions) {
    if (transition.fromStatus !== from || transition.toStatus !== to) continue;
    const days =
      (transition.toChangedAt.getTime() - transition.fromChangedAt.getTime()) / 86_400_000;
    if (Number.isFinite(days) && days >= 0) values.push(days);
  }
  if (values.length === 0) return null;
  const avg = values.reduce((total, value) => total + value, 0) / values.length;
  return Math.round(avg * 10) / 10;
}

function roundScore(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

/**
 * Analitik rekrutmen & pasar (T-ANA-04/05, TRD-08 §5).
 * Semua angka perusahaan berasal dari `companyId` milik sesi; tidak ada PII.
 */
export function createAnalyticsService(repository: AnalyticsRepository): AnalyticsService {
  return {
    async getRecruitmentAnalytics(employerUserId, query): Promise<RecruitmentAnalyticsResponse> {
      const companyId = await repository.findCompanyIdByOwnerUserId(employerUserId);
      const aggregates = companyId
        ? await repository.getRecruitmentAggregates({
            companyId,
            ...(query.from ? { from: query.from } : {}),
            ...(query.to ? { to: query.to } : {}),
            ...(query.job_id ? { jobId: query.job_id } : {}),
          })
        : emptyAggregates();

      return {
        jobs_by_status: {
          draft: aggregates.jobsByStatus.draft,
          open: aggregates.jobsByStatus.open,
          closed: aggregates.jobsByStatus.closed,
        },
        applications_per_job: aggregates.applicationsPerJob.map((item) => ({
          job_id: item.jobId,
          title: item.title,
          count: item.count,
        })),
        applications_by_status: {
          submitted: aggregates.applicationsByStatus.submitted,
          screening: aggregates.applicationsByStatus.screening,
          interview: aggregates.applicationsByStatus.interview,
          accepted: aggregates.applicationsByStatus.accepted,
          rejected: aggregates.applicationsByStatus.rejected,
        },
        average_applicant_score: roundScore(aggregates.averageApplicantScore),
        avg_days_per_stage: {
          submitted_to_screening: averageDays(
            aggregates.stageTransitions,
            'submitted',
            'screening',
          ),
          screening_to_interview: averageDays(
            aggregates.stageTransitions,
            'screening',
            'interview',
          ),
          interview_to_accepted: averageDays(
            aggregates.stageTransitions,
            'interview',
            'accepted',
          ),
        },
      };
    },

    async getMarketSkillsAnalytics(): Promise<MarketSkillsAnalyticsResponse> {
      const rows = await repository.listOpenJobSkillCounts();
      const threshold = MARKET_SKILLS_MIN_GROUP_THRESHOLD;
      const skills = rows
        .filter((row) => row.jobCount >= threshold)
        .sort(
          (a, b) =>
            b.jobCount - a.jobCount || a.name.localeCompare(b.name, 'id'),
        )
        .map((row) => ({
          skill_id: row.skillId,
          name: row.name,
          category: row.category,
          job_count: row.jobCount,
        }));
      return { skills, min_group_threshold: threshold };
    },
  };
}
