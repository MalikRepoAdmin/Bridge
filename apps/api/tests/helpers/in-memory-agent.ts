import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import { createAuditService, type AuditService } from '@bridge/core/audit';
import {
  createAgentService,
  type AgentActionNotifier,
  type AgentActionRecord,
  type AgentActionState,
  type AgentActionWithRun,
  type AgentAiClient,
  type AgentAiProposeInput,
  type AgentRepository,
  type AgentRiskClass,
  type AgentRunRateLimiter,
  type AgentRunRecord,
  type AgentService,
  type AgentToolServices,
} from '@bridge/core/agent';
import type { AiUsageMetadata } from '@bridge/shared';
import { createApp } from '../../src/app.js';
import { InMemoryAuthRepository, seedTestUser } from './in-memory-auth.js';
import {
  InMemoryAuditRepository,
  loginTestUser,
  type TestAuthCookies,
} from './in-memory-profiles.js';
import { RecordingTaskQueue } from './in-memory-jobs.js';
import {
  createRecordingNotificationPort,
  type RecordingNotificationPort,
} from './in-memory-notifications.js';
import { createInMemoryAgentRunRateLimiter } from '../../src/modules/agent/in-memory-agent-run-rate-limiter.js';
import { createTriggeredAgentNotifier } from '../../src/modules/agent/notification-adapter.js';

export const AGENT_TEST_ENV = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  FRONTEND_URL: 'https://app.bridge.id',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
  ACCESS_TOKEN_TTL_SECONDS: '900',
  REFRESH_TOKEN_TTL_SECONDS: '604800',
});

function cloneAction<T extends AgentActionRecord>(record: T): T {
  return {
    ...record,
    arguments: structuredClone(record.arguments),
    result: record.result ? structuredClone(record.result) : null,
  };
}

export class InMemoryAgentRepository implements AgentRepository {
  runs = new Map<string, AgentRunRecord>();
  actions = new Map<string, AgentActionRecord>();

  constructor(private readonly clock: () => Date = () => new Date('2026-12-30T10:00:00.000Z')) {}

  seedRun(
    input: Partial<AgentRunRecord> & { userId: string },
  ): AgentRunRecord {
    const id = input.id ?? randomUUID();
    const record: AgentRunRecord = {
      id,
      userId: input.userId,
      purpose: input.purpose ?? 'job_search_assist',
      status: input.status ?? 'COMPLETED',
      modelVersion: input.modelVersion ?? 'test:model/agent_propose@v1',
      startedAt: input.startedAt ?? this.clock(),
      finishedAt: input.finishedAt === undefined ? this.clock() : input.finishedAt,
    };
    this.runs.set(id, record);
    return { ...record };
  }

  seedAction(input: {
    id?: string;
    runId?: string;
    runUserId?: string;
    toolName?: string;
    riskClass?: AgentRiskClass;
    arguments?: Record<string, unknown>;
    state?: AgentActionState;
    result?: Record<string, unknown> | null;
    decidedBy?: string | null;
    decidedAt?: Date | null;
    expiresAt?: Date | null;
    createdAt?: Date;
  }): AgentActionRecord {
    let runId = input.runId;
    if (runId) {
      if (!this.runs.has(runId)) {
        if (!input.runUserId) throw new Error('runUserId wajib untuk run baru');
        this.seedRun({ id: runId, userId: input.runUserId });
      }
    } else {
      if (!input.runUserId) throw new Error('runUserId wajib bila runId kosong');
      runId = this.seedRun({ userId: input.runUserId }).id;
    }
    const record: AgentActionRecord = {
      id: input.id ?? randomUUID(),
      runId,
      toolName: input.toolName ?? 'send_application',
      riskClass: input.riskClass ?? 'sensitive',
      arguments: input.arguments ?? { job_id: randomUUID(), cv_id: randomUUID() },
      state: input.state ?? 'PENDING_APPROVAL',
      result: input.result ?? null,
      decidedBy: input.decidedBy ?? null,
      decidedAt: input.decidedAt ?? null,
      expiresAt:
        input.expiresAt === undefined
          ? new Date(this.clock().getTime() + 24 * 60 * 60 * 1000)
          : input.expiresAt,
      createdAt: input.createdAt ?? this.clock(),
    };
    this.actions.set(record.id, record);
    return cloneAction(record);
  }

  private withRun(action: AgentActionRecord): AgentActionWithRun {
    const run = this.runs.get(action.runId);
    if (!run) throw new Error('Run untuk aksi tidak ditemukan');
    return {
      ...cloneAction(action),
      run: { id: run.id, userId: run.userId, purpose: run.purpose },
    };
  }

  async createRun(input: {
    userId: string;
    purpose: string;
    status?: AgentRunRecord['status'];
    modelVersion: string;
    startedAt: Date;
  }): Promise<AgentRunRecord> {
    const record: AgentRunRecord = {
      id: randomUUID(),
      userId: input.userId,
      purpose: input.purpose,
      status: input.status ?? 'RUNNING',
      modelVersion: input.modelVersion,
      startedAt: input.startedAt,
      finishedAt: null,
    };
    this.runs.set(record.id, record);
    return { ...record };
  }

  async updateRun(
    id: string,
    input: {
      status?: AgentRunRecord['status'];
      modelVersion?: string;
      finishedAt?: Date | null;
    },
  ): Promise<AgentRunRecord> {
    const run = this.runs.get(id);
    if (!run) throw new Error('Run agen tidak ditemukan');
    if (input.status !== undefined) run.status = input.status;
    if (input.modelVersion !== undefined) run.modelVersion = input.modelVersion;
    if (input.finishedAt !== undefined) run.finishedAt = input.finishedAt;
    return { ...run };
  }

  async createAction(input: {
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
  }): Promise<AgentActionRecord> {
    const record: AgentActionRecord = {
      id: randomUUID(),
      runId: input.runId,
      toolName: input.toolName,
      riskClass: input.riskClass,
      arguments: structuredClone(input.arguments),
      state: input.state,
      result: input.result ? structuredClone(input.result) : null,
      decidedBy: input.decidedBy ?? null,
      decidedAt: input.decidedAt ?? null,
      expiresAt: input.expiresAt ?? null,
      createdAt: input.createdAt ?? this.clock(),
    };
    this.actions.set(record.id, record);
    return cloneAction(record);
  }

  async findActionById(id: string): Promise<AgentActionWithRun | null> {
    const action = this.actions.get(id);
    return action ? this.withRun(action) : null;
  }

  async listActions(input: {
    userId?: string;
    state?: AgentActionState;
    runId?: string;
    page: number;
    limit: number;
  }): Promise<{ data: AgentActionWithRun[]; total: number }> {
    const filtered = [...this.actions.values()]
      .filter((action) => {
        const run = this.runs.get(action.runId);
        if (!run) return false;
        if (input.userId && run.userId !== input.userId) return false;
        if (input.state && action.state !== input.state) return false;
        if (input.runId && action.runId !== input.runId) return false;
        return true;
      })
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
      );
    const start = (input.page - 1) * input.limit;
    return {
      data: filtered
        .slice(start, start + input.limit)
        .map((action) => this.withRun(action)),
      total: filtered.length,
    };
  }

  async updateActionState(
    id: string,
    input: { state: AgentActionState; result?: Record<string, unknown> | null },
  ): Promise<AgentActionRecord> {
    const action = this.actions.get(id);
    if (!action) throw new Error('Aksi agen tidak ditemukan');
    action.state = input.state;
    if (input.result !== undefined) {
      action.result = input.result ? structuredClone(input.result) : null;
    }
    return cloneAction(action);
  }

  async decideAction(
    id: string,
    input: {
      fromState: AgentActionState;
      toState: 'APPROVED' | 'REJECTED';
      decidedBy: string;
      decidedAt: Date;
      result?: Record<string, unknown> | null;
    },
  ): Promise<boolean> {
    const action = this.actions.get(id);
    if (!action || action.state !== input.fromState) return false;
    action.state = input.toState;
    action.decidedBy = input.decidedBy;
    action.decidedAt = input.decidedAt;
    if (input.result !== undefined) {
      action.result = input.result ? structuredClone(input.result) : null;
    }
    return true;
  }

  async revertApprovedAction(id: string, userId: string): Promise<void> {
    const action = this.actions.get(id);
    if (!action || action.state !== 'APPROVED' || action.decidedBy !== userId) return;
    action.state = 'PENDING_APPROVAL';
    action.decidedBy = null;
    action.decidedAt = null;
  }

  async expirePendingActions(now: Date): Promise<number> {
    let count = 0;
    for (const action of this.actions.values()) {
      if (
        action.state === 'PENDING_APPROVAL' &&
        action.expiresAt !== null &&
        action.expiresAt.getTime() < now.getTime()
      ) {
        action.state = 'EXPIRED';
        count += 1;
      }
    }
    return count;
  }
}

export class FakeAgentAiClient implements AgentAiClient {
  calls: Array<{
    input: AgentAiProposeInput;
    context: { requestId?: string; signal?: AbortSignal };
  }> = [];
  private readonly queue: Array<{
    data?: unknown;
    error?: unknown;
    usage?: AiUsageMetadata;
  }> = [];

  next(data: unknown, options: { usage?: AiUsageMetadata } = {}): void {
    this.queue.push({ data, ...(options.usage ? { usage: options.usage } : {}) });
  }

  nextError(error: unknown): void {
    this.queue.push({ error });
  }

  async propose(
    input: AgentAiProposeInput,
    context: { requestId?: string; signal?: AbortSignal },
  ) {
    this.calls.push({ input, context });
    const item = this.queue.shift();
    if (!item) throw new Error('FakeAgentAiClient: tidak ada respons terdaftar');
    if (item.error !== undefined) throw item.error;
    return {
      data: item.data,
      ...(item.usage ? { usage: item.usage } : {}),
    };
  }
}

export class FakeAgentToolServices implements AgentToolServices {
  calls: Array<{ method: string; userId?: string; input?: unknown }> = [];
  failures = new Map<string, unknown>();
  results = new Map<string, Record<string, unknown>>();

  private async run(
    method: string,
    userId: string | undefined,
    input: unknown,
    fallback: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    this.calls.push({
      method,
      ...(userId ? { userId } : {}),
      ...(input !== undefined ? { input } : {}),
    });
    if (this.failures.has(method)) throw this.failures.get(method);
    return this.results.get(method) ?? fallback;
  }

  async getMyProfile(userId: string) {
    return this.run('get_my_profile', userId, undefined, {
      profile: { id: 'profile-1', full_name: 'Budi Santoso' },
      skills: [],
    });
  }

  async getCvSummary(userId: string, input: { cv_id: string }) {
    return this.run('get_cv_summary', userId, input, {
      cv_id: input.cv_id,
      parse_status: 'success',
      summary: {},
    });
  }

  async searchOpenJobs(input: { query?: string; location?: string; job_type?: string }) {
    return this.run('search_open_jobs', undefined, input, {
      data: [],
      meta: { page: 1, limit: 10, total: 0 },
    });
  }

  async getJobDetail(input: { job_id: string }) {
    return this.run('get_job_detail', undefined, input, {
      id: input.job_id,
      title: 'Backend Engineer',
      status: 'open',
    });
  }

  async getSkillGap(userId: string, input: { job_id: string }) {
    return this.run('get_skill_gap', userId, input, {
      job_id: input.job_id,
      gaps: [],
      summary: { total_required: 0, missing_required: 0, matched: 0 },
    });
  }

  async getMyApplications(userId: string) {
    return this.run('get_my_applications', userId, undefined, {
      data: [],
      meta: { page: 1, limit: 20, total: 0 },
    });
  }

  async getMatchSummary(userId: string, input: { job_id: string }) {
    return this.run('get_match_summary', userId, input, {
      job_id: input.job_id,
      available: true,
      total_score: 80,
    });
  }

  async createCoverLetterDraft(
    userId: string,
    input: { job_id: string; cv_id: string },
    context: { requestId?: string; role?: string },
  ) {
    return this.run('create_cover_letter_draft', userId, { ...input, context }, {
      task_id: 'task-cover-letter',
      job_id: input.job_id,
      cv_id: input.cv_id,
      status: 'queued',
    });
  }

  async createApplicationDraft(userId: string, input: { job_id: string; cv_id: string }) {
    return this.run('create_application_draft', userId, input, {
      id: 'draft-1',
      job_id: input.job_id,
      cv_id: input.cv_id,
      status: 'pending_review',
      content: {},
      diff: [],
    });
  }

  async createEvidenceRequestDraft(
    userId: string,
    input: {
      claim_id: string;
      reference_name: string;
      reference_email: string;
      message?: string;
    },
  ) {
    return this.run('create_evidence_request_draft', userId, input, {
      id: 'ev-1',
      claim_id: input.claim_id,
      reference_name: input.reference_name,
      reference_email: input.reference_email,
      status: 'draft',
      expires_at: null,
      sent_at: null,
      responded_at: null,
      response: null,
    });
  }

  async authorizeSendApplication(
    userId: string,
    input: { job_id: string; cv_id: string; cover_letter?: string; draft_id?: string },
  ) {
    await this.run('authorize_send_application', userId, input, { authorized: true });
  }

  async authorizeSendEvidenceRequest(
    userId: string,
    input: { evidence_request_id: string },
  ) {
    await this.run('authorize_send_evidence_request', userId, input, {
      authorized: true,
    });
  }
}

export interface AgentApiTestContext {
  authRepo: InMemoryAuthRepository;
  authService: AuthService;
  repo: InMemoryAgentRepository;
  auditRepo: InMemoryAuditRepository;
  auditService: AuditService;
  taskQueue: RecordingTaskQueue;
  notificationPort: RecordingNotificationPort;
  ai: FakeAgentAiClient;
  toolServices: FakeAgentToolServices;
  rateLimiter: AgentRunRateLimiter;
  service: AgentService;
  app: Express;
  clock: Date;
  notifier: AgentActionNotifier;
}

export function createAgentApiTestContext(
  options: { rateLimiter?: AgentRunRateLimiter } = {},
): AgentApiTestContext {
  const clock = new Date('2026-12-30T10:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const authService = createAuthService(authRepo, {
    jwtSecret: AGENT_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: AGENT_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: AGENT_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    now: () => clock,
  });
  const repo = new InMemoryAgentRepository(() => clock);
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const auditService = createAuditService(auditRepo);
  const taskQueue = new RecordingTaskQueue();
  const notificationPort = createRecordingNotificationPort();
  const ai = new FakeAgentAiClient();
  const toolServices = new FakeAgentToolServices();
  const notifier: AgentActionNotifier = createTriggeredAgentNotifier(
    () => notificationPort,
  );
  const service = createAgentService({
    repository: repo,
    ai,
    toolServices,
    audit: auditService,
    taskQueue,
    notifier,
    now: () => clock,
  });
  const rateLimiter =
    options.rateLimiter ?? createInMemoryAgentRunRateLimiter({ maxRequests: 1000 });
  const app = createApp(AGENT_TEST_ENV, {
    authService,
    agentService: service,
    agentRunRateLimiter: rateLimiter,
    auditService,
    taskQueue,
  });
  return {
    authRepo,
    authService,
    repo,
    auditRepo,
    auditService,
    taskQueue,
    notificationPort,
    ai,
    toolServices,
    rateLimiter,
    service,
    app,
    clock,
    notifier,
  };
}

export async function seedAgentUser(
  ctx: AgentApiTestContext,
  email: string,
  role: 'seeker' | 'employer' | 'admin',
): Promise<{
  user: Awaited<ReturnType<typeof seedTestUser>>;
  auth: TestAuthCookies;
}> {
  const user = await seedTestUser(ctx.authRepo, email, role);
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth };
}
