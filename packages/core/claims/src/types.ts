import type { AuditRecorder } from '@bridge/core/audit';
import type { TaskQueuePort } from '@bridge/shared';

export const CLAIM_TYPES = ['skill', 'experience', 'education', 'certification'] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const CLAIM_STATUSES = [
  'VERIFIED_CREDENTIAL',
  'PROOF_LINK',
  'UNVERIFIED_CLAIM',
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const EVIDENCE_STATUSES = [
  'draft',
  'sent',
  'responded',
  'declined',
  'expired',
] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export interface CvAccessRecord {
  id: string;
  seekerId: string;
  seekerUserId: string;
  deletedAt: Date | null;
}

export interface ClaimRecord {
  id: string;
  cvId: string;
  claimType: ClaimType;
  claimText: string;
  sourceQuote: string | null;
  status: ClaimStatus;
  proofUrl: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
}

export interface ClaimWithOwner extends ClaimRecord {
  seekerId: string;
  seekerUserId: string;
}

export interface EvidenceRequestRecord {
  id: string;
  claimId: string;
  referenceName: string;
  referenceEmail: string;
  message: string | null;
  status: EvidenceStatus;
  tokenHash: string | null;
  expiresAt: Date | null;
  sentAt: Date | null;
  respondedAt: Date | null;
  response: Record<string, unknown> | null;
}

export interface EvidenceRequestDetail extends EvidenceRequestRecord {
  claim: ClaimRecord;
  cvId: string;
  seekerId: string;
  seekerUserId: string;
  seekerName: string;
}

export interface EvidencePublicRecord {
  id: string;
  claimId: string;
  status: EvidenceStatus;
  expiresAt: Date | null;
  claimText: string;
  claimStatus: ClaimStatus;
  seekerName: string;
}

export interface ClaimResponse {
  id: string;
  cv_id: string;
  claim_type: ClaimType;
  claim_text: string;
  source_quote: string | null;
  status: ClaimStatus;
  proof_url: string | null;
  verified_at: string | null;
  created_at: string;
}

export interface ClaimListResponse {
  data: ClaimResponse[];
}

export interface EvidenceRequestResponse {
  id: string;
  claim_id: string;
  reference_name: string;
  reference_email: string;
  message: string | null;
  status: EvidenceStatus;
  expires_at: string | null;
  sent_at: string | null;
  responded_at: string | null;
  response: Record<string, unknown> | null;
}

export interface EvidencePublicResponse {
  requester_name: string;
  message: string;
  status: EvidenceStatus;
  expires_at: string | null;
}

export interface EvidenceRespondResult {
  status: EvidenceStatus;
  responded_at: string;
}

export interface TaskAcceptedResponse {
  task_id: string;
}

export interface ProofUpdateInput {
  proof_url: string;
}

export interface EvidenceRequestCreateInput {
  reference_name: string;
  reference_email: string;
  message?: string | null;
}

export interface EvidenceRespondInput {
  decision: 'respond' | 'decline';
  note?: string | null;
  evidence_text?: string | null;
}

export interface ClaimsActionContext {
  requestId?: string;
  role?: string;
}

export interface ClaimEvidenceNotifier {
  claimEvidenceRequested(input: {
    userId: string;
    evidenceRequestId: string;
    claimId: string;
    requestId?: string;
  }): Promise<void>;
}

export interface ClaimsRepository {
  findCvAccess(cvId: string): Promise<CvAccessRecord | null>;
  hasHrAccessToCv(hrUserId: string, cvId: string): Promise<boolean>;
  listClaimsByCvId(cvId: string): Promise<ClaimRecord[]>;
  findClaimWithOwner(claimId: string): Promise<ClaimWithOwner | null>;
  updateClaimProof(
    claimId: string,
    input: { proofUrl: string; status: ClaimStatus },
  ): Promise<ClaimRecord>;
  updateClaimStatus(claimId: string, status: ClaimStatus): Promise<ClaimRecord>;
  createEvidenceRequest(input: {
    claimId: string;
    referenceName: string;
    referenceEmail: string;
    message: string | null;
  }): Promise<EvidenceRequestRecord>;
  findEvidenceRequestById(id: string): Promise<EvidenceRequestDetail | null>;
  approveEvidenceRequest(
    id: string,
    input: { tokenHash: string; expiresAt: Date; sentAt: Date },
  ): Promise<boolean>;
  revertEvidenceRequestToDraft(id: string, expectedTokenHash: string): Promise<void>;
  findEvidenceRequestPublicByTokenHash(tokenHash: string): Promise<EvidencePublicRecord | null>;
  markEvidenceRequestExpired(id: string): Promise<void>;
  respondEvidenceRequest(
    id: string,
    input: {
      status: 'responded' | 'declined';
      respondedAt: Date;
      response: Record<string, unknown>;
    },
  ): Promise<boolean>;
}

export interface ClaimsServiceConfig {
  repository: ClaimsRepository;
  taskQueue: TaskQueuePort;
  audit: AuditRecorder;
  notifier?: ClaimEvidenceNotifier;
  now?: () => Date;
}

export interface ClaimsService {
  listCvClaims(
    userId: string,
    role: string,
    cvId: string,
  ): Promise<ClaimListResponse>;
  updateClaimProof(
    userId: string,
    claimId: string,
    input: ProofUpdateInput,
  ): Promise<ClaimResponse>;
  createEvidenceRequest(
    userId: string,
    claimId: string,
    input: EvidenceRequestCreateInput,
  ): Promise<EvidenceRequestResponse>;
  getEvidenceRequestForOwner(
    userId: string,
    evidenceRequestId: string,
  ): Promise<EvidenceRequestResponse>;
  approveEvidenceRequest(
    userId: string,
    evidenceRequestId: string,
    context?: ClaimsActionContext,
  ): Promise<TaskAcceptedResponse>;
  getEvidenceByToken(token: string): Promise<EvidencePublicResponse>;
  respondEvidenceByToken(
    token: string,
    input: EvidenceRespondInput,
    context?: ClaimsActionContext,
  ): Promise<EvidenceRespondResult>;
}
