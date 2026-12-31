import { createHash, randomBytes } from 'node:crypto';
import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { isSafeHttpsProofUrl } from './schemas.js';
import type {
  ClaimRecord,
  ClaimResponse,
  ClaimWithOwner,
  ClaimsService,
  ClaimsServiceConfig,
  EvidenceRequestDetail,
  EvidenceRequestRecord,
  EvidenceRequestResponse,
  EvidenceRespondInput,
} from './types.js';

export const EVIDENCE_TOKEN_TTL_MS = 7 * 86_400_000;

function iso(value: Date): string {
  return value.toISOString();
}

function isoOrNull(value: Date | null): string | null {
  return value ? iso(value) : null;
}

export function hashEvidenceToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function toClaimResponse(record: ClaimRecord): ClaimResponse {
  return {
    id: record.id,
    cv_id: record.cvId,
    claim_type: record.claimType,
    claim_text: record.claimText,
    source_quote: record.sourceQuote,
    status: record.status,
    proof_url: record.proofUrl,
    verified_at: isoOrNull(record.verifiedAt),
    created_at: iso(record.createdAt),
  };
}

function toEvidenceRequestResponse(record: EvidenceRequestRecord): EvidenceRequestResponse {
  return {
    id: record.id,
    claim_id: record.claimId,
    reference_name: record.referenceName,
    reference_email: record.referenceEmail,
    message: record.message,
    status: record.status,
    expires_at: isoOrNull(record.expiresAt),
    sent_at: isoOrNull(record.sentAt),
    responded_at: isoOrNull(record.respondedAt),
    response: record.response,
  };
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function evidenceGoneError(): AppError {
  return new AppError('GONE', 'Tautan permintaan bukti sudah dipakai atau kedaluwarsa', {
    status: 410,
    details: [
      {
        field: 'token',
        code: 'EVIDENCE_LINK_GONE',
        message: 'Tautan sekali pakai tidak lagi dapat digunakan',
      },
    ],
  });
}

/**
 * Layanan domain Claim Guard (TRD-11):
 * - klaim baru selalu UNVERIFIED_CLAIM; tautan bukti → PROOF_LINK;
 * - permintaan bukti dibuat sebagai draft (belum ada email), lalu setelah
 *   persetujuan token acak 32 byte dibuat (hanya hash disimpan) dan job
 *   `send_evidence_request` dijadwalkan;
 * - jawaban referensi tidak pernah otomatis menjadi VERIFIED_CREDENTIAL.
 */
export function createClaimsService(config: ClaimsServiceConfig): ClaimsService {
  const repository = config.repository;
  const now = config.now ?? (() => new Date());

  async function requireOwnedClaim(
    userId: string,
    claimId: string,
  ): Promise<ClaimWithOwner> {
    const claim = await repository.findClaimWithOwner(claimId);
    if (!claim) throw AppError.notFound('Klaim CV tidak ditemukan');
    if (claim.seekerUserId !== userId) {
      throw AppError.forbidden('Anda tidak memiliki akses ke klaim ini');
    }
    return claim;
  }

  async function requireOwnedEvidenceRequest(
    userId: string,
    evidenceRequestId: string,
  ): Promise<EvidenceRequestDetail> {
    const request = await repository.findEvidenceRequestById(evidenceRequestId);
    if (!request) throw AppError.notFound('Permintaan bukti tidak ditemukan');
    if (request.seekerUserId !== userId) {
      throw AppError.forbidden('Anda tidak memiliki akses ke permintaan bukti ini');
    }
    return request;
  }

  return {
    async listCvClaims(userId, role, cvId) {
      const cv = await repository.findCvAccess(cvId);
      if (!cv) throw AppError.notFound('CV tidak ditemukan');

      if (role === 'seeker') {
        if (cv.seekerUserId !== userId) {
          throw AppError.forbidden('Anda tidak memiliki akses ke CV ini');
        }
      } else if (role === 'employer') {
        const allowed = await repository.hasHrAccessToCv(userId, cvId);
        if (!allowed) {
          throw AppError.forbidden('Anda tidak memiliki akses ke CV ini');
        }
      } else {
        throw AppError.forbidden('Anda tidak memiliki akses ke CV ini');
      }

      const claims = await repository.listClaimsByCvId(cvId);
      return { data: claims.map(toClaimResponse) };
    },

    async updateClaimProof(userId, claimId, input) {
      const proofUrl = input.proof_url.trim();
      if (!isSafeHttpsProofUrl(proofUrl)) {
        throw AppError.validation('Validasi input gagal', [
          {
            field: 'proof_url',
            code: 'invalid_url',
            message: 'proof_url harus berupa URL https yang valid tanpa kredensial',
          },
        ]);
      }

      const claim = await requireOwnedClaim(userId, claimId);
      const statusFrom = claim.status;
      const statusTo =
        statusFrom === 'VERIFIED_CREDENTIAL' ? 'VERIFIED_CREDENTIAL' : 'PROOF_LINK';

      const updated = await repository.updateClaimProof(claimId, {
        proofUrl,
        status: statusTo,
      });

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.CLAIM_PROOF_ADDED,
        entity: 'cv_claims',
        entityId: claimId,
        metadata: {
          claim_id: claimId,
          cv_id: claim.cvId,
          status_from: statusFrom,
          status_to: statusTo,
        },
      });

      return toClaimResponse(updated);
    },

    async createEvidenceRequest(userId, claimId, input) {
      const claim = await requireOwnedClaim(userId, claimId);
      const created = await repository.createEvidenceRequest({
        claimId: claim.id,
        referenceName: input.reference_name.trim(),
        referenceEmail: input.reference_email.trim(),
        message: normalizeOptionalText(input.message),
      });
      return toEvidenceRequestResponse(created);
    },

    async getEvidenceRequestForOwner(userId, evidenceRequestId) {
      const request = await requireOwnedEvidenceRequest(userId, evidenceRequestId);
      return toEvidenceRequestResponse(request);
    },

    async approveEvidenceRequest(userId, evidenceRequestId, context = {}) {
      const request = await requireOwnedEvidenceRequest(userId, evidenceRequestId);
      if (request.status !== 'draft') {
        throw AppError.conflict(
          'Permintaan bukti sudah diproses atau tidak berstatus draft',
        );
      }

      const currentTime = now();
      const token = randomBytes(32).toString('base64url');
      const tokenHash = hashEvidenceToken(token);
      const expiresAt = new Date(currentTime.getTime() + EVIDENCE_TOKEN_TTL_MS);

      const approved = await repository.approveEvidenceRequest(request.id, {
        tokenHash,
        expiresAt,
        sentAt: currentTime,
      });
      if (!approved) {
        throw AppError.conflict('Permintaan bukti sudah diproses');
      }

      let enqueued;
      try {
        enqueued = await config.taskQueue.enqueue({
          name: 'send_evidence_request',
          payload: {
            evidenceRequestId: request.id,
            claimId: request.claimId,
            seekerId: request.seekerId,
            token,
          },
          userId,
          role: context.role ?? 'seeker',
          requestId: context.requestId ?? 'unknown',
          idempotencyKey: `send_evidence_request:${request.id}:${tokenHash}`,
        });
      } catch {
        await repository
          .revertEvidenceRequestToDraft(request.id, tokenHash)
          .catch(() => undefined);
        throw AppError.internal('Gagal menjadwalkan pengiriman permintaan bukti');
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.CLAIM_EVIDENCE_REQUESTED,
        entity: 'cv_claims',
        entityId: request.claimId,
        metadata: {
          claim_id: request.claimId,
          evidence_request_id: request.id,
          status_from: 'draft',
          status_to: 'sent',
        },
      });

      if (config.notifier) {
        try {
          await config.notifier.claimEvidenceRequested({
            userId,
            evidenceRequestId: request.id,
            claimId: request.claimId,
            ...(context.requestId ? { requestId: context.requestId } : {}),
          });
        } catch {
          // Kegagalan notifikasi tidak boleh menggagalkan persetujuan bisnis.
        }
      }

      return { task_id: enqueued.taskId };
    },

    async getEvidenceByToken(token) {
      const tokenHash = hashEvidenceToken(token);
      const record = await repository.findEvidenceRequestPublicByTokenHash(tokenHash);
      if (!record) throw AppError.notFound('Permintaan bukti tidak ditemukan');

      if (
        record.status === 'responded' ||
        record.status === 'declined' ||
        record.status === 'expired'
      ) {
        throw evidenceGoneError();
      }

      const currentTime = now();
      if (record.expiresAt && record.expiresAt.getTime() <= currentTime.getTime()) {
        if (record.status === 'sent') {
          await repository.markEvidenceRequestExpired(record.id);
        }
        throw evidenceGoneError();
      }

      if (record.status !== 'sent') {
        throw evidenceGoneError();
      }

      return {
        requester_name: record.seekerName.trim() || 'Pelamar Bridge',
        message: record.claimText,
        status: record.status,
        expires_at: isoOrNull(record.expiresAt),
      };
    },

    async respondEvidenceByToken(token, input: EvidenceRespondInput, context = {}) {
      if (input.decision !== 'respond' && input.decision !== 'decline') {
        throw AppError.validation('Validasi input gagal', [
          {
            field: 'decision',
            code: 'invalid_value',
            message: "decision harus 'respond' atau 'decline'",
          },
        ]);
      }

      const tokenHash = hashEvidenceToken(token);
      const record = await repository.findEvidenceRequestPublicByTokenHash(tokenHash);
      if (!record) throw AppError.notFound('Permintaan bukti tidak ditemukan');

      if (
        record.status === 'responded' ||
        record.status === 'declined' ||
        record.status === 'expired'
      ) {
        throw evidenceGoneError();
      }

      const currentTime = now();
      if (record.expiresAt && record.expiresAt.getTime() <= currentTime.getTime()) {
        if (record.status === 'sent') {
          await repository.markEvidenceRequestExpired(record.id);
        }
        throw evidenceGoneError();
      }
      if (record.status !== 'sent') {
        throw evidenceGoneError();
      }

      const note = normalizeOptionalText(input.note);
      const evidenceText = normalizeOptionalText(input.evidence_text);
      const status = input.decision === 'respond' ? 'responded' : 'declined';
      const response: Record<string, unknown> = {
        decision: input.decision,
        answer: input.decision,
        note,
        evidence_text: evidenceText,
      };

      const updated = await repository.respondEvidenceRequest(record.id, {
        status,
        respondedAt: currentTime,
        response,
      });
      if (!updated) throw evidenceGoneError();

      if (
        status === 'responded' &&
        evidenceText !== null &&
        record.claimStatus !== 'VERIFIED_CREDENTIAL' &&
        record.claimStatus !== 'PROOF_LINK'
      ) {
        await repository.updateClaimStatus(record.claimId, 'PROOF_LINK');
        await config.audit.record({
          userId: null,
          action: AUDIT_ACTIONS.CLAIM_STATUS_CHANGED,
          entity: 'cv_claims',
          entityId: record.claimId,
          metadata: {
            claim_id: record.claimId,
            evidence_request_id: record.id,
            status_from: record.claimStatus,
            status_to: 'PROOF_LINK',
            source: 'evidence_response',
            ...(context.requestId ? { request_id: context.requestId } : {}),
          },
        });
      }

      return {
        status,
        responded_at: iso(currentTime),
      };
    },
  };
}
