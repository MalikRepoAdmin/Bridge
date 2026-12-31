import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import { createAuditService, type AuditService } from '@bridge/core/audit';
import {
  createClaimsService,
  type ClaimRecord,
  type ClaimStatus,
  type ClaimType,
  type ClaimWithOwner,
  type ClaimsRepository,
  type ClaimsService,
  type CvAccessRecord,
  type EvidencePublicRecord,
  type EvidenceRateLimiter,
  type EvidenceRequestDetail,
  type EvidenceRequestRecord,
  type EvidenceStatus,
} from '@bridge/core/claims';
import { AppError } from '@bridge/shared';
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
import { createTriggeredClaimNotifier } from '../../src/modules/claims/notification-adapter.js';
import { createInMemoryEvidenceRateLimiter } from '../../src/modules/claims/in-memory-evidence-rate-limiter.js';

export const CLAIMS_TEST_ENV = loadConfig({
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

export class InMemoryClaimsRepository implements ClaimsRepository {
  cvs = new Map<string, CvAccessRecord>();
  hrAccess = new Set<string>();
  claims = new Map<string, ClaimWithOwner>();
  evidenceRequests = new Map<string, EvidenceRequestRecord>();
  private seekerNamesByCv = new Map<string, string>();

  seedCv(input: {
    id?: string;
    seekerId?: string;
    seekerUserId: string;
    seekerName?: string;
    deletedAt?: Date | null;
  }): CvAccessRecord {
    const id = input.id ?? randomUUID();
    const record: CvAccessRecord = {
      id,
      seekerId: input.seekerId ?? randomUUID(),
      seekerUserId: input.seekerUserId,
      deletedAt: input.deletedAt ?? null,
    };
    this.cvs.set(id, record);
    this.seekerNamesByCv.set(id, input.seekerName ?? 'Budi Santoso');
    return { ...record };
  }

  grantHrAccess(hrUserId: string, cvId: string): void {
    this.hrAccess.add(`${hrUserId}:${cvId}`);
  }

  seedClaim(input: {
    cvId: string;
    id?: string;
    claimType?: ClaimType;
    claimText?: string;
    sourceQuote?: string | null;
    status?: ClaimStatus;
    proofUrl?: string | null;
    verifiedAt?: Date | null;
    createdAt?: Date;
  }): ClaimWithOwner {
    const cv = this.cvs.get(input.cvId);
    if (!cv) throw new Error('CV harus di-seed sebelum klaim');
    const claim: ClaimWithOwner = {
      id: input.id ?? randomUUID(),
      cvId: input.cvId,
      claimType: input.claimType ?? 'skill',
      claimText: input.claimText ?? 'Menguasai TypeScript',
      sourceQuote: input.sourceQuote ?? 'TypeScript',
      status: input.status ?? 'UNVERIFIED_CLAIM',
      proofUrl: input.proofUrl ?? null,
      verifiedAt: input.verifiedAt ?? null,
      createdAt: input.createdAt ?? new Date('2026-12-30T09:00:00.000Z'),
      seekerId: cv.seekerId,
      seekerUserId: cv.seekerUserId,
    };
    this.claims.set(claim.id, claim);
    return { ...claim };
  }

  seedEvidenceRequest(input: {
    id?: string;
    claimId: string;
    referenceName?: string;
    referenceEmail?: string;
    message?: string | null;
    status?: EvidenceStatus;
    tokenHash?: string | null;
    expiresAt?: Date | null;
    sentAt?: Date | null;
    respondedAt?: Date | null;
    response?: Record<string, unknown> | null;
  }): EvidenceRequestRecord {
    const record: EvidenceRequestRecord = {
      id: input.id ?? randomUUID(),
      claimId: input.claimId,
      referenceName: input.referenceName ?? 'Andi Wijaya',
      referenceEmail: input.referenceEmail ?? 'andi@example.com',
      message: input.message ?? null,
      status: input.status ?? 'draft',
      tokenHash: input.tokenHash ?? null,
      expiresAt: input.expiresAt ?? null,
      sentAt: input.sentAt ?? null,
      respondedAt: input.respondedAt ?? null,
      response: input.response ? { ...input.response } : null,
    };
    this.evidenceRequests.set(record.id, record);
    return { ...record };
  }

  private toClaimRecord(claim: ClaimWithOwner): ClaimRecord {
    const { seekerId: _seekerId, seekerUserId: _seekerUserId, ...record } = claim;
    return { ...record };
  }

  async findCvAccess(cvId: string): Promise<CvAccessRecord | null> {
    const cv = this.cvs.get(cvId);
    return cv ? { ...cv } : null;
  }

  async hasHrAccessToCv(hrUserId: string, cvId: string): Promise<boolean> {
    return this.hrAccess.has(`${hrUserId}:${cvId}`);
  }

  async listClaimsByCvId(cvId: string): Promise<ClaimRecord[]> {
    return [...this.claims.values()]
      .filter((claim) => claim.cvId === cvId)
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      )
      .map((claim) => this.toClaimRecord(claim));
  }

  async findClaimWithOwner(claimId: string): Promise<ClaimWithOwner | null> {
    const claim = this.claims.get(claimId);
    return claim ? { ...claim } : null;
  }

  async updateClaimProof(
    claimId: string,
    input: { proofUrl: string; status: ClaimStatus },
  ): Promise<ClaimRecord> {
    const claim = this.claims.get(claimId);
    if (!claim) throw AppError.notFound('Klaim CV tidak ditemukan');
    claim.proofUrl = input.proofUrl;
    claim.status = input.status;
    return this.toClaimRecord(claim);
  }

  async updateClaimStatus(claimId: string, status: ClaimStatus): Promise<ClaimRecord> {
    const claim = this.claims.get(claimId);
    if (!claim) throw AppError.notFound('Klaim CV tidak ditemukan');
    claim.status = status;
    return this.toClaimRecord(claim);
  }

  async createEvidenceRequest(input: {
    claimId: string;
    referenceName: string;
    referenceEmail: string;
    message: string | null;
  }): Promise<EvidenceRequestRecord> {
    return this.seedEvidenceRequest({
      claimId: input.claimId,
      referenceName: input.referenceName,
      referenceEmail: input.referenceEmail,
      message: input.message,
      status: 'draft',
    });
  }

  async findEvidenceRequestById(id: string): Promise<EvidenceRequestDetail | null> {
    const record = this.evidenceRequests.get(id);
    if (!record) return null;
    const claim = this.claims.get(record.claimId);
    if (!claim) return null;
    return {
      ...record,
      claim: this.toClaimRecord(claim),
      cvId: claim.cvId,
      seekerId: claim.seekerId,
      seekerUserId: claim.seekerUserId,
      seekerName: this.seekerNamesByCv.get(claim.cvId) ?? 'Budi Santoso',
    };
  }

  async approveEvidenceRequest(
    id: string,
    input: { tokenHash: string; expiresAt: Date; sentAt: Date },
  ): Promise<boolean> {
    const record = this.evidenceRequests.get(id);
    if (!record || record.status !== 'draft') return false;
    record.status = 'sent';
    record.tokenHash = input.tokenHash;
    record.expiresAt = input.expiresAt;
    record.sentAt = input.sentAt;
    return true;
  }

  async revertEvidenceRequestToDraft(
    id: string,
    expectedTokenHash: string,
  ): Promise<void> {
    const record = this.evidenceRequests.get(id);
    if (!record || record.status !== 'sent' || record.tokenHash !== expectedTokenHash) {
      return;
    }
    record.status = 'draft';
    record.tokenHash = null;
    record.expiresAt = null;
    record.sentAt = null;
  }

  async findEvidenceRequestPublicByTokenHash(
    tokenHash: string,
  ): Promise<EvidencePublicRecord | null> {
    const record = [...this.evidenceRequests.values()].find(
      (item) => item.tokenHash === tokenHash,
    );
    if (!record) return null;
    const claim = this.claims.get(record.claimId);
    if (!claim) return null;
    return {
      id: record.id,
      claimId: record.claimId,
      status: record.status,
      expiresAt: record.expiresAt,
      claimText: claim.claimText,
      claimStatus: claim.status,
      seekerName: this.seekerNamesByCv.get(claim.cvId) ?? 'Budi Santoso',
    };
  }

  async markEvidenceRequestExpired(id: string): Promise<void> {
    const record = this.evidenceRequests.get(id);
    if (record && record.status === 'sent') {
      record.status = 'expired';
    }
  }

  async respondEvidenceRequest(
    id: string,
    input: {
      status: 'responded' | 'declined';
      respondedAt: Date;
      response: Record<string, unknown>;
    },
  ): Promise<boolean> {
    const record = this.evidenceRequests.get(id);
    if (!record || record.status !== 'sent') return false;
    if (record.expiresAt && record.expiresAt.getTime() <= input.respondedAt.getTime()) {
      return false;
    }
    record.status = input.status;
    record.respondedAt = input.respondedAt;
    record.response = { ...input.response };
    return true;
  }
}

export interface ClaimsApiTestContext {
  authRepo: InMemoryAuthRepository;
  authService: AuthService;
  repo: InMemoryClaimsRepository;
  auditRepo: InMemoryAuditRepository;
  auditService: AuditService;
  taskQueue: RecordingTaskQueue;
  notificationPort: RecordingNotificationPort;
  rateLimiter: EvidenceRateLimiter;
  service: ClaimsService;
  app: Express;
  clock: Date;
}

export interface CreateClaimsTestContextOptions {
  rateLimiter?: EvidenceRateLimiter;
}

export function createClaimsApiTestContext(
  options: CreateClaimsTestContextOptions = {},
): ClaimsApiTestContext {
  const clock = new Date('2026-12-30T10:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const authService = createAuthService(authRepo, {
    jwtSecret: CLAIMS_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: CLAIMS_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: CLAIMS_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    now: () => clock,
  });
  const repo = new InMemoryClaimsRepository();
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const auditService = createAuditService(auditRepo);
  const taskQueue = new RecordingTaskQueue();
  const notificationPort = createRecordingNotificationPort();
  const notifier = createTriggeredClaimNotifier(() => notificationPort);
  const service = createClaimsService({
    repository: repo,
    taskQueue,
    audit: auditService,
    notifier,
    now: () => clock,
  });
  const rateLimiter =
    options.rateLimiter ?? createInMemoryEvidenceRateLimiter({ maxRequests: 1000 });
  const app = createApp(CLAIMS_TEST_ENV, {
    authService,
    claimsService: service,
    evidenceRateLimiter: rateLimiter,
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
    rateLimiter,
    service,
    app,
    clock,
  };
}

export async function seedClaimsSeeker(
  ctx: ClaimsApiTestContext,
  email: string,
  options: { seekerName?: string } = {},
): Promise<{
  user: Awaited<ReturnType<typeof seedTestUser>>;
  auth: TestAuthCookies;
  cv: CvAccessRecord;
}> {
  const user = await seedTestUser(ctx.authRepo, email, 'seeker');
  const auth = await loginTestUser(ctx.app, email);
  const cv = ctx.repo.seedCv({
    seekerUserId: user.id,
    ...(options.seekerName ? { seekerName: options.seekerName } : {}),
  });
  return { user, auth, cv };
}

export async function seedClaimsUser(
  ctx: ClaimsApiTestContext,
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
