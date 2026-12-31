import type { AiUsageRecord } from '@bridge/shared';

/** 12 jenis tugas antrean (SRS §2.7.5, TRD-00 §5.1).
 * Nama dan jumlah jenis tugas mengikuti daftar resmi tersebut.
 */
export const JOB_NAMES = [
  'parse_cv',
  'build_cv',
  'embed_cv',
  'analyze_job',
  'embed_job',
  'match',
  'draft_cover_letter',
  'analyze_cv',
  'assess_job_risk',
  'classify_claims',
  'send_evidence_request',
  'agent_action',
] as const;

export type JobName = (typeof JOB_NAMES)[number];

export interface JobDefinition {
  name: JobName;
  /** Modul `core/*` pemilik pekerjaan. */
  module: string;
  /** Endpoint internal backend-ai yang dipanggil (null bila murni kode backend). */
  aiEndpoint: string | null;
  /** Timeout usulan per percobaan (ms). */
  timeoutMs: number;
}

export const JOB_DEFINITIONS: Readonly<Record<JobName, JobDefinition>> = Object.freeze({
  parse_cv: {
    name: 'parse_cv',
    module: 'cv',
    aiEndpoint: 'POST /internal/v1/cv/parse',
    timeoutMs: 60_000,
  },
  build_cv: {
    name: 'build_cv',
    module: 'cv',
    aiEndpoint: 'POST /internal/v1/cv/build',
    timeoutMs: 120_000,
  },
  embed_cv: {
    name: 'embed_cv',
    module: 'cv',
    aiEndpoint: 'POST /internal/v1/embeddings',
    timeoutMs: 30_000,
  },
  analyze_job: {
    name: 'analyze_job',
    module: 'jobs',
    aiEndpoint: 'POST /internal/v1/jobs/analyze',
    timeoutMs: 60_000,
  },
  embed_job: {
    name: 'embed_job',
    module: 'jobs',
    aiEndpoint: 'POST /internal/v1/embeddings',
    timeoutMs: 30_000,
  },
  match: {
    name: 'match',
    module: 'matching',
    aiEndpoint: 'POST /internal/v1/match/evaluate-indicators',
    timeoutMs: 300_000,
  },
  draft_cover_letter: {
    name: 'draft_cover_letter',
    module: 'applications',
    aiEndpoint: 'POST /internal/v1/applications/cover-letter',
    timeoutMs: 60_000,
  },
  analyze_cv: {
    name: 'analyze_cv',
    module: 'assistant',
    aiEndpoint: 'POST /internal/v1/assistant/cv-analysis',
    timeoutMs: 60_000,
  },
  assess_job_risk: {
    name: 'assess_job_risk',
    module: 'risk',
    aiEndpoint: null,
    timeoutMs: 30_000,
  },
  classify_claims: {
    name: 'classify_claims',
    module: 'claims',
    aiEndpoint: 'POST /internal/v1/claims/split',
    timeoutMs: 60_000,
  },
  send_evidence_request: {
    name: 'send_evidence_request',
    module: 'claims',
    aiEndpoint: null,
    timeoutMs: 30_000,
  },
  agent_action: {
    name: 'agent_action',
    module: 'agent',
    aiEndpoint: 'POST /internal/v1/agent/execute',
    timeoutMs: 60_000,
  },
});

export function isJobName(value: string): value is JobName {
  return (JOB_NAMES as readonly string[]).includes(value);
}

/** Payload per jenis tugas; entitas konkretnya dimiliki modul `core/*` masing-masing. */
export interface ParseCvPayload {
  cvId: string;
  fileKey?: string;
  uploadHash?: string;
}

export interface BuildCvPayload {
  cvId: string;
  profileId?: string;
}

export interface EmbedCvPayload {
  cvId: string;
  cvVersion?: string;
}

export interface AnalyzeJobPayload {
  jobId: string;
}

export interface EmbedJobPayload {
  jobId: string;
}

export interface MatchPayload {
  jobId?: string;
  seekerId?: string;
  cvId?: string;
  trigger?:
    | 'cv_ready'
    | 'job_published'
    | 'hr_request'
    | 'seeker_request'
    | 'application_created'
    | (string & {});
  triggerHash?: string;
}

export interface DraftCoverLetterPayload {
  jobId: string;
  cvId?: string;
  seekerId?: string;
  draftId?: string;
}

export interface AnalyzeCvPayload {
  cvId: string;
}

export interface AssessJobRiskPayload {
  jobId: string;
  trigger?: 'publish' | 'scheduled' | 'admin' | (string & {});
}

export interface ClassifyClaimsPayload {
  cvId: string;
  cvVersion?: string;
}

export interface SendEvidenceRequestPayload {
  evidenceRequestId: string;
  claimId?: string;
  seekerId?: string;
  /** Token mentah dari approval API (hanya untuk email; tidak disimpan DB/log). */
  token?: string;
}

export interface AgentActionPayload {
  actionId: string;
  toolName?: string;
  arguments?: Record<string, unknown>;
}

export interface JobPayloads {
  parse_cv: ParseCvPayload;
  build_cv: BuildCvPayload;
  embed_cv: EmbedCvPayload;
  analyze_job: AnalyzeJobPayload;
  embed_job: EmbedJobPayload;
  match: MatchPayload;
  draft_cover_letter: DraftCoverLetterPayload;
  analyze_cv: AnalyzeCvPayload;
  assess_job_risk: AssessJobRiskPayload;
  classify_claims: ClassifyClaimsPayload;
  send_evidence_request: SendEvidenceRequestPayload;
  agent_action: AgentActionPayload;
}

export type JobPayload = JobPayloads[JobName];

/**
 * Envelope job BullMQ: membawa identitas pemilik (`userId`, `role`) dan
 * `requestId` agar status tugas bisa diverifikasi dan log bisa dikorelasikan.
 */
export interface TaskEnvelope<P = unknown> {
  taskId: string;
  name: JobName;
  payload: P;
  userId: string;
  role: string;
  requestId: string;
  createdAt: string;
}

export interface TaskContext<N extends JobName = JobName> {
  taskId: string;
  name: N;
  userId: string;
  role: string;
  requestId: string;
  /** Nomor percobaan saat ini (mulai dari 1). */
  attempt: number;
  /** Total percobaan maksimum (1 awal + retry). */
  maxAttempts: number;
  /** AbortSignal yang dibatalkan saat batas waktu tercapai atau worker ditutup. */
  signal: AbortSignal;
  /**
   * Mencatat pemakaian satu panggilan AI (token, biaya, model, latensi) ke
   * log JSON + metrik + alert biaya. Handler cukup memanggil ini dengan hasil
   * `parseAiUsageHeaders(response.headers)` tanpa menulis payload/isi CV.
   */
  recordAiUsage(usage: AiUsageRecord): void;
}

export type TaskHandler<N extends JobName = JobName> = (
  payload: JobPayloads[N],
  context: TaskContext<N>,
) => unknown | Promise<unknown>;

export type TaskHandlers = Partial<{ [N in JobName]: TaskHandler<N> }>;

export type TaskLogData = Record<string, unknown>;

/** Logger minimal (kompatibel dengan pino) agar packages/queue tidak mengikat logger tertentu. */
export interface TaskLogger {
  debug?(data: TaskLogData, message?: string): void;
  info(data: TaskLogData, message?: string): void;
  warn(data: TaskLogData, message?: string): void;
  error(data: TaskLogData, message?: string): void;
}

export function isTaskEnvelope(value: unknown): value is TaskEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;

  return (
    typeof candidate.taskId === 'string' &&
    typeof candidate.name === 'string' &&
    isJobName(candidate.name) &&
    typeof candidate.userId === 'string' &&
    typeof candidate.role === 'string' &&
    typeof candidate.requestId === 'string' &&
    typeof candidate.createdAt === 'string' &&
    candidate.payload !== undefined &&
    candidate.payload !== null
  );
}
