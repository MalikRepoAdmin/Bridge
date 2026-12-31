import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import { createAuditService, type AuditService } from '@bridge/core/audit';
import {
  RISK_DISCLAIMER,
  createRiskModerationService,
  type RiskAssessmentRecord,
  type RiskClarificationRecord,
  type RiskJobRecord,
  type RiskLevel,
  type RiskModerationService,
  type RiskRepository,
  type RiskSignal,
} from '@bridge/core/risk';
import { createApp } from '../../src/app.js';
import { InMemoryAuthRepository, seedTestUser } from './in-memory-auth.js';
import {
  InMemoryAuditRepository,
  loginTestUser,
  type TestAuthCookies,
} from './in-memory-profiles.js';

export const RISK_TEST_ENV = loadConfig({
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

export const SAMPLE_RISK_SIGNALS: RiskSignal[] = [
  {
    key: 'posting_age',
    value: 40,
    points: 20,
    reason: 'Lowongan telah tayang 40 hari',
  },
  {
    key: 'missing_salary',
    value: true,
    points: 15,
    reason: 'Rentang gaji tidak dicantumkan',
  },
];

export class InMemoryRiskRepository implements RiskRepository {
  jobs = new Map<string, RiskJobRecord>();
  assessments = new Map<string, RiskAssessmentRecord[]>();
  clarifications = new Map<string, RiskClarificationRecord[]>();

  seedJob(
    ownerUserId: string,
    overrides: Partial<RiskJobRecord> & { id?: string } = {},
  ): RiskJobRecord {
    const id = overrides.id ?? randomUUID();
    const job: RiskJobRecord = {
      id,
      status: overrides.status ?? 'open',
      companyId: overrides.companyId ?? randomUUID(),
      companyOwnerUserId: overrides.companyOwnerUserId ?? ownerUserId,
    };
    this.jobs.set(id, job);
    return { ...job };
  }

  seedAssessment(
    jobId: string,
    overrides: Partial<RiskAssessmentRecord> & { id?: string } = {},
  ): RiskAssessmentRecord {
    const record: RiskAssessmentRecord = {
      id: overrides.id ?? randomUUID(),
      jobId,
      riskScore: overrides.riskScore === undefined ? 65 : overrides.riskScore,
      riskLevel: overrides.riskLevel ?? 'high',
      signals: overrides.signals ?? SAMPLE_RISK_SIGNALS,
      computedAt:
        overrides.computedAt ?? new Date('2026-12-30T09:00:00.000Z'),
      clarification: null,
    };
    const list = this.assessments.get(jobId) ?? [];
    list.push(record);
    this.assessments.set(jobId, list);
    return { ...record };
  }

  seedClarification(input: {
    jobId: string;
    companyId?: string;
    message?: string;
    createdAt?: Date;
  }): RiskClarificationRecord {
    const job = this.jobs.get(input.jobId);
    const record: RiskClarificationRecord = {
      id: randomUUID(),
      jobId: input.jobId,
      companyId: input.companyId ?? job?.companyId ?? randomUUID(),
      message: input.message ?? 'Kami aktif merekrut kandidat',
      createdAt: input.createdAt ?? new Date('2026-12-30T09:30:00.000Z'),
    };
    const list = this.clarifications.get(input.jobId) ?? [];
    list.push(record);
    this.clarifications.set(input.jobId, list);
    return { ...record };
  }

  latestClarification(jobId: string): RiskClarificationRecord | null {
    const list = (this.clarifications.get(jobId) ?? [])
      .slice()
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      );
    return list[0] ?? null;
  }

  async findJobForRisk(jobId: string): Promise<RiskJobRecord | null> {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : null;
  }

  async findLatestAssessmentForJob(jobId: string): Promise<RiskAssessmentRecord | null> {
    const list = (this.assessments.get(jobId) ?? [])
      .slice()
      .sort(
        (a, b) =>
          b.computedAt.getTime() - a.computedAt.getTime() ||
          b.id.localeCompare(a.id),
      );
    const latest = list[0];
    if (!latest) return null;
    return { ...latest, clarification: this.latestClarification(jobId) };
  }

  async listLatestAssessments(input: {
    level?: RiskLevel;
    page: number;
    limit: number;
  }): Promise<{ data: RiskAssessmentRecord[]; total: number }> {
    const latestByJob = new Map<string, RiskAssessmentRecord>();
    for (const [jobId, list] of this.assessments.entries()) {
      const sorted = list
        .slice()
        .sort(
          (a, b) =>
            b.computedAt.getTime() - a.computedAt.getTime() ||
            b.id.localeCompare(a.id),
        );
      const latest = sorted[0];
      if (latest) latestByJob.set(jobId, latest);
    }
    const filtered = [...latestByJob.values()]
      .filter((item) => !input.level || item.riskLevel === input.level)
      .sort(
        (a, b) =>
          b.computedAt.getTime() - a.computedAt.getTime() ||
          b.id.localeCompare(a.id),
      );
    const start = (input.page - 1) * input.limit;
    const pageItems = filtered.slice(start, start + input.limit).map((item) => ({
      ...item,
      clarification: this.latestClarification(item.jobId),
    }));
    return { data: pageItems, total: filtered.length };
  }

  async createClarification(input: {
    jobId: string;
    companyId: string;
    message: string;
    createdAt: Date;
  }): Promise<RiskClarificationRecord> {
    return this.seedClarification(input);
  }
}

export interface RiskApiTestContext {
  authRepo: InMemoryAuthRepository;
  authService: AuthService;
  repo: InMemoryRiskRepository;
  auditRepo: InMemoryAuditRepository;
  auditService: AuditService;
  service: RiskModerationService;
  app: Express;
  clock: Date;
}

export function createRiskApiTestContext(): RiskApiTestContext {
  const clock = new Date('2026-12-30T10:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const authService = createAuthService(authRepo, {
    jwtSecret: RISK_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: RISK_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: RISK_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    now: () => clock,
  });
  const repo = new InMemoryRiskRepository();
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const auditService = createAuditService(auditRepo);
  const service = createRiskModerationService({
    repository: repo,
    audit: auditService,
    now: () => clock,
  });
  const app = createApp(RISK_TEST_ENV, {
    authService,
    riskModerationService: service,
    auditService,
  });
  return { authRepo, authService, repo, auditRepo, auditService, service, app, clock };
}

export async function seedRiskUser(
  ctx: RiskApiTestContext,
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

export { RISK_DISCLAIMER };
