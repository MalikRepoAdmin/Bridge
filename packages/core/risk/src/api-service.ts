import { AppError } from '@bridge/shared';
import type { AuditRecorder } from '@bridge/core/audit';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { RISK_DISCLAIMER } from '../config/risk-signals.js';
import type {
  RiskAssessmentListQuery,
  RiskAssessmentListResponse,
  RiskAssessmentRecord,
  RiskAssessmentResponse,
  RiskClarificationRecord,
  RiskClarificationRequest,
  RiskClarificationResponse,
  RiskRepository,
  RiskReviewRequest,
} from './api-types.js';

export interface RiskModerationServiceConfig {
  repository: RiskRepository;
  audit: AuditRecorder;
  now?: () => Date;
}

export interface RiskModerationService {
  getPublicJobRisk(jobId: string): Promise<RiskAssessmentResponse>;
  listAdminRiskAssessments(
    query: RiskAssessmentListQuery,
  ): Promise<RiskAssessmentListResponse>;
  createJobRiskClarification(
    userId: string,
    jobId: string,
    input: RiskClarificationRequest,
  ): Promise<RiskClarificationResponse>;
  reviewJobRisk(
    userId: string,
    jobId: string,
    input?: RiskReviewRequest,
  ): Promise<RiskAssessmentResponse>;
}

function toClarificationResponse(
  record: RiskClarificationRecord,
): RiskClarificationResponse {
  return {
    id: record.id,
    job_id: record.jobId,
    company_id: record.companyId,
    message: record.message,
    created_at: record.createdAt.toISOString(),
  };
}

function toAssessmentResponse(record: RiskAssessmentRecord): RiskAssessmentResponse {
  return {
    id: record.id,
    job_id: record.jobId,
    risk_score: record.riskScore,
    risk_level: record.riskLevel,
    signals: record.signals,
    computed_at: record.computedAt.toISOString(),
    disclaimer: RISK_DISCLAIMER,
    clarification: record.clarification
      ? toClarificationResponse(record.clarification)
      : null,
  };
}

/**
 * Layanan API Ghost-Job Risk (T-GJR-04, TRD-10 §5):
 * - assessment publik hanya untuk lowongan open (draft/closed → 404);
 * - antrean admin untuk assessment terbaru per lowongan;
 * - klarifikasi perusahaan pemilik lowongan;
 * - tinjauan admin dicatat di audit_logs (tidak menutup lowongan otomatis).
 */
export function createRiskModerationService(
  config: RiskModerationServiceConfig,
): RiskModerationService {
  const repository = config.repository;
  const now = config.now ?? (() => new Date());

  return {
    async getPublicJobRisk(jobId) {
      const job = await repository.findJobForRisk(jobId);
      if (!job || job.status !== 'open') {
        throw AppError.notFound('Lowongan tidak ditemukan');
      }
      const assessment = await repository.findLatestAssessmentForJob(jobId);
      if (!assessment) {
        throw AppError.notFound('Assessment risiko belum tersedia');
      }
      return toAssessmentResponse(assessment);
    },

    async listAdminRiskAssessments(query) {
      const result = await repository.listLatestAssessments({
        ...(query.level ? { level: query.level } : {}),
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toAssessmentResponse),
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    },

    async createJobRiskClarification(userId, jobId, input) {
      const job = await repository.findJobForRisk(jobId);
      if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
      if (job.companyOwnerUserId !== userId) {
        throw AppError.forbidden('Anda tidak memiliki akses ke lowongan ini');
      }

      const message = input.message.trim();
      if (message.length === 0) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'message', code: 'too_small', message: 'message wajib diisi' },
        ]);
      }

      const created = await repository.createClarification({
        jobId: job.id,
        companyId: job.companyId,
        message,
        createdAt: now(),
      });

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.RISK_CLARIFICATION_ADDED,
        entity: 'risk_clarifications',
        entityId: created.id,
        metadata: {
          clarification_id: created.id,
          job_id: job.id,
          company_id: job.companyId,
        },
      });

      return toClarificationResponse(created);
    },

    async reviewJobRisk(userId, jobId, input) {
      const job = await repository.findJobForRisk(jobId);
      if (!job) throw AppError.notFound('Lowongan tidak ditemukan');

      const assessment = await repository.findLatestAssessmentForJob(jobId);
      if (!assessment) {
        throw AppError.notFound('Assessment risiko belum tersedia');
      }

      const rawNote = typeof input?.note === 'string' ? input.note.trim() : '';
      const note = rawNote.length > 0 ? rawNote : null;

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.RISK_ASSESSMENT_REVIEWED,
        entity: 'job_risk_assessments',
        entityId: assessment.id,
        metadata: {
          job_id: jobId,
          risk_level: assessment.riskLevel,
          risk_score: assessment.riskScore,
          ...(note ? { note } : {}),
        },
      });

      return toAssessmentResponse(assessment);
    },
  };
}
