import { AppError, type TaskQueuePort } from '@bridge/shared';
import { enqueueMatchTrigger } from './triggers.js';
import type { MandatoryStatus, MatchJobSummary, MatchTriggerPayload } from './types.js';

export const AI_MATCHING_DISCLAIMER =
  'Penilaian dan peringkat ini menggunakan bantuan AI sebagai referensi; keputusan akhir tetap berada pada manusia.';

export interface MatchingRankingJobRecord {
  id: string;
  companyId: string;
  companyName: string;
  companyVerificationStatus: string;
  companyLogoUrl: string | null;
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  isRemote: boolean;
  jobType: string;
  salaryMin: number | null;
  salaryMax: number | null;
  status: string;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  skills: Array<{
    skillId: string;
    name: string;
    isRequired: boolean;
    minLevel: number | null;
  }>;
  criteria: Array<{
    id: string;
    type: string;
    description: string;
    weight: number;
    isMandatory: boolean;
  }>;
}

export interface MatchingRankingCriterionScoreRecord {
  criterionId: string;
  score: number | null;
  reason: string;
  evidence: string | null;
  description?: string | null;
  weight?: number | null;
}

export interface MatchingRankingMissingInfo {
  criterion_id: string;
  description: string;
  reason: string;
}

export interface MatchingRankingResultRecord {
  id: string;
  jobId: string;
  seekerId: string;
  totalScore: number;
  coverage: number;
  mandatoryStatus: MandatoryStatus;
  summary: string | null;
  missingInfo: MatchingRankingMissingInfo[];
  modelVersion: string;
  computedAt: Date;
  criteriaScores: MatchingRankingCriterionScoreRecord[];
  seekerFullName?: string | null;
}

export interface MatchingRankingFailureRecord {
  jobId: string;
  seekerId: string;
  errorCode: string;
  errorMsg: string;
  attempts: number;
  failedAt: Date;
  seekerFullName?: string | null;
}

export interface MatchingRankingProfileRecord {
  id: string;
  fullName: string;
  headline: string | null;
  location: string | null;
  preferredJobType: string | null;
  isSearchable: boolean;
}

export interface MatchingJobActionStateRecord {
  savedJobIds: string[];
  dismissedJobIds: string[];
}

export interface MatchingRankingRepository {
  findSeekerIdByUserId(userId: string): Promise<string | null>;
  findJobById(jobId: string): Promise<MatchJobSummary | null>;
  findJobOwnership(
    jobId: string,
  ): Promise<{ id: string; companyOwnerUserId: string; status: string } | null>;
  listRecommendations(
    seekerId: string,
  ): Promise<Array<{ result: MatchingRankingResultRecord; job: MatchingRankingJobRecord }>>;
  listJobActions(seekerId: string): Promise<MatchingJobActionStateRecord>;
  saveJob(seekerId: string, jobId: string): Promise<void>;
  unsaveJob(seekerId: string, jobId: string): Promise<void>;
  dismissJob(seekerId: string, jobId: string): Promise<void>;
  undismissJob(seekerId: string, jobId: string): Promise<void>;
  listJobResults(jobId: string): Promise<MatchingRankingResultRecord[]>;
  listJobFailures(jobId: string): Promise<MatchingRankingFailureRecord[]>;
  findCandidateResult(
    jobId: string,
    seekerId: string,
  ): Promise<MatchingRankingResultRecord | null>;
  findCandidateProfile(seekerId: string): Promise<MatchingRankingProfileRecord | null>;
}

export interface MatchingRankingConfig {
  taskQueue?: TaskQueuePort;
  now?: () => Date;
}

export interface MatchActionContext {
  requestId?: string;
  role?: string;
}

export interface MatchingPaginationQuery {
  page: number;
  limit: number;
}

export interface MatchingCandidateListQuery extends MatchingPaginationQuery {
  mandatory_status?: MandatoryStatus;
}

export interface JobSkillResponse {
  skill_id: string;
  name: string;
  is_required: boolean;
  min_level: number | null;
}

export interface JobCriterionResponse {
  id: string;
  type: string;
  description: string;
  weight: number;
  is_mandatory: boolean;
}

export interface MatchingJobResponse {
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
  job_type: string;
  salary_min: number | null;
  salary_max: number | null;
  status: string;
  published_at: string | null;
  skills: JobSkillResponse[];
  criteria: JobCriterionResponse[];
  created_at: string;
  updated_at: string;
}

export interface MatchCriterionScoreResponse {
  criterion_id: string;
  description?: string;
  weight?: number;
  score: number | null;
  reason: string;
  evidence: string | null;
}

export interface CandidateRankItemResponse {
  seeker_id: string;
  full_name: string | null;
  scored: boolean;
  total_score: number | null;
  coverage: number | null;
  mandatory_status: MandatoryStatus | null;
  summary: string | null;
  computed_at: string | null;
  failure_reason: string | null;
}

export interface CandidateDetailResponse {
  job_id: string;
  seeker_id: string;
  seeker_profile: {
    id: string;
    full_name: string;
    headline: string | null;
    location: string | null;
    preferred_job_type: string | null;
    is_searchable: boolean;
  } | null;
  total_score: number;
  coverage: number;
  mandatory_status: MandatoryStatus;
  summary: string | null;
  missing_info: MatchingRankingMissingInfo[];
  criteria_scores: MatchCriterionScoreResponse[];
  model_version: string;
  computed_at: string;
  ai_disclaimer: string;
}

export interface RecommendationItemResponse {
  job: MatchingJobResponse;
  total_score: number;
  coverage: number;
  mandatory_status: MandatoryStatus;
  summary: string | null;
  computed_at: string;
  ai_disclaimer: string;
  is_saved: boolean;
  is_dismissed: boolean;
}

export interface SavedJobResponse {
  job_id: string;
  is_saved: boolean;
}

export interface DismissedJobResponse {
  job_id: string;
  is_dismissed: boolean;
}

export interface MatchingRankingService {
  getMyRecommendations(
    userId: string,
    query: MatchingPaginationQuery,
  ): Promise<{ data: RecommendationItemResponse[]; meta: MatchingPaginationQuery & { total: number } }>;
  refreshMyRecommendations(
    userId: string,
    context?: MatchActionContext,
  ): Promise<{ task_id: string }>;
  saveJob(userId: string, jobId: string): Promise<SavedJobResponse>;
  unsaveJob(userId: string, jobId: string): Promise<SavedJobResponse>;
  dismissJob(userId: string, jobId: string): Promise<DismissedJobResponse>;
  undismissJob(userId: string, jobId: string): Promise<DismissedJobResponse>;
  listJobCandidates(
    userId: string,
    jobId: string,
    query: MatchingCandidateListQuery,
  ): Promise<{ data: CandidateRankItemResponse[]; meta: MatchingPaginationQuery & { total: number } }>;
  getJobCandidateDetail(
    userId: string,
    jobId: string,
    seekerId: string,
  ): Promise<CandidateDetailResponse>;
  compareJobCandidates(
    userId: string,
    jobId: string,
    seekers: string[],
  ): Promise<{ job_id: string; candidates: CandidateDetailResponse[] }>;
  rematchJob(
    userId: string,
    jobId: string,
    context?: MatchActionContext,
  ): Promise<{ task_id: string }>;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toJobResponse(job: MatchingRankingJobRecord): MatchingJobResponse {
  return {
    id: job.id,
    company_id: job.companyId,
    company_name: job.companyName,
    company_verified: job.companyVerificationStatus === 'verified',
    company_logo_url: job.companyLogoUrl ?? null,
    title: job.title,
    responsibilities: job.responsibilities,
    qualifications: job.qualifications,
    location: job.location,
    is_remote: job.isRemote,
    job_type: job.jobType,
    salary_min: job.salaryMin,
    salary_max: job.salaryMax,
    status: job.status,
    published_at: job.publishedAt ? iso(job.publishedAt) : null,
    skills: job.skills.map((skill) => ({
      skill_id: skill.skillId,
      name: skill.name,
      is_required: skill.isRequired,
      min_level: skill.minLevel,
    })),
    criteria: job.criteria.map((criterion) => ({
      id: criterion.id,
      type: criterion.type,
      description: criterion.description,
      weight: criterion.weight,
      is_mandatory: criterion.isMandatory,
    })),
    created_at: iso(job.createdAt),
    updated_at: iso(job.updatedAt),
  };
}

function toCandidateDetail(
  result: MatchingRankingResultRecord,
  profile: MatchingRankingProfileRecord | null,
): CandidateDetailResponse {
  return {
    job_id: result.jobId,
    seeker_id: result.seekerId,
    seeker_profile: profile
      ? {
          id: profile.id,
          full_name: profile.fullName,
          headline: profile.headline,
          location: profile.location,
          preferred_job_type: profile.preferredJobType,
          is_searchable: profile.isSearchable,
        }
      : null,
    total_score: result.totalScore,
    coverage: result.coverage,
    mandatory_status: result.mandatoryStatus,
    summary: result.summary,
    missing_info: result.missingInfo,
    criteria_scores: result.criteriaScores.map((score) => ({
      criterion_id: score.criterionId,
      ...(score.description !== undefined && score.description !== null
        ? { description: score.description }
        : {}),
      ...(score.weight !== undefined && score.weight !== null ? { weight: score.weight } : {}),
      score: score.score,
      reason: score.reason,
      evidence: score.evidence,
    })),
    model_version: result.modelVersion,
    computed_at: iso(result.computedAt),
    ai_disclaimer: AI_MATCHING_DISCLAIMER,
  };
}

function validatePagination(query: MatchingPaginationQuery): void {
  if (!Number.isInteger(query.page) || query.page < 1) {
    throw AppError.validation('Pagination tidak valid', [
      { field: 'page', code: 'invalid_page', message: 'page harus bilangan bulat >= 1' },
    ]);
  }
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 100) {
    throw AppError.validation('Pagination tidak valid', [
      { field: 'limit', code: 'invalid_limit', message: 'limit harus bilangan bulat 1–100' },
    ]);
  }
}

function paginate<T>(items: T[], query: MatchingPaginationQuery): T[] {
  const start = (query.page - 1) * query.limit;
  return items.slice(start, start + query.limit);
}

export function createMatchingRankingService(
  repository: MatchingRankingRepository,
  config: MatchingRankingConfig = {},
): MatchingRankingService {
  const now = config.now ?? (() => new Date());

  async function requireOwnedJob(
    userId: string,
    jobId: string,
  ): Promise<{ id: string; companyOwnerUserId: string; status: string }> {
    const job = await repository.findJobOwnership(jobId);
    if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
    if (job.companyOwnerUserId !== userId) {
      throw AppError.forbidden('Anda tidak memiliki akses ke lowongan ini');
    }
    return job;
  }

  async function requireSeekerId(userId: string): Promise<string> {
    const seekerId = await repository.findSeekerIdByUserId(userId);
    if (!seekerId) throw AppError.notFound('Profil pencari kerja tidak ditemukan');
    return seekerId;
  }

  async function assertOpenJobForAction(jobId: string): Promise<void> {
    const job = await repository.findJobById(jobId);
    if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
    if (job.status !== 'open') {
      throw new AppError('CONFLICT', 'Lowongan tidak berstatus open', {
        status: 409,
        details: [
          {
            field: 'jobId',
            code: 'JOB_NOT_OPEN',
            message: 'Aksi simpan/lewati hanya dapat dilakukan untuk lowongan open',
          },
        ],
      });
    }
  }

  async function buildCandidateDetail(
    jobId: string,
    seekerId: string,
  ): Promise<CandidateDetailResponse> {
    const result = await repository.findCandidateResult(jobId, seekerId);
    if (!result) {
      throw AppError.notFound('Hasil penilaian kandidat tidak ditemukan');
    }
    const profile = await repository.findCandidateProfile(seekerId);
    return toCandidateDetail(result, profile);
  }

  return {
    async getMyRecommendations(userId, query) {
      validatePagination(query);
      const seekerId = await repository.findSeekerIdByUserId(userId);
      if (!seekerId) {
        return {
          data: [],
          meta: { page: query.page, limit: query.limit, total: 0 },
        };
      }
      const profile = await repository.findCandidateProfile(seekerId);
      const rows = (await repository.listRecommendations(seekerId)).filter(
        (row) => row.job.status === 'open',
      );
      const preferenceScore = (job: MatchingRankingJobRecord): number => {
        let score = 0;
        const preferredLocation = profile?.location?.trim().toLowerCase();
        if (preferredLocation && job.location?.trim().toLowerCase().includes(preferredLocation)) {
          score += 1;
        }
        if (profile?.preferredJobType && job.jobType === profile.preferredJobType) {
          score += 1;
        }
        return score;
      };
      const actions = await repository.listJobActions(seekerId);
      const savedJobIds = new Set(actions.savedJobIds);
      const dismissedJobIds = new Set(actions.dismissedJobIds);
      const sorted = [...rows].sort((a, b) => {
        const scoreDiff = b.result.totalScore - a.result.totalScore;
        if (scoreDiff !== 0) return scoreDiff;
        const prefDiff = preferenceScore(b.job) - preferenceScore(a.job);
        if (prefDiff !== 0) return prefDiff;
        const timeDiff = b.result.computedAt.getTime() - a.result.computedAt.getTime();
        if (timeDiff !== 0) return timeDiff;
        return a.job.id.localeCompare(b.job.id);
      });
      return {
        data: paginate(sorted, query).map(({ result, job }) => ({
          job: toJobResponse(job),
          total_score: result.totalScore,
          coverage: result.coverage,
          mandatory_status: result.mandatoryStatus,
          summary: result.summary,
          computed_at: iso(result.computedAt),
          ai_disclaimer: AI_MATCHING_DISCLAIMER,
          is_saved: savedJobIds.has(job.id),
          is_dismissed: dismissedJobIds.has(job.id),
        })),
        meta: { page: query.page, limit: query.limit, total: sorted.length },
      };
    },

    async refreshMyRecommendations(userId, context = {}) {
      if (!config.taskQueue) {
        throw AppError.internal('Antrean tugas tidak tersedia untuk matching');
      }
      const seekerId = await requireSeekerId(userId);
      const requestId = context.requestId?.trim() || 'match-seeker-refresh';
      const task = await enqueueMatchTrigger(
        config.taskQueue,
        {
          trigger: 'seeker_request',
          seekerId,
          triggerHash: `${now().getTime()}-${requestId}`,
        },
        { userId, role: context.role ?? 'seeker', requestId },
      );
      return { task_id: task.taskId };
    },

    async saveJob(userId, jobId) {
      const seekerId = await requireSeekerId(userId);
      await assertOpenJobForAction(jobId);
      await repository.saveJob(seekerId, jobId);
      return { job_id: jobId, is_saved: true };
    },

    async unsaveJob(userId, jobId) {
      const seekerId = await requireSeekerId(userId);
      await repository.unsaveJob(seekerId, jobId);
      return { job_id: jobId, is_saved: false };
    },

    async dismissJob(userId, jobId) {
      const seekerId = await requireSeekerId(userId);
      await assertOpenJobForAction(jobId);
      await repository.dismissJob(seekerId, jobId);
      return { job_id: jobId, is_dismissed: true };
    },

    async undismissJob(userId, jobId) {
      const seekerId = await requireSeekerId(userId);
      await repository.undismissJob(seekerId, jobId);
      return { job_id: jobId, is_dismissed: false };
    },

    async listJobCandidates(userId, jobId, query) {
      validatePagination(query);
      const job = await requireOwnedJob(userId, jobId);
      const results = await repository.listJobResults(job.id);
      const resultSeekerIds = new Set(results.map((result) => result.seekerId));
      // Pasangan yang sudah punya hasil (walau hasil lama) tidak ditampilkan
      // ganda sebagai "belum dinilai".
      const failures = (await repository.listJobFailures(job.id)).filter(
        (failure) => !resultSeekerIds.has(failure.seekerId),
      );
      const scored = results
        .filter((result) => !query.mandatory_status || result.mandatoryStatus === query.mandatory_status)
        .map((result) => ({
          seekerId: result.seekerId,
          fullName: result.seekerFullName ?? null,
          scored: true,
          totalScore: result.totalScore,
          coverage: result.coverage,
          mandatoryStatus: result.mandatoryStatus,
          summary: result.summary,
          computedAt: result.computedAt,
          failureReason: null as string | null,
        }))
        .sort(
          (a, b) =>
            b.totalScore - a.totalScore ||
            b.computedAt.getTime() - a.computedAt.getTime() ||
            a.seekerId.localeCompare(b.seekerId),
        );
      const unscored = query.mandatory_status
        ? []
        : failures
            .map((failure) => ({
              seekerId: failure.seekerId,
              fullName: failure.seekerFullName ?? null,
              scored: false,
              totalScore: null as number | null,
              coverage: null as number | null,
              mandatoryStatus: null as MandatoryStatus | null,
              summary: null as string | null,
              computedAt: null as Date | null,
              failureReason: failure.errorMsg,
              failedAt: failure.failedAt,
            }))
            .sort(
              (a, b) =>
                b.failedAt.getTime() - a.failedAt.getTime() ||
                a.seekerId.localeCompare(b.seekerId),
            );
      const combined = [...scored, ...unscored];
      return {
        data: paginate(combined, query).map((item) => ({
          seeker_id: item.seekerId,
          full_name: item.fullName,
          scored: item.scored,
          total_score: item.totalScore,
          coverage: item.coverage,
          mandatory_status: item.mandatoryStatus,
          summary: item.summary,
          computed_at: item.computedAt ? iso(item.computedAt) : null,
          failure_reason: item.failureReason,
        })),
        meta: { page: query.page, limit: query.limit, total: combined.length },
      };
    },

    async getJobCandidateDetail(userId, jobId, seekerId) {
      const job = await requireOwnedJob(userId, jobId);
      return buildCandidateDetail(job.id, seekerId);
    },

    async compareJobCandidates(userId, jobId, seekers) {
      if (seekers.length < 2 || seekers.length > 4) {
        throw AppError.validation('Jumlah kandidat perbandingan tidak valid', [
          {
            field: 'seekers',
            code: 'invalid_seekers',
            message: 'Pilih 2–4 kandidat untuk dibandingkan',
          },
        ]);
      }
      if (new Set(seekers).size !== seekers.length) {
        throw AppError.validation('Kandidat perbandingan duplikat', [
          {
            field: 'seekers',
            code: 'duplicate_seekers',
            message: 'Kandidat yang sama tidak boleh dipilih lebih dari sekali',
          },
        ]);
      }
      const job = await requireOwnedJob(userId, jobId);
      const candidates: CandidateDetailResponse[] = [];
      for (const seekerId of seekers) {
        candidates.push(await buildCandidateDetail(job.id, seekerId));
      }
      return { job_id: job.id, candidates };
    },

    async rematchJob(userId, jobId, context = {}) {
      if (!config.taskQueue) {
        throw AppError.internal('Antrean tugas tidak tersedia untuk matching');
      }
      const job = await requireOwnedJob(userId, jobId);
      const requestId = context.requestId?.trim() || 'match-job-rematch';
      const task = await enqueueMatchTrigger(
        config.taskQueue,
        {
          trigger: 'hr_request',
          jobId: job.id,
          triggerHash: `${now().getTime()}-${requestId}`,
        },
        { userId, role: context.role ?? 'employer', requestId },
      );
      return { task_id: task.taskId };
    },
  };
}
