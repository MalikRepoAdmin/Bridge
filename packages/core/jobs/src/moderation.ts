import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import type {
  JobCriterionResponse,
  JobCriterionRecord,
  JobRecord,
  JobResponse,
  JobSkillRecord,
  JobSkillResponse,
} from './types.js';

export interface JobModerationJobRecord extends JobRecord {
  companyOwnerEmail?: string | null;
}

export interface ReportedJobsQuery {
  page: number;
  limit: number;
}

export interface JobModerationRepository {
  findJobById(id: string): Promise<JobModerationJobRecord | null>;
  /** Ubah status menjadi closed (kecuali sudah closed); null bila job tidak ditemukan/sudah closed. */
  closeJobForModeration(
    id: string,
    closedAt: Date,
  ): Promise<JobModerationJobRecord | null>;
  /** User ID pelamar dengan status lamaran aktif (submitted/screening/interview). */
  listActiveApplicantUserIds(jobId: string): Promise<string[]>;
  /** Antrean lowongan perlu ditinjau (risiko tinggi terbaru pada lowongan open). */
  listReportedJobs(
    query: ReportedJobsQuery,
  ): Promise<{ data: JobModerationJobRecord[]; total: number }>;
}

export interface JobModerationNotifier {
  adminJobClosed(input: {
    userId: string;
    jobId: string;
    jobTitle: string;
    reason: string;
    audience: 'company' | 'applicant';
    recipientEmail?: string;
    recipientName?: string;
    companyName?: string;
    dashboardUrl?: string;
    requestId?: string;
  }): Promise<void>;
}

export interface JobModerationServiceConfig {
  audit: AuditRecorder;
  notifier?: JobModerationNotifier;
  now?: () => Date;
}

export interface JobModerationContext {
  requestId?: string;
}

export interface JobModerationService {
  adminCloseJob(
    adminUserId: string,
    jobId: string,
    input: { reason: string },
    context?: JobModerationContext,
  ): Promise<JobResponse>;
  listReportedJobs(query: ReportedJobsQuery): Promise<{
    data: JobResponse[];
    meta: { page: number; limit: number; total: number };
  }>;
}

function toJobSkillResponse(record: JobSkillRecord): JobSkillResponse {
  return {
    skill_id: record.skillId,
    name: record.name,
    is_required: record.isRequired,
    min_level: record.minLevel,
  };
}

function toJobCriterionResponse(record: JobCriterionRecord): JobCriterionResponse {
  return {
    id: record.id,
    type: record.type,
    description: record.description,
    weight: record.weight,
    is_mandatory: record.isMandatory,
  };
}

function toJobResponse(record: JobRecord): JobResponse {
  const skills = [...record.skills].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, 'id');
    if (byName !== 0) return byName;
    return a.skillId.localeCompare(b.skillId);
  });
  return {
    id: record.id,
    company_id: record.companyId,
    company_name: record.companyName,
    company_verified: record.companyVerificationStatus === 'verified',
    company_logo_url: record.companyLogoUrl ?? null,
    title: record.title,
    responsibilities: record.responsibilities,
    qualifications: record.qualifications,
    location: record.location,
    is_remote: record.isRemote,
    job_type: record.jobType,
    salary_min: record.salaryMin,
    salary_max: record.salaryMax,
    status: record.status,
    published_at: record.publishedAt ? record.publishedAt.toISOString() : null,
    skills: skills.map(toJobSkillResponse),
    criteria: record.criteria.map(toJobCriterionResponse),
    created_at: record.createdAt.toISOString(),
    updated_at: record.updatedAt.toISOString(),
  };
}

/**
 * Moderasi manual lowongan oleh admin (T-ADM-03, TRD-09 §3.2).
 * Menutup lowongan tanpa mengubah status lamaran pelamar; alasan dicatat di
 * metadata audit dan notifikasi in-app dikirim ke perusahaan & pelamar aktif.
 */
export function createJobModerationService(
  repository: JobModerationRepository,
  config: JobModerationServiceConfig,
): JobModerationService {
  const now = config.now ?? (() => new Date());

  return {
    async adminCloseJob(adminUserId, jobId, input, context = {}) {
      const reason = input.reason.trim();
      if (reason.length === 0) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'reason', code: 'too_small', message: 'Alasan wajib diisi' },
        ]);
      }

      const existing = await repository.findJobById(jobId);
      if (!existing) {
        throw AppError.notFound('Lowongan tidak ditemukan');
      }
      if (existing.status === 'closed') {
        throw AppError.conflict('Lowongan sudah ditutup');
      }

      const updated = await repository.closeJobForModeration(jobId, now());
      if (!updated) {
        throw AppError.conflict('Lowongan sudah ditutup');
      }

      await config.audit.record({
        userId: adminUserId,
        action: AUDIT_ACTIONS.ADMIN_JOB_CLOSED,
        entity: 'jobs',
        entityId: jobId,
        metadata: {
          reason,
          status_from: existing.status,
          status_to: 'closed',
        },
      });

      if (config.notifier) {
        const requestId = context.requestId?.trim() || undefined;
        let activeApplicantIds: string[] = [];
        try {
          activeApplicantIds = await repository.listActiveApplicantUserIds(jobId);
        } catch {
          activeApplicantIds = [];
        }

        try {
          await config.notifier.adminJobClosed({
            userId: updated.companyOwnerUserId,
            jobId,
            jobTitle: updated.title,
            reason,
            audience: 'company',
            ...(updated.companyOwnerEmail
              ? { recipientEmail: updated.companyOwnerEmail }
              : {}),
            ...(requestId ? { requestId } : {}),
          });
        } catch {
          // Kegagalan notifikasi tidak boleh menggagalkan penutupan.
        }

        for (const userId of activeApplicantIds) {
          try {
            await config.notifier.adminJobClosed({
              userId,
              jobId,
              jobTitle: updated.title,
              reason,
              audience: 'applicant',
              ...(requestId ? { requestId } : {}),
            });
          } catch {
            // Lanjutkan pelamar lain.
          }
        }
      }

      return toJobResponse(updated);
    },

    async listReportedJobs(query) {
      const result = await repository.listReportedJobs({
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toJobResponse),
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    },
  };
}
