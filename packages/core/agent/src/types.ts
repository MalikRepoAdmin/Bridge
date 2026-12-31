import type { AuditRecorder } from '@bridge/core/audit';
import type { AiUsageMetadata, TaskQueuePort } from '@bridge/shared';

export const AGENT_RUN_STATUSES = [
  'RUNNING',
  'COMPLETED',
  'STOPPED',
  'FAILED',
] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const AGENT_RISK_CLASSES = ['read', 'draft', 'sensitive'] as const;
export type AgentRiskClass = (typeof AGENT_RISK_CLASSES)[number];

export const AGENT_ACTION_STATES = [
  'PROPOSED',
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'EXECUTING',
  'SUCCEEDED',
  'FAILED',
] as const;
export type AgentActionState = (typeof AGENT_ACTION_STATES)[number];

/** Batas langkah per sesi agen (FR-AGT-07, Lampiran B). */
export const AGENT_STEP_LIMIT = 8;
/** Masa berlaku persetujuan aksi sensitive (FR-AGT-04, Lampiran B). */
export const AGENT_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

/** Alat yang secara keras DILARANG tersedia bagi agen (FR-AGT-03, AC-26). */
export const AGENT_FORBIDDEN_TOOL_NAMES = [
  'change_application_status',
  'decide_application',
  'update_match_score',
] as const;
export type AgentForbiddenToolName = (typeof AGENT_FORBIDDEN_TOOL_NAMES)[number];

export const AGENT_TOOL_NAMES = [
  'get_my_profile',
  'get_cv_summary',
  'search_open_jobs',
  'get_job_detail',
  'get_skill_gap',
  'get_my_applications',
  'get_match_summary',
  'create_cover_letter_draft',
  'create_application_draft',
  'create_evidence_request_draft',
  'send_application',
  'send_evidence_request',
] as const;
export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

export interface AgentToolMetadata {
  name: string;
  description: string;
  risk_class: AgentRiskClass;
  arguments_schema: Record<string, unknown>;
}

export interface AgentToolDefinition {
  name: AgentToolName;
  description: string;
  riskClass: AgentRiskClass;
  argumentsSchema: import('zod').ZodType<unknown>;
  argumentsJsonSchema: Record<string, unknown>;
}

export interface AgentToolContext {
  requestId?: string;
  role?: string;
}

export interface AgentRunRequest {
  purpose: string;
  message: string;
}

export interface AgentActionListQuery {
  state?: AgentActionState;
  run_id?: string;
  page: number;
  limit: number;
}

export interface AgentRunRecord {
  id: string;
  userId: string;
  purpose: string;
  status: AgentRunStatus;
  modelVersion: string;
  startedAt: Date;
  finishedAt: Date | null;
}

export interface AgentActionRecord {
  id: string;
  runId: string;
  toolName: string;
  riskClass: AgentRiskClass;
  arguments: Record<string, unknown>;
  state: AgentActionState;
  result: Record<string, unknown> | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface AgentActionWithRun extends AgentActionRecord {
  run: {
    id: string;
    userId: string;
    purpose: string;
  };
}

export interface AgentActionResponse {
  id: string;
  run_id: string;
  tool_name: string;
  risk_class: AgentRiskClass;
  arguments: Record<string, unknown>;
  state: AgentActionState;
  result: Record<string, unknown> | null;
  decided_by: string | null;
  decided_at: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface AgentRunResponse {
  run_id: string;
  status: AgentRunStatus;
  model_version: string;
  actions: AgentActionResponse[];
}

export interface AgentActionListResponse {
  data: AgentActionResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface AgentRepository {
  createRun(input: {
    userId: string;
    purpose: string;
    status?: AgentRunStatus;
    modelVersion: string;
    startedAt: Date;
  }): Promise<AgentRunRecord>;
  updateRun(
    id: string,
    input: {
      status?: AgentRunStatus;
      modelVersion?: string;
      finishedAt?: Date | null;
    },
  ): Promise<AgentRunRecord>;
  createAction(input: {
    runId: string;
    toolName: string;
    riskClass: AgentRiskClass;
    arguments: Record<string, unknown>;
    state: AgentActionState;
    result?: Record<string, unknown> | null;
    decidedBy?: string | null;
    decidedAt?: Date | null;
    expiresAt?: Date | null;
    createdAt?: Date;
  }): Promise<AgentActionRecord>;
  findActionById(id: string): Promise<AgentActionWithRun | null>;
  listActions(input: {
    userId?: string;
    state?: AgentActionState;
    runId?: string;
    page: number;
    limit: number;
  }): Promise<{ data: AgentActionWithRun[]; total: number }>;
  updateActionState(
    id: string,
    input: { state: AgentActionState; result?: Record<string, unknown> | null },
  ): Promise<AgentActionRecord>;
  decideAction(
    id: string,
    input: {
      fromState: AgentActionState;
      toState: 'APPROVED' | 'REJECTED';
      decidedBy: string;
      decidedAt: Date;
      result?: Record<string, unknown> | null;
    },
  ): Promise<boolean>;
  revertApprovedAction(id: string, userId: string): Promise<void>;
  expirePendingActions(now: Date): Promise<number>;
}

/** Port layanan modul lain yang dipanggil oleh handler alat agen. */
export interface AgentToolServices {
  getMyProfile(userId: string): Promise<Record<string, unknown>>;
  getCvSummary(userId: string, input: { cv_id: string }): Promise<Record<string, unknown>>;
  searchOpenJobs(input: {
    query?: string;
    location?: string;
    job_type?: string;
  }): Promise<Record<string, unknown>>;
  getJobDetail(input: { job_id: string }): Promise<Record<string, unknown>>;
  getSkillGap(userId: string, input: { job_id: string }): Promise<Record<string, unknown>>;
  getMyApplications(userId: string): Promise<Record<string, unknown>>;
  getMatchSummary(
    userId: string,
    input: { job_id: string },
  ): Promise<Record<string, unknown>>;
  createCoverLetterDraft(
    userId: string,
    input: { job_id: string; cv_id: string },
    context: AgentToolContext,
  ): Promise<Record<string, unknown>>;
  createApplicationDraft(
    userId: string,
    input: { job_id: string; cv_id: string },
  ): Promise<Record<string, unknown>>;
  createEvidenceRequestDraft(
    userId: string,
    input: {
      claim_id: string;
      reference_name: string;
      reference_email: string;
      message?: string;
    },
  ): Promise<Record<string, unknown>>;
  /** Otorisasi aksi sensitive sebelum dibuat PENDING_APPROVAL. */
  authorizeSendApplication(
    userId: string,
    input: {
      job_id: string;
      cv_id: string;
      cover_letter?: string;
      draft_id?: string;
    },
  ): Promise<void>;
  authorizeSendEvidenceRequest(
    userId: string,
    input: { evidence_request_id: string },
  ): Promise<void>;
}

export interface AgentAiProposeInput {
  message: string;
  context: Record<string, unknown>;
  tools: AgentToolMetadata[];
  step_limit: number;
}

export interface AgentAiResult {
  data: unknown;
  usage?: AiUsageMetadata;
}

export interface AgentAiClient {
  propose(
    input: AgentAiProposeInput,
    context: { requestId?: string; signal?: AbortSignal },
  ): Promise<AgentAiResult>;
}

export interface AgentActionNotifier {
  actionPendingApproval(input: {
    userId: string;
    actionId: string;
    runId: string;
    toolName: string;
    riskClass: AgentRiskClass;
    expiresAt: string;
    requestId?: string;
  }): Promise<void>;
}

export interface AgentLogger {
  info?(data: Record<string, unknown>, message?: string): void;
  warn?(data: Record<string, unknown>, message?: string): void;
  error?(data: Record<string, unknown>, message?: string): void;
}

export interface AgentServiceConfig {
  repository: AgentRepository;
  ai: AgentAiClient;
  toolServices: AgentToolServices;
  audit: AuditRecorder;
  taskQueue: TaskQueuePort;
  notifier?: AgentActionNotifier;
  now?: () => Date;
  logger?: AgentLogger;
  stepLimit?: number;
  approvalTtlMs?: number;
  onAiUsage?: (event: {
    taskName: 'agent_propose';
    userId: string;
    requestId: string;
    success: boolean;
    modelVersion?: string;
    inputTokens?: number;
    outputTokens?: number;
    costUsd?: number;
    durationMs?: number;
    errorCode?: string;
  }) => void;
}

export interface AgentRunContext {
  requestId?: string;
  role?: string;
  signal?: AbortSignal;
}

export interface AgentService {
  createRun(
    userId: string,
    role: string,
    input: AgentRunRequest,
    context?: AgentRunContext,
  ): Promise<AgentRunResponse>;
  listActions(
    userId: string,
    role: string,
    query: AgentActionListQuery,
  ): Promise<AgentActionListResponse>;
  getAction(userId: string, role: string, actionId: string): Promise<AgentActionResponse>;
  approveAction(
    userId: string,
    role: string,
    actionId: string,
    context?: AgentRunContext,
  ): Promise<AgentActionResponse>;
  rejectAction(userId: string, role: string, actionId: string): Promise<AgentActionResponse>;
}
