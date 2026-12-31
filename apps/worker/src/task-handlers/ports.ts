import type { Logger } from 'pino';
import type { AiClient, FileStorage, TaskQueuePort } from '@bridge/shared';
import type { EmailProvider } from '@bridge/notifications';
import type {
  MandatoryStatus,
  MatchingRepository,
  PersistedMatchResult,
  MatchResultWriteData,
} from '@bridge/core/matching';
import type { RiskLevel, RiskSignal } from '@bridge/core/risk';

export type ParseStatus = 'pending' | 'processing' | 'success' | 'failed';
export type JobStatus = 'draft' | 'open' | 'closed';
export type ClaimType = 'skill' | 'experience' | 'education' | 'certification';
export type ClaimStatus = 'VERIFIED_CREDENTIAL' | 'PROOF_LINK' | 'UNVERIFIED_CLAIM';
export type EvidenceStatus = 'draft' | 'sent' | 'responded' | 'declined' | 'expired';
export type AgentActionState =
  | 'PROPOSED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'EXECUTING'
  | 'SUCCEEDED'
  | 'FAILED';

export interface WorkerCvRecord {
  id: string;
  seekerId: string;
  source: string;
  fileUrl: string | null;
  parsedData: unknown | null;
  parseStatus: string;
  embeddingModelVersion: string | null;
  createdAt: Date;
  deletedAt: Date | null;
}

export interface WorkerEducationRecord {
  id?: string;
  institution: string;
  degree: string;
  major: string | null;
  startDate: Date | null;
  endDate: Date | null;
}

export interface WorkerExperienceRecord {
  id?: string;
  companyName: string;
  position: string;
  description: string | null;
  startDate: Date | null;
  endDate: Date | null;
}

export interface WorkerCertificationRecord {
  id?: string;
  name: string;
  issuer: string | null;
  issuedDate: Date | null;
  expiryDate: Date | null;
}

export interface WorkerSkillRecord {
  skillId: string;
  name: string;
  level: number | null;
  years: number | null;
}

export interface WorkerCvSummaryRecord {
  id: string;
  parsedData: unknown | null;
  parseStatus: string;
  embeddingModelVersion: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface WorkerSeekerProfile {
  id: string;
  userId: string;
  fullName: string;
  headline: string | null;
  location: string | null;
  preferredJobType: string | null;
  expectedSalary: number | null;
  isSearchable: boolean;
  educations: WorkerEducationRecord[];
  experiences: WorkerExperienceRecord[];
  certifications: WorkerCertificationRecord[];
  skills: WorkerSkillRecord[];
  cvs: WorkerCvSummaryRecord[];
}

export interface WorkerJobCriterion {
  id: string;
  type: string;
  description: string;
  weight: number;
  isMandatory: boolean;
}

export interface WorkerJobSkill {
  skillId: string;
  name: string;
  isRequired: boolean;
  minLevel: number | null;
}

export interface WorkerJobRecord {
  id: string;
  companyId: string;
  companyName: string;
  companyOwnerUserId: string;
  companyVerificationStatus: string;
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
  embeddingModelVersion: string | null;
  skills: WorkerJobSkill[];
  criteria: WorkerJobCriterion[];
}

export interface WorkerJobApplication {
  id?: string;
  status: string;
  appliedAt: Date;
}

export interface WorkerRiskAssessmentInput {
  jobId: string;
  riskScore: number | null;
  riskLevel: RiskLevel;
  signals: RiskSignal[];
  computedAt: Date;
}

export interface WorkerRiskAssessmentRecord extends WorkerRiskAssessmentInput {
  id: string;
}

export interface WorkerMatchFailureInput {
  jobId: string;
  seekerId: string;
  errorCode: string;
  errorMsg: string;
  attempts: number;
  failedAt: Date;
}

export interface WorkerCvClaimRecord {
  id: string;
  claimType: string;
  claimText: string;
  status: string;
  sourceQuote?: string | null;
}

export interface WorkerCvClaimCreateInput {
  cvId: string;
  claimType: ClaimType;
  claimText: string;
  status: ClaimStatus;
  sourceQuote?: string | null;
}

export interface WorkerEvidenceRequestDetail {
  id: string;
  claimId: string;
  claim: {
    id: string;
    claimText: string;
    cvId: string;
    cv: {
      id: string;
      seekerId: string;
      seekerUserId: string;
      seekerName: string;
    };
  };
  referenceName: string;
  referenceEmail: string;
  message: string | null;
  status: string;
  tokenHash: string | null;
  expiresAt: Date | null;
  sentAt: Date | null;
}

export interface WorkerAgentActionDetail {
  id: string;
  runId: string;
  toolName: string;
  riskClass: string;
  arguments: Record<string, unknown>;
  state: string;
  result: unknown | null;
  expiresAt: Date | null;
  run: {
    id: string;
    userId: string;
    purpose: string;
  };
}

export interface WorkerApplicationDraftDetail {
  id: string;
  jobId: string;
  seekerId: string;
  cvId: string;
  status: string;
  approvedAt: Date | null;
  content: unknown;
  diff: unknown;
}

export interface WorkerCvOwnership {
  cvId: string;
  seekerId: string;
  seekerUserId: string;
  source: string;
  parseStatus: string;
  deletedAt: Date | null;
}

export interface WorkerAuditLogInput {
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Port data worker untuk seluruh handler tugas (T-CV-03/05/06, T-LOW-04/05,
 * T-MAT-07, T-GJR-03, T-LAM-03, T-AST-02, T-CLM-02/04, T-AGT-06).
 *
 * Implementasi produksi memakai Prisma (`prisma-repository.ts`). Modul
 * `packages/core/*` tetap bebas adapter; worker merakitnya di `apps/worker`.
 */
export interface WorkerTaskRepository extends MatchingRepository {
  // CV
  findCvById(id: string): Promise<WorkerCvRecord | null>;
  updateCvParseStatus(id: string, parseStatus: ParseStatus): Promise<void>;
  saveCvParsedData(
    id: string,
    parsedData: unknown,
    parseStatus?: ParseStatus,
  ): Promise<void>;
  saveCvEmbedding(id: string, embedding: number[], modelVersion: string): Promise<void>;
  findCvOwnership(cvId: string): Promise<WorkerCvOwnership | null>;

  // Profil pelamar
  findSeekerProfileById(id: string): Promise<WorkerSeekerProfile | null>;
  findSeekerProfileByUserId(userId: string): Promise<WorkerSeekerProfile | null>;

  // Lowongan
  findJobDetailById(id: string): Promise<WorkerJobRecord | null>;
  isJobEmbeddingReady?(id: string): Promise<boolean>;
  saveJobEmbedding(id: string, embedding: number[], modelVersion: string): Promise<void>;
  countJobReposts(jobId: string, since: Date): Promise<number>;
  listJobApplications(jobId: string): Promise<WorkerJobApplication[]>;

  // Risk
  createRiskAssessment(
    input: WorkerRiskAssessmentInput,
  ): Promise<WorkerRiskAssessmentRecord>;

  // Matching
  upsertMatchFailure(input: WorkerMatchFailureInput): Promise<void>;

  // Claim Guard
  listCvClaims(cvId: string): Promise<WorkerCvClaimRecord[]>;
  createCvClaim(input: WorkerCvClaimCreateInput): Promise<{ id: string }>;

  // Evidence request
  findEvidenceRequestById(id: string): Promise<WorkerEvidenceRequestDetail | null>;
  markEvidenceRequestSent(
    id: string,
    input: { tokenHash: string; expiresAt: Date; sentAt: Date },
  ): Promise<void>;

  // Application draft & lamaran (draft_cover_letter / agent_action)
  findApplicationDraftById(id: string): Promise<WorkerApplicationDraftDetail | null>;
  saveCoverLetterDraft(input: {
    draftId: string;
    text: string;
    modelVersion: string;
    now: Date;
  }): Promise<void>;
  findApplicationByJobAndSeeker(
    jobId: string,
    seekerId: string,
  ): Promise<{ id: string } | null>;
  createApplicationWithHistory(input: {
    jobId: string;
    seekerId: string;
    cvId: string;
    coverLetter: string | null;
    now: Date;
  }): Promise<{ id: string; status: string }>;

  // Agent HITL
  findAgentActionById(id: string): Promise<WorkerAgentActionDetail | null>;
  lockAgentActionForExecution(id: string): Promise<boolean>;
  updateAgentActionState(
    id: string,
    input: { state: AgentActionState; result?: unknown },
  ): Promise<void>;

  // Audit
  recordAuditLog(input: WorkerAuditLogInput): Promise<void>;
}

export interface WorkerHandlerDependencies {
  env?: import('@bridge/config').WorkerEnv;
  logger?: Logger;
  now?: () => Date;
  aiClient?: AiClient;
  taskQueue?: TaskQueuePort;
  storage?: FileStorage;
  emailProvider?: EmailProvider;
  repository?: Partial<WorkerTaskRepository>;
  /** Override factory Prisma (pengujian). */
  prisma?: import('@bridge/database').DatabaseClient;
  /** Override ambang wajib matching (default 50). */
  thresholdMandatory?: number;
  /** Override jumlah kandidat pra-seleksi matching (default 50). */
  preselectN?: number;
  /** Override ambang kemiripan cosine pra-seleksi (default 0.35). */
  similarityThreshold?: number;
  /** Override konkurensi pool tugas `match` (default env MATCH_WORKER_CONCURRENCY/2). */
  matchConcurrency?: number;
}

export type { MandatoryStatus, PersistedMatchResult, MatchResultWriteData };
