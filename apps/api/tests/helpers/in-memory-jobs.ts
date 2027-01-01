import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import {
  createAuditService,
} from '@bridge/core/audit';
import {
  createJobsService,
  type JobAnalyzeRateLimiter,
  type PublicJobsRateLimiter,
  type CompanyVerificationStatus,
  type JobCriterionRecord,
  type JobCriterionWriteData,
  type JobRecord,
  type JobSkillWriteData,
  type JobsRepository,
  type JobsService,
  type JobStatus,
  type JobWriteData,
  type PublicJobSearchFilters,
  type SkillSummary,
} from '@bridge/core/jobs';
import { AppError } from '@bridge/shared';
import type {
  EnqueueTaskInput,
  EnqueueTaskResult,
  TaskQueuePort,
  TaskRecord,
} from '@bridge/shared';
import { createApp } from '../../src/app.js';
import { InMemoryAuthRepository, seedTestUser } from './in-memory-auth.js';
import { InMemoryAuditRepository, loginTestUser } from './in-memory-profiles.js';

export const JOBS_TEST_ENV = loadConfig({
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

export class RecordingTaskQueue implements TaskQueuePort {
  enqueued: EnqueueTaskInput[] = [];
  failNext = false;
  private sequence = 0;

  async enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('queue down');
    }
    this.enqueued.push(input);
    this.sequence += 1;
    return { taskId: `task-${this.sequence}` };
  }

  async getTask(_taskId: string): Promise<TaskRecord | null> {
    return null;
  }
}

interface InMemoryJobState {
  id: string;
  companyId: string;
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  isRemote: boolean;
  jobType: JobWriteData['jobType'];
  salaryMin: number | null;
  salaryMax: number | null;
  status: JobStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  skills: JobSkillWriteData[];
  criteria: JobCriterionRecord[];
}

export class InMemoryJobsRepository implements JobsRepository {
  companies: Array<{
    id: string;
    ownerUserId: string;
    name: string;
    logoUrl: string | null;
    verificationStatus: CompanyVerificationStatus;
  }> = [];
  skills: SkillSummary[] = [];
  jobs: InMemoryJobState[] = [];

  constructor(private readonly clock: () => Date = () => new Date('2026-12-29T12:00:00.000Z')) {}

  seedCompany(
    ownerUserId: string,
    verificationStatus: CompanyVerificationStatus = 'verified',
    name = 'PT Uji',
  ): string {
    const existing = this.companies.find((company) => company.ownerUserId === ownerUserId);
    if (existing) {
      existing.verificationStatus = verificationStatus;
      existing.name = name;
      return existing.id;
    }
    const id = randomUUID();
    this.companies.push({ id, ownerUserId, name, logoUrl: null, verificationStatus });
    return id;
  }

  setCompanyVerification(
    ownerUserId: string,
    verificationStatus: CompanyVerificationStatus,
  ): void {
    const company = this.companies.find((item) => item.ownerUserId === ownerUserId);
    if (!company) throw new Error('company not found');
    company.verificationStatus = verificationStatus;
  }

  seedSkill(name: string, id?: string): string {
    const skill = { id: id ?? randomUUID(), name };
    this.skills.push(skill);
    return skill.id;
  }

  setJobStatus(jobId: string, status: JobStatus): void {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) throw new Error('job not found');
    job.status = status;
  }

  private toRecord(job: InMemoryJobState): JobRecord {
    const company = this.companies.find((item) => item.id === job.companyId);
    if (!company) throw new Error('company not found');
    return {
      id: job.id,
      companyId: job.companyId,
      companyName: company.name,
      companyOwnerUserId: company.ownerUserId,
      companyVerificationStatus: company.verificationStatus,
      companyLogoUrl: company.logoUrl ?? null,
      title: job.title,
      responsibilities: job.responsibilities,
      qualifications: job.qualifications,
      location: job.location,
      isRemote: job.isRemote,
      jobType: job.jobType,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      status: job.status,
      publishedAt: job.publishedAt,
      createdAt: new Date(job.createdAt),
      updatedAt: new Date(job.updatedAt),
      skills: job.skills.map((skill) => ({
        skillId: skill.skillId,
        name: this.skills.find((item) => item.id === skill.skillId)?.name ?? 'Unknown',
        isRequired: skill.isRequired,
        minLevel: skill.minLevel,
      })),
      criteria: job.criteria.map((criterion) => ({ ...criterion })),
    };
  }

  async findCompanyByOwnerUserId(ownerUserId: string) {
    const found = this.companies.find((company) => company.ownerUserId === ownerUserId);
    return found ? { ...found } : null;
  }

  async createJob(companyId: string, input: JobWriteData, createdAt: Date): Promise<JobRecord> {
    const job: InMemoryJobState = {
      id: randomUUID(),
      companyId,
      ...input,
      status: 'draft',
      publishedAt: null,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
      skills: [],
      criteria: [],
    };
    this.jobs.push(job);
    return this.toRecord(job);
  }

  async findJobById(id: string): Promise<JobRecord | null> {
    const found = this.jobs.find((job) => job.id === id);
    return found ? this.toRecord(found) : null;
  }

  async listJobsByCompany(
    companyId: string,
    filter: { status?: JobStatus; page: number; limit: number },
  ) {
    const filtered = this.jobs
      .filter(
        (job) =>
          job.companyId === companyId && (!filter.status || job.status === filter.status),
      )
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime();
        if (diff !== 0) return diff;
        return b.id.localeCompare(a.id);
      });
    const start = (filter.page - 1) * filter.limit;
    return {
      data: filtered
        .slice(start, start + filter.limit)
        .map((job) => this.toRecord(job)),
      total: filtered.length,
    };
  }

  async updateJob(id: string, input: JobWriteData): Promise<JobRecord> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
    Object.assign(job, input);
    job.updatedAt = this.clock();
    return this.toRecord(job);
  }

  async replaceJobSkills(
    jobId: string,
    items: JobSkillWriteData[],
  ): Promise<JobRecord> {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
    job.skills = items.map((item) => ({ ...item }));
    job.updatedAt = this.clock();
    return this.toRecord(job);
  }

  async replaceJobCriteria(
    jobId: string,
    items: JobCriterionWriteData[],
  ): Promise<JobRecord> {
    const job = this.jobs.find((item) => item.id === jobId);
    if (!job) throw AppError.notFound('Lowongan tidak ditemukan');
    job.criteria = items.map((item) => ({
      id: randomUUID(),
      type: item.type,
      description: item.description,
      weight: item.weight,
      isMandatory: item.isMandatory,
    }));
    job.updatedAt = this.clock();
    return this.toRecord(job);
  }

  async publishJobIfDraft(id: string, publishedAt: Date): Promise<JobRecord | null> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || job.status !== 'draft') return null;
    job.status = 'open';
    job.publishedAt = new Date(publishedAt);
    job.updatedAt = new Date(publishedAt);
    return this.toRecord(job);
  }

  async closeJobIfOpen(id: string, closedAt: Date): Promise<JobRecord | null> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || job.status !== 'open') return null;
    job.status = 'closed';
    job.updatedAt = new Date(closedAt);
    return this.toRecord(job);
  }

  async revertPublishedJobToDraft(id: string): Promise<void> {
    const job = this.jobs.find((item) => item.id === id && item.status === 'open');
    if (!job) return;
    job.status = 'draft';
    job.publishedAt = null;
    job.updatedAt = this.clock();
  }

  async findSkillsByIds(ids: string[]): Promise<SkillSummary[]> {
    const idSet = new Set(ids);
    return this.skills.filter((skill) => idSet.has(skill.id)).map((skill) => ({ ...skill }));
  }

  async searchPublicJobs(filters: PublicJobSearchFilters) {
    const term = filters.q?.trim().toLowerCase();
    const location = filters.location?.trim().toLowerCase();
    const filtered = this.jobs
      .filter((job) => {
        if (job.status !== 'open') return false;
        if (term) {
          const haystack = `${job.title} ${job.qualifications ?? ''}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        if (location) {
          if (!(job.location ?? '').toLowerCase().includes(location)) return false;
        }
        if (filters.jobType && job.jobType !== filters.jobType) return false;
        if (filters.isRemote !== undefined && job.isRemote !== filters.isRemote) return false;
        if (filters.salaryMin !== undefined) {
          const upper = job.salaryMax ?? job.salaryMin;
          if (upper === null || upper < filters.salaryMin) return false;
        }
        if (filters.salaryMax !== undefined) {
          const lower = job.salaryMin ?? job.salaryMax;
          if (lower === null || lower > filters.salaryMax) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime();
        if (diff !== 0) return diff;
        return b.id.localeCompare(a.id);
      });
    const start = (filters.page - 1) * filters.limit;
    return {
      data: filtered
        .slice(start, start + filters.limit)
        .map((job) => this.toRecord(job)),
      total: filtered.length,
    };
  }

  async findPublicJobById(id: string): Promise<JobRecord | null> {
    const found = this.jobs.find((job) => job.id === id && job.status === 'open');
    return found ? this.toRecord(found) : null;
  }
}

export interface JobsTestContext {
  authRepo: InMemoryAuthRepository;
  jobsRepo: InMemoryJobsRepository;
  auditRepo: InMemoryAuditRepository;
  taskQueue: RecordingTaskQueue;
  authService: AuthService;
  jobsService: JobsService;
  app: Express;
  clock: Date;
}

export function createJobsTestContext(
  options: {
    publicJobsRateLimiter?: PublicJobsRateLimiter;
    jobAnalyzeRateLimiter?: JobAnalyzeRateLimiter;
  } = {},
): JobsTestContext {
  const clock = new Date('2026-12-29T12:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const jobsRepo = new InMemoryJobsRepository(() => clock);
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const auditService = createAuditService(auditRepo);
  const taskQueue = new RecordingTaskQueue();
  const jobsService = createJobsService(jobsRepo, {
    audit: auditService,
    taskQueue,
    now: () => clock,
  });
  const authService = createAuthService(authRepo, {
    jwtSecret: JOBS_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: JOBS_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: JOBS_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    now: () => clock,
  });
  const app = createApp(JOBS_TEST_ENV, {
    authService,
    jobsService,
    auditService,
    taskQueue,
    ...(options.publicJobsRateLimiter
      ? { publicJobsRateLimiter: options.publicJobsRateLimiter }
      : {}),
    ...(options.jobAnalyzeRateLimiter
      ? { jobAnalyzeRateLimiter: options.jobAnalyzeRateLimiter }
      : {}),
  });
  return {
    authRepo,
    jobsRepo,
    auditRepo,
    taskQueue,
    authService,
    jobsService,
    app,
    clock,
  };
}

export async function seedJobsEmployer(
  ctx: JobsTestContext,
  email: string,
  options: { withCompany?: boolean; verification?: CompanyVerificationStatus } = {},
) {
  const user = await seedTestUser(ctx.authRepo, email, 'employer');
  if (options.withCompany !== false) {
    ctx.jobsRepo.seedCompany(user.id, options.verification ?? 'verified', 'PT Maju Jaya');
  }
  for (const skillName of ['TypeScript', 'PostgreSQL', 'Node.js']) {
    if (!ctx.jobsRepo.skills.some((skill) => skill.name === skillName)) {
      ctx.jobsRepo.seedSkill(skillName);
    }
  }
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth };
}
