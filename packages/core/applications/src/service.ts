import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { enqueueMatchTrigger } from '@bridge/core/matching';
import {
  applyDraftChanges,
  buildAutofillDraft,
  collectHeldClaimIds,
  normalizeDraftContent,
  normalizeDraftDiff,
} from './autofill.js';
import type {
  CoverLetterRequest,
  DraftUpdateRequest,
  SubmitApplicationRequest,
  UpdateApplicationStatusRequest,
} from './schemas.js';
import {
  ALLOWED_STATUS_TRANSITIONS,
  getFollowUpSuggestions,
  type ApplicantItemResponse,
  type ApplicantListResponse,
  type ApplicationActionContext,
  type ApplicationDetailResponse,
  type ApplicationDraftContent,
  type ApplicationDraftRecord,
  type ApplicationDraftResponse,
  type ApplicationHistoryResponse,
  type ApplicationListItemResponse,
  type ApplicationListRecord,
  type ApplicationListResponse,
  type ApplicationRecord,
  type ApplicationResponse,
  type ApplicationsRepository,
  type ApplicationsService,
  type ApplicationsServiceConfig,
  type ApplicationWithRelations,
  type CvClaimRecord,
  type CvClaimResponse,
  type DraftDiffEntry,
  type PaginationQuery,
  type SeekerIdentityRecord,
  type TaskAcceptedResponse,
} from './types.js';

function iso(value: Date): string {
  return value.toISOString();
}

function toApplicationResponse(record: ApplicationRecord): ApplicationResponse {
  return {
    id: record.id,
    job_id: record.jobId,
    seeker_id: record.seekerId,
    cv_id: record.cvId,
    cover_letter: record.coverLetter,
    expected_salary: record.expectedSalary ?? null,
    status: record.status,
    applied_at: iso(record.appliedAt),
  };
}

function toHistoryResponse(entry: {
  id: string;
  applicationId: string;
  status: ApplicationHistoryResponse['status'];
  changedBy: string | null;
  note: string | null;
  changedAt: Date;
}): ApplicationHistoryResponse {
  return {
    id: entry.id,
    application_id: entry.applicationId,
    status: entry.status,
    changed_by: entry.changedBy,
    note: entry.note,
    changed_at: iso(entry.changedAt),
  };
}

function toClaimResponse(claim: CvClaimRecord): CvClaimResponse {
  return {
    id: claim.id,
    cv_id: claim.cvId,
    claim_type: claim.claimType,
    claim_text: claim.claimText,
    status: claim.status,
    proof_url: claim.proofUrl,
    verified_at: claim.verifiedAt ? iso(claim.verifiedAt) : null,
    created_at: iso(claim.createdAt),
  };
}

function toDetailResponse(record: ApplicationWithRelations): ApplicationDetailResponse {
  const history = [...record.history].sort(
    (a, b) => a.changedAt.getTime() - b.changedAt.getTime() || a.id.localeCompare(b.id),
  );
  return {
    ...toApplicationResponse(record.application),
    history: history.map(toHistoryResponse),
    follow_up_suggestions: getFollowUpSuggestions(record.application.status),
  };
}

function toListApplicationItemResponse(record: ApplicationListRecord): ApplicationListItemResponse {
  const history = [...record.history].sort(
    (a, b) => b.changedAt.getTime() - a.changedAt.getTime() || b.id.localeCompare(a.id),
  );
  return {
    ...toApplicationResponse(record.application),
    job_title: record.jobTitle,
    company_name: record.companyName,
    location: record.location,
    cv_file_name: record.cvFileName,
    fit_score: record.fitScore,
    history: history.map(toHistoryResponse),
  };
}

function toDraftResponse(
  draft: ApplicationDraftRecord,
  claims: CvClaimRecord[],
): ApplicationDraftResponse {
  const content = normalizeDraftContent(draft.content);
  const diff = normalizeDraftDiff(draft.diff);
  const heldIds = collectHeldClaimIds(content);
  const claimMap = new Map(claims.map((claim) => [claim.id, claim]));
  const heldClaims = heldIds
    .map((id) => claimMap.get(id))
    .filter((claim): claim is CvClaimRecord => Boolean(claim))
    .map(toClaimResponse);
  return {
    id: draft.id,
    job_id: draft.jobId,
    seeker_id: draft.seekerId,
    cv_id: draft.cvId,
    content,
    diff,
    held_claims: heldClaims,
    status: draft.status,
    created_at: iso(draft.createdAt),
    approved_at: draft.approvedAt ? iso(draft.approvedAt) : null,
  };
}

function extractCoverLetter(content: ApplicationDraftContent): string | null {
  const field = content.cover_letter;
  if (!field || typeof field.value !== 'string') return null;
  const trimmed = field.value.trim();
  return trimmed.length > 0 ? field.value : null;
}

function normalizeCoverLetter(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? value : null;
}

function assertPagination(query: PaginationQuery): void {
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

export function createApplicationsService(
  config: ApplicationsServiceConfig,
): ApplicationsService {
  const repository: ApplicationsRepository = config.repository;
  const now = config.now ?? (() => new Date());
  const frontendUrl = (config.frontendUrl ?? 'http://localhost:5173').replace(/\/+$/, '');

  async function requireSeekerIdentity(userId: string): Promise<SeekerIdentityRecord> {
    const identity = await repository.findSeekerIdentityByUserId(userId);
    if (!identity) {
      throw AppError.notFound('Profil pencari kerja tidak ditemukan');
    }
    return identity;
  }

  async function requireOwnedJob(userId: string, jobId: string) {
    const job = await repository.findJobById(jobId);
    if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
    if (job.companyOwnerUserId !== userId) {
      throw AppError.forbidden('Anda tidak memiliki akses ke lowongan ini');
    }
    return job;
  }

  async function requireOwnedDraft(userId: string, draftId: string) {
    const draft = await repository.findApplicationDraftById(draftId);
    if (!draft) throw AppError.notFound('Draf lamaran tidak ditemukan');
    const identity = await repository.findSeekerIdentityByUserId(userId);
    if (!identity || draft.seekerId !== identity.seekerId) {
      throw AppError.forbidden('Draf lamaran bukan milik Anda');
    }
    return draft;
  }

  async function requireOwnedApplication(userId: string, applicationId: string) {
    const record = await repository.findApplicationById(applicationId);
    if (!record) throw AppError.notFound('Lamaran tidak ditemukan');
    const identity = await repository.findSeekerIdentityByUserId(userId);
    if (!identity || record.seeker.seekerId !== identity.seekerId) {
      throw AppError.forbidden('Lamaran bukan milik Anda');
    }
    return record;
  }

  return {
    async requestCoverLetter(
      userId: string,
      jobId: string,
      input: CoverLetterRequest,
      context: ApplicationActionContext = {},
    ): Promise<TaskAcceptedResponse> {
      const job = await repository.findJobById(jobId);
      if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
      if (job.status !== 'open') {
        throw AppError.validation('Lowongan tidak berstatus open', [
          {
            field: 'id',
            code: 'JOB_NOT_OPEN',
            message: 'Surat lamaran hanya dapat dibuat untuk lowongan open',
          },
        ]);
      }

      const identity = await requireSeekerIdentity(userId);
      let cvId = input?.cv_id ?? null;
      if (cvId) {
        const cv = await repository.findCvById(cvId);
        if (!cv || cv.deletedAt) throw AppError.notFound('CV tidak ditemukan');
        if (cv.seekerId !== identity.seekerId) {
          throw AppError.forbidden('CV bukan milik Anda');
        }
      } else {
        const cvs = (await repository.listCvsBySeekerId(identity.seekerId)).filter(
          (item) => !item.deletedAt,
        );
        if (cvs.length === 0) {
          throw AppError.validation('CV belum tersedia untuk membuat surat lamaran', [
            {
              field: 'cv_id',
              code: 'CV_NOT_AVAILABLE',
              message: 'Unggah atau setujui CV terlebih dahulu',
            },
          ]);
        }
        const preferred =
          cvs.find((item) => item.parseStatus === 'success') ?? cvs[0]!;
        cvId = preferred.id;
      }

      if (!config.taskQueue) {
        throw AppError.internal('Antrean tugas tidak tersedia untuk membuat surat lamaran');
      }

      const requestId = context.requestId?.trim() || 'cover-letter';
      let enqueued;
      try {
        enqueued = await config.taskQueue.enqueue({
          name: 'draft_cover_letter',
          payload: {
            jobId: job.id,
            cvId,
            seekerId: identity.seekerId,
          },
          userId,
          role: context.role ?? 'seeker',
          requestId,
          idempotencyKey: `draft_cover_letter:${job.id}:${identity.seekerId}:${cvId}:${requestId}`,
        });
      } catch (error) {
        throw AppError.internal('Gagal menjadwalkan pembuatan surat lamaran');
      }
      return { task_id: enqueued.taskId };
    },

    async createDraft(userId, jobId, input) {
      const job = await repository.findJobById(jobId);
      if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
      if (job.status !== 'open') {
        throw new AppError('CONFLICT', 'Lowongan tidak berstatus open', {
          status: 409,
          details: [
            { field: 'id', code: 'JOB_NOT_OPEN', message: 'Lowongan tidak dapat dilamar' },
          ],
        });
      }

      const identity = await requireSeekerIdentity(userId);
      const profile = await repository.findSeekerProfileById(identity.seekerId);
      if (!profile) throw AppError.notFound('Profil pencari kerja tidak ditemukan');

      const cv = await repository.findCvById(input.cv_id);
      if (!cv || cv.deletedAt) throw AppError.notFound('CV tidak ditemukan');
      if (cv.seekerId !== identity.seekerId) {
        throw AppError.forbidden('CV bukan milik Anda');
      }
      if (cv.parseStatus !== 'success') {
        throw AppError.validation('CV belum berhasil diproses', [
          {
            field: 'cv_id',
            code: 'CV_NOT_READY',
            message: 'Draf autofill membutuhkan CV berstatus success',
          },
        ]);
      }

      const existing = await repository.findApplicationByJobAndSeeker(job.id, identity.seekerId);
      if (existing) {
        throw new AppError('CONFLICT', 'Anda sudah pernah melamar ke lowongan ini', {
          status: 409,
          details: [
            {
              field: 'job_id',
              code: 'DUPLICATE_APPLICATION',
              message: 'Lamaran untuk lowongan ini sudah ada',
            },
          ],
        });
      }

      const claims = await repository.listCvClaimsByCvId(cv.id);
      const { content, diff } = buildAutofillDraft(profile, identity, cv, claims);
      const draft = await repository.createApplicationDraft({
        jobId: job.id,
        seekerId: identity.seekerId,
        cvId: cv.id,
        content,
        diff,
        createdAt: now(),
      });
      return toDraftResponse(draft, claims);
    },

    async updateDraft(userId, draftId, input: DraftUpdateRequest) {
      const draft = await requireOwnedDraft(userId, draftId);
      const claims = await repository.listCvClaimsByCvId(draft.cvId);
      const result = applyDraftChanges(draft, input, claims);

      let status = draft.status;
      let approvedAt = draft.approvedAt;
      if (input.status_action === 'discard') {
        status = 'discarded';
        approvedAt = null;
      } else if (input.status_action === 'approve') {
        status = 'approved';
        approvedAt =
          draft.status === 'approved' && draft.approvedAt && !result.changed
            ? draft.approvedAt
            : now();
      } else if (result.changed && draft.status === 'approved') {
        // FR-AFL-05 / AC-24: perubahan isi setelah approval membatalkan approval.
        status = 'pending_review';
        approvedAt = null;
      } else if (result.changed && draft.status === 'discarded') {
        status = 'pending_review';
        approvedAt = null;
      }

      const updated = await repository.updateApplicationDraft(draft.id, {
        content: result.content,
        diff: result.diff,
        status,
        approvedAt,
      });
      return toDraftResponse(updated, claims);
    },

    async submitApplication(userId, jobId, input: SubmitApplicationRequest, context = {}) {
      const identity = await requireSeekerIdentity(userId);
      const job = await repository.findJobById(jobId);
      if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
      if (job.status !== 'open') {
        throw new AppError('CONFLICT', 'Lowongan tidak berstatus open', {
          status: 409,
          details: [
            { field: 'id', code: 'JOB_NOT_OPEN', message: 'Lowongan tidak dapat dilamar' },
          ],
        });
      }

      const cv = await repository.findCvById(input.cv_id);
      if (!cv || cv.deletedAt) throw AppError.notFound('CV tidak ditemukan');
      if (cv.seekerId !== identity.seekerId) {
        throw AppError.forbidden('CV bukan milik Anda');
      }
      if (cv.parseStatus !== 'success') {
        throw AppError.validation('CV belum berhasil diproses', [
          {
            field: 'cv_id',
            code: 'CV_NOT_READY',
            message: 'Lamaran membutuhkan CV berstatus success',
          },
        ]);
      }

      if (!input.confirmed) {
        throw AppError.validation('Persetujuan pengiriman lamaran wajib diberikan', [
          { field: 'confirmed', code: 'required', message: 'confirmed harus true' },
        ]);
      }

      const existing = await repository.findApplicationByJobAndSeeker(job.id, identity.seekerId);
      if (existing) {
        throw new AppError('CONFLICT', 'Anda sudah pernah melamar ke lowongan ini', {
          status: 409,
          details: [
            {
              field: 'job_id',
              code: 'DUPLICATE_APPLICATION',
              message: 'Hanya satu lamaran diperbolehkan per lowongan',
            },
          ],
        });
      }

      let coverLetter = normalizeCoverLetter(input.cover_letter);
      let draftId: string | null = null;
      if (input.draft_id) {
        const draft = await repository.findApplicationDraftById(input.draft_id);
        if (!draft) throw AppError.notFound('Draf lamaran tidak ditemukan');
        if (draft.seekerId !== identity.seekerId) {
          throw AppError.forbidden('Draf lamaran bukan milik Anda');
        }
        if (draft.jobId !== job.id) {
          throw AppError.validation('Draf lamaran tidak sesuai dengan lowongan', [
            { field: 'draft_id', code: 'DRAFT_MISMATCH', message: 'draft_id bukan untuk lowongan ini' },
          ]);
        }
        if (draft.cvId !== cv.id) {
          throw AppError.validation('Draf lamaran tidak sesuai dengan CV', [
            { field: 'draft_id', code: 'DRAFT_CV_MISMATCH', message: 'draft_id dibuat dengan CV berbeda' },
          ]);
        }
        if (draft.status !== 'approved' || !draft.approvedAt) {
          throw new AppError('DRAFT_NOT_APPROVED', 'Draf lamaran belum disetujui', {
            status: 422,
            details: [
              {
                field: 'draft_id',
                code: 'DRAFT_NOT_APPROVED',
                message: 'Setujui draf sebelum mengirim lamaran',
              },
            ],
          });
        }
        const heldIds = collectHeldClaimIds(normalizeDraftContent(draft.content));
        if (heldIds.length > 0) {
          throw AppError.validation('Masih ada klaim belum terverifikasi yang ditahan pada draf', [
            {
              field: 'draft_id',
              code: 'HELD_CLAIMS_PRESENT',
              message: 'Lepas atau tolak klaim yang ditahan sebelum mengirim lamaran',
            },
          ]);
        }
        if (input.cover_letter === undefined) {
          coverLetter = extractCoverLetter(normalizeDraftContent(draft.content));
        }
        draftId = draft.id;
      }

      const appliedAt = now();
      const application = await repository.createApplicationWithHistory({
        jobId: job.id,
        seekerId: identity.seekerId,
        cvId: cv.id,
        coverLetter,
        expectedSalary: input.expected_salary ?? null,
        appliedAt,
      });

      if (config.audit) {
        await config.audit.record({
          userId,
          action: AUDIT_ACTIONS.APPLICATION_SUBMITTED,
          entity: 'applications',
          entityId: application.id,
          metadata: {
            application_id: application.id,
            job_id: job.id,
            cv_id: cv.id,
            has_attachment: coverLetter !== null,
            ...(draftId ? { draft_id: draftId } : {}),
          },
        });
      }

      if (config.notifier) {
        try {
          await config.notifier.applicationSubmitted({
            userId: identity.userId,
            applicationId: application.id,
            jobId: job.id,
            companyId: job.companyId,
            seekerName: identity.fullName,
            jobTitle: job.title,
            companyName: job.companyName,
            status: 'submitted',
            ...(context.requestId ? { requestId: context.requestId } : {}),
            recipientEmail: identity.email,
            recipientName: identity.fullName,
            idempotencyKey: `application.submitted:${application.id}:${identity.email}`,
            applicationUrl: `${frontendUrl}/seeker/applications`,
          });
        } catch {
          // Notifikasi tidak boleh menggagalkan lamaran yang sudah tersimpan.
        }
      }

      if (config.taskQueue) {
        try {
          await enqueueMatchTrigger(
            config.taskQueue,
            {
              trigger: 'application_created',
              jobId: job.id,
              seekerId: identity.seekerId,
            },
            {
              userId,
              role: context.role ?? 'seeker',
              requestId: context.requestId?.trim() || 'application-submitted',
            },
          );
        } catch {
          // Sinyal matching best-effort; lamaran tetap tersimpan.
        }
      }

      return toApplicationResponse(application);
    },

    async listMyApplications(userId, query): Promise<ApplicationListResponse> {
      assertPagination(query);
      const identity = await repository.findSeekerIdentityByUserId(userId);
      if (!identity) {
        return { data: [], meta: { page: query.page, limit: query.limit, total: 0 } };
      }
      const result = await repository.listApplicationsBySeeker(identity.seekerId, query);
      return {
        data: result.data.map(toListApplicationItemResponse),
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async getMyApplicationDetail(userId, applicationId) {
      const record = await requireOwnedApplication(userId, applicationId);
      return toDetailResponse(record);
    },

    async listJobApplicants(userId, jobId, query): Promise<ApplicantListResponse> {
      assertPagination(query);
      const job = await requireOwnedJob(userId, jobId);
      const result = await repository.listJobApplicants(job.id, query);
      const data: ApplicantItemResponse[] = [];
      for (const applicant of result.data) {
        let cvSignedUrl: string | null = null;
        let cvUrlExpiresAt: string | null = null;
        if (applicant.cvFileKey && config.signCvFile) {
          try {
            const signed = await config.signCvFile(applicant.cvFileKey);
            if (signed) {
              cvSignedUrl = signed.url;
              cvUrlExpiresAt = signed.expires_at;
            }
          } catch {
            cvSignedUrl = null;
            cvUrlExpiresAt = null;
          }
        }
        data.push({
          application: toApplicationResponse(applicant.application),
          seeker_summary: {
            id: applicant.seeker.id,
            full_name: applicant.seeker.fullName,
            headline: applicant.seeker.headline,
            location: applicant.seeker.location,
            preferred_job_type: applicant.seeker.preferredJobType,
            expected_salary: applicant.seeker.expectedSalary,
          },
          match_result: applicant.matchResult
            ? {
                job_id: applicant.matchResult.jobId,
                seeker_id: applicant.matchResult.seekerId,
                total_score: applicant.matchResult.totalScore,
                coverage: applicant.matchResult.coverage,
                mandatory_status: applicant.matchResult.mandatoryStatus,
                summary: applicant.matchResult.summary,
                model_version: applicant.matchResult.modelVersion,
                computed_at: iso(applicant.matchResult.computedAt),
              }
            : null,
          claims: applicant.claims.map(toClaimResponse),
          cv_signed_url: cvSignedUrl,
          cv_url_expires_at: cvUrlExpiresAt,
        });
      }
      return {
        data,
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async updateApplicationStatus(
      userId: string,
      applicationId: string,
      input: UpdateApplicationStatusRequest,
      context: ApplicationActionContext = {},
    ): Promise<ApplicationDetailResponse> {
      const current = await repository.findApplicationById(applicationId);
      if (!current) throw AppError.notFound('Lamaran tidak ditemukan');
      if (current.job.companyOwnerUserId !== userId) {
        throw AppError.forbidden('Hanya HR pemilik lowongan yang dapat mengubah status lamaran');
      }

      const fromStatus = current.application.status;
      const toStatus = input.status;
      const allowed = ALLOWED_STATUS_TRANSITIONS[fromStatus] ?? [];
      if (!allowed.includes(toStatus)) {
        throw new AppError('INVALID_STATUS_TRANSITION', 'Perpindahan status lamaran tidak valid', {
          status: 422,
          details: [
            {
              field: 'status',
              code: 'INVALID_STATUS_TRANSITION',
              message: `Tidak dapat mengubah status dari ${fromStatus} ke ${toStatus}`,
            },
          ],
        });
      }

      const note = input.note?.trim() ? input.note.trim() : null;
      const changedAt = now();
      const updated = await repository.updateApplicationStatus({
        applicationId,
        status: toStatus,
        changedBy: userId,
        note,
        changedAt,
      });
      const latestHistory = [...updated.history]
        .filter(
          (entry) =>
            entry.changedBy === userId &&
            entry.status === toStatus &&
            entry.note === note &&
            entry.changedAt.getTime() === changedAt.getTime(),
        )
        .sort(
          (a, b) => a.changedAt.getTime() - b.changedAt.getTime() || a.id.localeCompare(b.id),
        )
        .at(-1);

      if (config.audit) {
        await config.audit.record({
          userId,
          action: AUDIT_ACTIONS.APPLICATION_STATUS_CHANGED,
          entity: 'applications',
          entityId: applicationId,
          metadata: {
            application_id: applicationId,
            job_id: updated.job.id,
            status_from: fromStatus,
            status_to: toStatus,
          },
        });
      }

      if (config.notifier) {
        try {
          await config.notifier.applicationStatusChanged({
            userId: updated.seeker.userId,
            applicationId,
            jobId: updated.job.id,
            seekerName: updated.seeker.fullName,
            jobTitle: updated.job.title,
            companyName: updated.job.companyName,
            previousStatus: fromStatus,
            newStatus: toStatus,
            ...(note ? { note } : {}),
            ...(context.requestId ? { requestId: context.requestId } : {}),
            recipientEmail: updated.seeker.email,
            recipientName: updated.seeker.fullName,
            idempotencyKey: `application.status_changed:${applicationId}:${latestHistory?.id ?? changedAt.getTime()}:${updated.seeker.email}`,
            applicationUrl: `${frontendUrl}/seeker/applications`,
          });
        } catch {
          // Notifikasi tidak boleh menggagalkan perubahan status yang tersimpan.
        }
      }

      return toDetailResponse(updated);
    },
  };
}
