import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import {
  createMatchingRankingService,
  type MandatoryStatus,
  type MatchingRankingFailureRecord,
  type MatchingRankingJobRecord,
  type MatchingRankingProfileRecord,
  type MatchingRankingRepository,
  type MatchingRankingResultRecord,
  type MatchingRankingService,
} from '@bridge/core/matching';
import { createApp } from '../../src/app.js';
import { InMemoryAuthRepository, seedTestUser } from './in-memory-auth.js';
import { loginTestUser } from './in-memory-profiles.js';
import { RecordingTaskQueue } from './in-memory-jobs.js';

export const MATCHING_TEST_ENV = loadConfig({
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

type RankingProfile = MatchingRankingProfileRecord & { userId: string };

export class InMemoryMatchingRankingRepository implements MatchingRankingRepository {
  jobs = new Map<string, MatchingRankingJobRecord & { ownerUserId: string }>();
  profiles = new Map<string, RankingProfile>();
  results = new Map<string, MatchingRankingResultRecord>();
  failures = new Map<string, MatchingRankingFailureRecord>();
  savedJobs = new Map<string, Set<string>>();
  dismissedJobs = new Map<string, Set<string>>();

  seedJob(
    ownerUserId: string,
    overrides: Partial<MatchingRankingJobRecord> = {},
  ): MatchingRankingJobRecord & { ownerUserId: string } {
    const id = overrides.id ?? randomUUID();
    const now = new Date('2026-12-29T12:00:00.000Z');
    const job = {
      id,
      ownerUserId,
      companyId: overrides.companyId ?? randomUUID(),
      companyName: overrides.companyName ?? 'PT Uji',
      companyVerificationStatus: overrides.companyVerificationStatus ?? 'verified',
      companyLogoUrl: overrides.companyLogoUrl ?? null,
      title: overrides.title ?? 'Backend Engineer',
      responsibilities: overrides.responsibilities ?? 'Membangun REST API',
      qualifications: overrides.qualifications ?? 'Menguasai TypeScript',
      location: overrides.location ?? 'Jakarta',
      isRemote: overrides.isRemote ?? false,
      jobType: overrides.jobType ?? 'full_time',
      salaryMin: overrides.salaryMin ?? 10_000_000,
      salaryMax: overrides.salaryMax ?? 15_000_000,
      status: overrides.status ?? 'open',
      publishedAt: overrides.publishedAt ?? now,
      createdAt: overrides.createdAt ?? now,
      updatedAt: overrides.updatedAt ?? now,
      skills: overrides.skills ?? [],
      criteria: overrides.criteria ?? [
        {
          id: randomUUID(),
          type: 'skill',
          description: 'TypeScript',
          weight: 100,
          isMandatory: true,
        },
      ],
    };
    this.jobs.set(id, job);
    return job;
  }

  seedSeeker(
    userId: string,
    overrides: Partial<MatchingRankingProfileRecord> & { id?: string } = {},
  ): MatchingRankingProfileRecord {
    const id = overrides.id ?? randomUUID();
    const profile: RankingProfile = {
      id,
      userId,
      fullName: overrides.fullName ?? 'Budi Santoso',
      headline: overrides.headline ?? 'Backend Engineer',
      location: overrides.location ?? 'Jakarta',
      preferredJobType: overrides.preferredJobType ?? 'full_time',
      isSearchable: overrides.isSearchable ?? true,
    };
    this.profiles.set(id, profile);
    return profile;
  }

  seedResult(
    input: Omit<MatchingRankingResultRecord, 'id'> & { id?: string },
  ): MatchingRankingResultRecord {
    const record: MatchingRankingResultRecord = {
      ...input,
      id: input.id ?? randomUUID(),
      missingInfo: input.missingInfo ?? [],
      criteriaScores: input.criteriaScores ?? [],
      seekerFullName:
        input.seekerFullName ?? this.profiles.get(input.seekerId)?.fullName ?? null,
    };
    this.results.set(`${record.jobId}:${record.seekerId}`, record);
    return record;
  }

  seedFailure(
    input: Omit<MatchingRankingFailureRecord, 'failedAt'> & { failedAt?: Date },
  ): MatchingRankingFailureRecord {
    const record: MatchingRankingFailureRecord = {
      ...input,
      failedAt: input.failedAt ?? new Date('2026-12-29T12:00:00.000Z'),
      seekerFullName:
        input.seekerFullName ?? this.profiles.get(input.seekerId)?.fullName ?? null,
    };
    this.failures.set(`${record.jobId}:${record.seekerId}`, record);
    return record;
  }

  async findSeekerIdByUserId(userId: string): Promise<string | null> {
    const found = [...this.profiles.values()].find((profile) => profile.userId === userId);
    return found?.id ?? null;
  }

  async findJobById(jobId: string): Promise<{ id: string; status: string } | null> {
    const job = this.jobs.get(jobId);
    return job ? { id: job.id, status: job.status } : null;
  }

  async findJobOwnership(
    jobId: string,
  ): Promise<{ id: string; companyOwnerUserId: string; status: string } | null> {
    const job = this.jobs.get(jobId);
    return job
      ? { id: job.id, companyOwnerUserId: job.ownerUserId, status: job.status }
      : null;
  }

  async listRecommendations(
    seekerId: string,
  ): Promise<Array<{ result: MatchingRankingResultRecord; job: MatchingRankingJobRecord }>> {
    return [...this.results.values()]
      .filter((result) => result.seekerId === seekerId)
      .map((result) => ({ result, job: this.jobs.get(result.jobId)! }))
      .filter((item) => Boolean(item.job));
  }

  async listJobActions(
    seekerId: string,
  ): Promise<{ savedJobIds: string[]; dismissedJobIds: string[] }> {
    return {
      savedJobIds: [...(this.savedJobs.get(seekerId) ?? [])],
      dismissedJobIds: [...(this.dismissedJobs.get(seekerId) ?? [])],
    };
  }

  async saveJob(seekerId: string, jobId: string): Promise<void> {
    const set = this.savedJobs.get(seekerId) ?? new Set<string>();
    set.add(jobId);
    this.savedJobs.set(seekerId, set);
  }

  async unsaveJob(seekerId: string, jobId: string): Promise<void> {
    this.savedJobs.get(seekerId)?.delete(jobId);
  }

  async dismissJob(seekerId: string, jobId: string): Promise<void> {
    const set = this.dismissedJobs.get(seekerId) ?? new Set<string>();
    set.add(jobId);
    this.dismissedJobs.set(seekerId, set);
  }

  async undismissJob(seekerId: string, jobId: string): Promise<void> {
    this.dismissedJobs.get(seekerId)?.delete(jobId);
  }

  async listJobResults(jobId: string): Promise<MatchingRankingResultRecord[]> {
    return [...this.results.values()].filter((result) => result.jobId === jobId);
  }

  async listJobFailures(jobId: string): Promise<MatchingRankingFailureRecord[]> {
    return [...this.failures.values()].filter((failure) => failure.jobId === jobId);
  }

  async findCandidateResult(
    jobId: string,
    seekerId: string,
  ): Promise<MatchingRankingResultRecord | null> {
    return this.results.get(`${jobId}:${seekerId}`) ?? null;
  }

  async findCandidateProfile(seekerId: string): Promise<MatchingRankingProfileRecord | null> {
    const profile = this.profiles.get(seekerId);
    if (!profile) return null;
    const { userId: _userId, ...rest } = profile;
    return rest;
  }
}

export interface MatchingApiTestContext {
  authRepo: InMemoryAuthRepository;
  authService: AuthService;
  repo: InMemoryMatchingRankingRepository;
  taskQueue: RecordingTaskQueue;
  service: MatchingRankingService;
  app: Express;
  clock: Date;
}

export function createMatchingApiTestContext(): MatchingApiTestContext {
  const clock = new Date('2026-12-29T12:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const authService = createAuthService(authRepo, {
    jwtSecret: MATCHING_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: MATCHING_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: MATCHING_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    now: () => clock,
  });
  const repo = new InMemoryMatchingRankingRepository();
  const taskQueue = new RecordingTaskQueue();
  const service = createMatchingRankingService(repo, {
    taskQueue,
    now: () => clock,
  });
  const app = createApp(MATCHING_TEST_ENV, {
    authService,
    matchingRankingService: service,
    taskQueue,
  });
  return { authRepo, authService, repo, taskQueue, service, app, clock };
}

export async function seedMatchingSeeker(
  ctx: MatchingApiTestContext,
  email: string,
  options: { withProfile?: boolean; fullName?: string } = {},
) {
  const user = await seedTestUser(ctx.authRepo, email, 'seeker');
  const profile =
    options.withProfile === false
      ? null
      : ctx.repo.seedSeeker(user.id, { fullName: options.fullName });
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth, profile };
}

export async function seedMatchingEmployer(ctx: MatchingApiTestContext, email: string) {
  const user = await seedTestUser(ctx.authRepo, email, 'employer');
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth };
}

export function makeRankingResult(
  jobId: string,
  seekerId: string,
  overrides: Partial<MatchingRankingResultRecord> = {},
): Omit<MatchingRankingResultRecord, 'id'> {
  return {
    jobId,
    seekerId,
    totalScore: overrides.totalScore ?? 80,
    coverage: overrides.coverage ?? 100,
    mandatoryStatus: (overrides.mandatoryStatus ?? 'all_met') as MandatoryStatus,
    summary: overrides.summary ?? 'Ringkasan penilaian',
    missingInfo: overrides.missingInfo ?? [],
    modelVersion: overrides.modelVersion ?? 'test:model/indicator_scoring@v1',
    computedAt: overrides.computedAt ?? new Date('2026-12-29T12:00:00.000Z'),
    criteriaScores: overrides.criteriaScores ?? [],
    seekerFullName: overrides.seekerFullName,
  };
}
