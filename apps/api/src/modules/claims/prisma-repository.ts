import { AppError } from '@bridge/shared';
import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  ClaimRecord,
  ClaimStatus,
  ClaimType,
  ClaimWithOwner,
  ClaimsRepository,
  CvAccessRecord,
  EvidencePublicRecord,
  EvidenceRequestDetail,
  EvidenceRequestRecord,
  EvidenceStatus,
} from '@bridge/core/claims';

function prismaErrorCode(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

const claimSelect = {
  id: true,
  cvId: true,
  claimType: true,
  claimText: true,
  sourceQuote: true,
  status: true,
  proofUrl: true,
  verifiedAt: true,
  createdAt: true,
} satisfies Prisma.CvClaimSelect;

type ClaimRow = Prisma.CvClaimGetPayload<{ select: typeof claimSelect }>;

const evidenceSelect = {
  id: true,
  claimId: true,
  referenceName: true,
  referenceEmail: true,
  message: true,
  status: true,
  tokenHash: true,
  expiresAt: true,
  sentAt: true,
  respondedAt: true,
  response: true,
} satisfies Prisma.EvidenceRequestSelect;

type EvidenceRow = Prisma.EvidenceRequestGetPayload<{ select: typeof evidenceSelect }>;

function toClaimRecord(row: ClaimRow): ClaimRecord {
  return {
    id: row.id,
    cvId: row.cvId,
    claimType: row.claimType as ClaimType,
    claimText: row.claimText,
    sourceQuote: row.sourceQuote,
    status: row.status as ClaimStatus,
    proofUrl: row.proofUrl,
    verifiedAt: row.verifiedAt,
    createdAt: row.createdAt,
  };
}

function toResponseObject(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function toEvidenceRequestRecord(row: EvidenceRow): EvidenceRequestRecord {
  return {
    id: row.id,
    claimId: row.claimId,
    referenceName: row.referenceName,
    referenceEmail: row.referenceEmail,
    message: row.message,
    status: row.status as EvidenceStatus,
    tokenHash: row.tokenHash,
    expiresAt: row.expiresAt,
    sentAt: row.sentAt,
    respondedAt: row.respondedAt,
    response: toResponseObject(row.response),
  };
}

/**
 * Adapter Prisma modul Claim Guard (TRD-11): cv_claims dan evidence_requests.
 * Token mentah tidak pernah dibaca/ditulis; hanya hash yang dipersist.
 */
export function createPrismaClaimsRepository(
  getPrisma: () => DatabaseClient,
): ClaimsRepository {
  return {
    async findCvAccess(cvId: string): Promise<CvAccessRecord | null> {
      const row = await getPrisma().cv.findUnique({
        where: { id: cvId },
        select: {
          id: true,
          seekerId: true,
          deletedAt: true,
          seeker: { select: { userId: true } },
        },
      });
      return row
        ? {
            id: row.id,
            seekerId: row.seekerId,
            seekerUserId: row.seeker.userId,
            deletedAt: row.deletedAt,
          }
        : null;
    },

    async hasHrAccessToCv(hrUserId: string, cvId: string): Promise<boolean> {
      const application = await getPrisma().application.findFirst({
        where: {
          cvId,
          job: {
            company: {
              ownerUserId: hrUserId,
            },
          },
        },
        select: { id: true },
      });
      return Boolean(application);
    },

    async listClaimsByCvId(cvId: string): Promise<ClaimRecord[]> {
      const rows = await getPrisma().cvClaim.findMany({
        where: { cvId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: claimSelect,
      });
      return rows.map(toClaimRecord);
    },

    async findClaimWithOwner(claimId: string): Promise<ClaimWithOwner | null> {
      const row = await getPrisma().cvClaim.findUnique({
        where: { id: claimId },
        select: {
          ...claimSelect,
          cv: {
            select: {
              seekerId: true,
              seeker: { select: { userId: true } },
            },
          },
        },
      });
      if (!row) return null;
      return {
        ...toClaimRecord(row),
        seekerId: row.cv.seekerId,
        seekerUserId: row.cv.seeker.userId,
      };
    },

    async updateClaimProof(
      claimId: string,
      input: { proofUrl: string; status: ClaimStatus },
    ): Promise<ClaimRecord> {
      try {
        const row = await getPrisma().cvClaim.update({
          where: { id: claimId },
          data: {
            proofUrl: input.proofUrl,
            status: input.status,
          },
          select: claimSelect,
        });
        return toClaimRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Klaim CV tidak ditemukan');
        }
        throw error;
      }
    },

    async updateClaimStatus(claimId: string, status: ClaimStatus): Promise<ClaimRecord> {
      try {
        const row = await getPrisma().cvClaim.update({
          where: { id: claimId },
          data: { status },
          select: claimSelect,
        });
        return toClaimRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Klaim CV tidak ditemukan');
        }
        throw error;
      }
    },

    async createEvidenceRequest(input): Promise<EvidenceRequestRecord> {
      const row = await getPrisma().evidenceRequest.create({
        data: {
          claimId: input.claimId,
          referenceName: input.referenceName,
          referenceEmail: input.referenceEmail,
          message: input.message,
          status: 'draft',
        },
        select: evidenceSelect,
      });
      return toEvidenceRequestRecord(row);
    },

    async findEvidenceRequestById(id: string): Promise<EvidenceRequestDetail | null> {
      const row = await getPrisma().evidenceRequest.findUnique({
        where: { id },
        select: {
          ...evidenceSelect,
          claim: {
            select: {
              ...claimSelect,
              cv: {
                select: {
                  id: true,
                  seekerId: true,
                  seeker: {
                    select: {
                      userId: true,
                      fullName: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!row) return null;
      return {
        ...toEvidenceRequestRecord(row),
        claim: toClaimRecord(row.claim),
        cvId: row.claim.cv.id,
        seekerId: row.claim.cv.seekerId,
        seekerUserId: row.claim.cv.seeker.userId,
        seekerName: row.claim.cv.seeker.fullName,
      };
    },

    async approveEvidenceRequest(id, input): Promise<boolean> {
      const result = await getPrisma().evidenceRequest.updateMany({
        where: { id, status: 'draft' },
        data: {
          status: 'sent',
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          sentAt: input.sentAt,
        },
      });
      return result.count === 1;
    },

    async revertEvidenceRequestToDraft(
      id: string,
      expectedTokenHash: string,
    ): Promise<void> {
      await getPrisma().evidenceRequest.updateMany({
        where: { id, status: 'sent', tokenHash: expectedTokenHash },
        data: {
          status: 'draft',
          tokenHash: null,
          expiresAt: null,
          sentAt: null,
        },
      });
    },

    async findEvidenceRequestPublicByTokenHash(
      tokenHash: string,
    ): Promise<EvidencePublicRecord | null> {
      const row = await getPrisma().evidenceRequest.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          claimId: true,
          status: true,
          expiresAt: true,
          claim: {
            select: {
              claimText: true,
              status: true,
              cv: {
                select: {
                  seeker: {
                    select: { fullName: true },
                  },
                },
              },
            },
          },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        claimId: row.claimId,
        status: row.status as EvidenceStatus,
        expiresAt: row.expiresAt,
        claimText: row.claim.claimText,
        claimStatus: row.claim.status as ClaimStatus,
        seekerName: row.claim.cv.seeker.fullName,
      };
    },

    async markEvidenceRequestExpired(id: string): Promise<void> {
      await getPrisma().evidenceRequest.updateMany({
        where: { id, status: 'sent' },
        data: { status: 'expired' },
      });
    },

    async respondEvidenceRequest(id, input): Promise<boolean> {
      const result = await getPrisma().evidenceRequest.updateMany({
        where: {
          id,
          status: 'sent',
          OR: [{ expiresAt: null }, { expiresAt: { gt: input.respondedAt } }],
        },
        data: {
          status: input.status,
          respondedAt: input.respondedAt,
          response: input.response as Prisma.InputJsonValue,
        },
      });
      return result.count === 1;
    },
  };
}
