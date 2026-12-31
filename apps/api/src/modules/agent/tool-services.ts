import { AppError } from '@bridge/shared';
import type { ApplicationsService } from '@bridge/core/applications';
import type { ClaimsService } from '@bridge/core/claims';
import type { CvService } from '@bridge/core/cv';
import type { JobsService, JobType } from '@bridge/core/jobs';
import type { MatchingRankingService } from '@bridge/core/matching';
import type { ProfilesService } from '@bridge/core/profiles';
import { computeSkillGap, type AgentToolServices } from '@bridge/core/agent';

export interface AgentToolServiceDependencies {
  profilesService: ProfilesService;
  cvService: CvService;
  jobsService: JobsService;
  applicationsService: ApplicationsService;
  claimsService: ClaimsService;
  matchingRankingService: MatchingRankingService;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

/**
 * Handler alat agen yang memanggil antarmuka publik modul domain masing-masing
 * (TRD-12 §3, T-AGT-02/04). Tidak ada akses DB langsung lintas modul.
 */
export function createAgentToolServices(
  deps: AgentToolServiceDependencies,
): AgentToolServices {
  return {
    async getMyProfile(userId) {
      const [profile, educations, experiences, certifications, skills] = await Promise.all([
        deps.profilesService.getSeekerProfile(userId),
        deps.profilesService.listEducations(userId),
        deps.profilesService.listExperiences(userId),
        deps.profilesService.listCertifications(userId),
        deps.profilesService.listMySkills(userId),
      ]);
      return {
        profile: {
          id: profile.id,
          full_name: profile.full_name,
          headline: profile.headline,
          location: profile.location,
          preferred_job_type: profile.preferred_job_type,
          expected_salary: profile.expected_salary,
          is_searchable: profile.is_searchable,
        },
        educations: educations.data,
        experiences: experiences.data,
        certifications: certifications.data,
        skills: skills.data,
      };
    },

    async getCvSummary(userId, input) {
      const cv = await deps.cvService.getMyCv(userId, input.cv_id);
      if (cv.deleted_at) {
        throw AppError.notFound('CV tidak ditemukan');
      }
      if (cv.parse_status !== 'success') {
        throw AppError.validation('CV belum berhasil diproses', [
          {
            field: 'cv_id',
            code: 'CV_NOT_READY',
            message: 'CV harus berstatus success',
          },
        ]);
      }
      return {
        cv_id: cv.id,
        source: cv.source,
        parse_status: cv.parse_status,
        summary: cv.parsed_data,
      };
    },

    async searchOpenJobs(input) {
      const result = await deps.jobsService.searchPublicJobs({
        ...(input.query && input.query.trim().length > 0
          ? { q: input.query.trim() }
          : {}),
        ...(input.location && input.location.trim().length > 0
          ? { location: input.location.trim() }
          : {}),
        ...(input.job_type ? { job_type: input.job_type as JobType } : {}),
        is_remote: undefined,
        page: 1,
        limit: 10,
      });
      return { data: result.data, meta: result.meta };
    },

    async getJobDetail(input) {
      const job = await deps.jobsService.getPublicJob(input.job_id);
      return asRecord(job);
    },

    async getSkillGap(userId, input) {
      const [job, skills] = await Promise.all([
        deps.jobsService.getPublicJob(input.job_id),
        deps.profilesService.listMySkills(userId),
      ]);
      const result = computeSkillGap({
        jobId: job.id,
        seekerSkills: skills.data.map((skill) => ({
          skillId: skill.skill_id,
          name: skill.name,
          level: skill.level,
          years: skill.years,
        })),
        jobSkills: job.skills.map((skill) => ({
          skillId: skill.skill_id,
          name: skill.name,
          isRequired: skill.is_required,
          minLevel: skill.min_level,
        })),
      });
      return asRecord(result);
    },

    async getMyApplications(userId) {
      const result = await deps.applicationsService.listMyApplications(userId, {
        page: 1,
        limit: 20,
      });
      return { data: result.data, meta: result.meta };
    },

    async getMatchSummary(userId, input) {
      const recommendations = await deps.matchingRankingService.getMyRecommendations(
        userId,
        { page: 1, limit: 100 },
      );
      const found = recommendations.data.find((item) => item.job.id === input.job_id);
      if (!found) {
        return {
          job_id: input.job_id,
          available: false,
          note: 'Belum ada hasil matching untuk lowongan ini.',
        };
      }
      return {
        job_id: input.job_id,
        available: true,
        total_score: found.total_score,
        coverage: found.coverage,
        mandatory_status: found.mandatory_status,
        summary: found.summary,
        computed_at: found.computed_at,
        ai_disclaimer: found.ai_disclaimer,
      };
    },

    async createCoverLetterDraft(userId, input, context) {
      const result = await deps.applicationsService.requestCoverLetter(
        userId,
        input.job_id,
        { cv_id: input.cv_id },
        {
          ...(context.requestId ? { requestId: context.requestId } : {}),
          ...(context.role ? { role: context.role } : {}),
        },
      );
      return {
        task_id: result.task_id,
        job_id: input.job_id,
        cv_id: input.cv_id,
        status: 'queued',
        note: 'Draf surat lamaran dibuat asinkron; lamaran tidak dikirim.',
      };
    },

    async createApplicationDraft(userId, input) {
      const draft = await deps.applicationsService.createDraft(userId, input.job_id, {
        cv_id: input.cv_id,
      });
      return asRecord(draft);
    },

    async createEvidenceRequestDraft(userId, input) {
      const created = await deps.claimsService.createEvidenceRequest(userId, input.claim_id, {
        reference_name: input.reference_name,
        reference_email: input.reference_email,
        ...(input.message !== undefined ? { message: input.message } : {}),
      });
      return asRecord(created);
    },

    async authorizeSendApplication(userId, input) {
      const cv = await deps.cvService.getMyCv(userId, input.cv_id);
      if (cv.deleted_at) {
        throw AppError.notFound('CV tidak ditemukan');
      }
      if (cv.parse_status !== 'success') {
        throw AppError.validation('CV belum berhasil diproses', [
          {
            field: 'cv_id',
            code: 'CV_NOT_READY',
            message: 'CV harus berstatus success',
          },
        ]);
      }
      const job = await deps.jobsService.getPublicJob(input.job_id);
      if (job.status !== 'open') {
        throw AppError.conflict('Lowongan tidak berstatus open');
      }
    },

    async authorizeSendEvidenceRequest(userId, input) {
      const request = await deps.claimsService.getEvidenceRequestForOwner(
        userId,
        input.evidence_request_id,
      );
      if (request.status !== 'draft') {
        throw AppError.conflict('Permintaan bukti sudah tidak berstatus draft');
      }
    },
  };
}
