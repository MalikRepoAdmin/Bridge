import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import { createAuditService, type AuditService } from '@bridge/core/audit';
import {
  createApplicationsService,
  type ApplicantListRecord,
  type ApplicantMatchResultRecord,
  type ApplicationCvRecord,
  type ApplicationDraftRecord,
  type ApplicationJobRecord,
  type ApplicationProfileRecord,
  type ApplicationRecord,
  type ApplicationStatus,
  type ApplicationWithRelations,
  type ApplicationsRepository,
  type ApplicationsService,
  type ApplicationRateLimiter,
  type CvClaimRecord,
  type CvFileSigner,
  type ProfileCertificationFact,
  type ProfileEducationFact,
  type ProfileExperienceFact,
  type ProfileSkillFact,
  type SeekerIdentityRecord,
  type UpdateApplicationStatusInput,
} from '@bridge/core/applications';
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
import { createTriggeredApplicationNotifier } from '../../src/modules/applications/notification-adapter.js';
import { createInMemoryApplicationRateLimiter } from '../../src/modules/applications/in-memory-application-rate-limiter.js';

export const APPLICATIONS_TEST_ENV = loadConfig({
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

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class InMemoryApplicationsRepository implements ApplicationsRepository {
  jobs = new Map<string, ApplicationJobRecord>();
  jobLocations = new Map<string, string | null>();
  identitiesByUserId = new Map<string, SeekerIdentityRecord>();
  identitiesBySeekerId = new Map<string, SeekerIdentityRecord>();
  profiles = new Map<string, ApplicationProfileRecord>();
  cvs = new Map<string, ApplicationCvRecord>();
  claims = new Map<string, CvClaimRecord[]>();
  applications = new Map<string, ApplicationRecord>();
  private applicationKeys = new Map<string, string>();
  history = new Map<
    string,
    Array<{
      id: string;
      applicationId: string;
      status: ApplicationStatus;
      changedBy: string | null;
      note: string | null;
      changedAt: Date;
    }>
  >();
  matchResults = new Map<string, ApplicantMatchResultRecord>();
  drafts = new Map<string, ApplicationDraftRecord>();

  seedJob(
    ownerUserId: string,
    overrides: Partial<ApplicationJobRecord> & { location?: string | null } = {},
  ): ApplicationJobRecord {
    const id = overrides.id ?? randomUUID();
    const job: ApplicationJobRecord = {
      id,
      title: overrides.title ?? 'Backend Engineer',
      companyId: overrides.companyId ?? randomUUID(),
      companyName: overrides.companyName ?? 'PT Maju Jaya',
      companyOwnerUserId: ownerUserId,
      status: overrides.status ?? 'open',
    };
    this.jobs.set(id, job);
    this.jobLocations.set(id, overrides.location === undefined ? 'Jakarta' : overrides.location);
    return { ...job };
  }

  seedSeeker(
    userId: string,
    email: string,
    options: Partial<
      Pick<
        ApplicationProfileRecord,
        | 'fullName'
        | 'phone'
        | 'location'
        | 'headline'
        | 'preferredJobType'
        | 'expectedSalary'
        | 'educations'
        | 'experiences'
        | 'skills'
        | 'certifications'
      >
    > & { withProfile?: boolean; profileId?: string } = {},
  ): { identity: SeekerIdentityRecord; profile: ApplicationProfileRecord | null } {
    const seekerId = options.profileId ?? randomUUID();
    const fullName = options.fullName ?? 'Budi Santoso';
    const identity: SeekerIdentityRecord = {
      seekerId,
      userId,
      email,
      fullName,
    };
    this.identitiesByUserId.set(userId, identity);
    this.identitiesBySeekerId.set(seekerId, identity);
    if (options.withProfile === false) {
      return { identity, profile: null };
    }
    const profile: ApplicationProfileRecord = {
      id: seekerId,
      userId,
      fullName,
      phone: options.phone ?? '081234567890',
      location: options.location ?? 'Jakarta',
      headline: options.headline ?? 'Backend Engineer',
      preferredJobType: options.preferredJobType ?? 'full_time',
      expectedSalary: options.expectedSalary ?? 15_000_000,
      educations:
        options.educations ??
        ([
          {
            institution: 'Universitas Indonesia',
            degree: 's1',
            major: 'Teknik Informatika',
            startDate: new Date('2016-09-01'),
            endDate: new Date('2020-08-31'),
          },
        ] satisfies ProfileEducationFact[]),
      experiences:
        options.experiences ??
        ([
          {
            companyName: 'PT Teknologi',
            position: 'Backend Engineer',
            description: 'Membangun REST API dengan Node.js',
            startDate: new Date('2020-09-01'),
            endDate: null,
          },
        ] satisfies ProfileExperienceFact[]),
      skills:
        options.skills ??
        ([{ name: 'TypeScript', level: 4, years: 3 }] satisfies ProfileSkillFact[]),
      certifications:
        options.certifications ??
        ([
          {
            name: 'AWS Cloud Practitioner',
            issuer: 'AWS',
            issuedDate: new Date('2024-01-01'),
            expiryDate: null,
          },
        ] satisfies ProfileCertificationFact[]),
    };
    this.profiles.set(seekerId, profile);
    return { identity: { ...identity }, profile: clone(profile) };
  }

  seedCv(
    seekerId: string,
    overrides: Partial<ApplicationCvRecord> & { id?: string } = {},
  ): ApplicationCvRecord {
    const id = overrides.id ?? randomUUID();
    const cv: ApplicationCvRecord = {
      id,
      seekerId,
      source: overrides.source ?? 'upload',
      parseStatus: overrides.parseStatus ?? 'success',
      fileUrl: overrides.fileUrl === undefined ? `bridge/cvs/${id}/file` : overrides.fileUrl,
      fileName: overrides.fileName === undefined ? 'CV_Test.pdf' : overrides.fileName,
      parsedData:
        overrides.parsedData === undefined
          ? {
              education: [
                {
                  institution: 'Universitas Indonesia',
                  degree: 's1',
                  major: 'Teknik Informatika',
                  start_date: '2016-09-01',
                  end_date: '2020-08-31',
                },
              ],
              experience: [
                {
                  company_name: 'PT Teknologi',
                  position: 'Backend Engineer',
                  description: 'Membangun REST API Node.js dan PostgreSQL',
                  start_date: '2020-09-01',
                  end_date: null,
                },
              ],
              skills: [{ name: 'TypeScript', level: 4, years: 3 }],
              certifications: [],
            }
          : overrides.parsedData,
      deletedAt: overrides.deletedAt ?? null,
      createdAt: overrides.createdAt ?? new Date('2026-12-29T10:00:00.000Z'),
    };
    this.cvs.set(id, cv);
    return { ...cv };
  }

  seedClaim(
    cvId: string,
    overrides: Partial<CvClaimRecord> & { id?: string } = {},
  ): CvClaimRecord {
    const claim: CvClaimRecord = {
      id: overrides.id ?? randomUUID(),
      cvId,
      claimType: overrides.claimType ?? 'skill',
      claimText: overrides.claimText ?? 'Menguasai TypeScript',
      status: overrides.status ?? 'UNVERIFIED_CLAIM',
      proofUrl: overrides.proofUrl ?? null,
      verifiedAt: overrides.verifiedAt ?? null,
      createdAt: overrides.createdAt ?? new Date('2026-12-29T10:05:00.000Z'),
    };
    const list = this.claims.get(cvId) ?? [];
    list.push(claim);
    this.claims.set(cvId, list);
    return { ...claim };
  }

  seedMatchResult(
    jobId: string,
    seekerId: string,
    overrides: Partial<ApplicantMatchResultRecord> = {},
  ): ApplicantMatchResultRecord {
    const result: ApplicantMatchResultRecord = {
      jobId,
      seekerId,
      totalScore: overrides.totalScore ?? 82,
      coverage: overrides.coverage ?? 100,
      mandatoryStatus: overrides.mandatoryStatus ?? 'all_met',
      summary: overrides.summary ?? '2/2 indikator terisi.',
      modelVersion: overrides.modelVersion ?? 'test:model/indicator_scoring@v1',
      computedAt: overrides.computedAt ?? new Date('2026-12-29T12:00:00.000Z'),
    };
    this.matchResults.set(`${jobId}:${seekerId}`, result);
    return { ...result };
  }

  seedApplication(input: {
    jobId: string;
    seekerId: string;
    cvId: string;
    coverLetter?: string | null;
    expectedSalary?: number | null;
    status?: ApplicationStatus;
    appliedAt?: Date;
    id?: string;
  }): ApplicationRecord {
    const id = input.id ?? randomUUID();
    const appliedAt = input.appliedAt ?? new Date('2026-12-29T12:00:00.000Z');
    const application: ApplicationRecord = {
      id,
      jobId: input.jobId,
      seekerId: input.seekerId,
      cvId: input.cvId,
      coverLetter: input.coverLetter ?? null,
      expectedSalary: input.expectedSalary ?? null,
      status: input.status ?? 'submitted',
      appliedAt,
    };
    this.applications.set(id, application);
    this.applicationKeys.set(`${application.jobId}:${application.seekerId}`, id);
    this.history.set(id, [
      {
        id: randomUUID(),
        applicationId: id,
        status: 'submitted',
        changedBy: null,
        note: null,
        changedAt: appliedAt,
      },
    ]);
    return { ...application };
  }

  async findJobById(jobId: string): Promise<ApplicationJobRecord | null> {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : null;
  }

  async findSeekerIdentityByUserId(userId: string): Promise<SeekerIdentityRecord | null> {
    const identity = this.identitiesByUserId.get(userId);
    return identity ? { ...identity } : null;
  }

  async findSeekerProfileById(seekerId: string): Promise<ApplicationProfileRecord | null> {
    const profile = this.profiles.get(seekerId);
    return profile ? clone(profile) : null;
  }

  async findCvById(cvId: string): Promise<ApplicationCvRecord | null> {
    const cv = this.cvs.get(cvId);
    return cv ? clone(cv) : null;
  }

  async listCvsBySeekerId(seekerId: string): Promise<ApplicationCvRecord[]> {
    return [...this.cvs.values()]
      .filter((cv) => cv.seekerId === seekerId)
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
      )
      .map((cv) => clone(cv));
  }

  async listCvClaimsByCvId(cvId: string): Promise<CvClaimRecord[]> {
    return (this.claims.get(cvId) ?? [])
      .slice()
      .sort(
        (a, b) =>
          a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
      )
      .map((claim) => ({ ...claim }));
  }

  async findApplicationByJobAndSeeker(
    jobId: string,
    seekerId: string,
  ): Promise<ApplicationRecord | null> {
    const id = this.applicationKeys.get(`${jobId}:${seekerId}`);
    if (!id) return null;
    const app = this.applications.get(id);
    return app ? { ...app } : null;
  }

  async createApplicationWithHistory(input: {
    jobId: string;
    seekerId: string;
    cvId: string;
    coverLetter: string | null;
    expectedSalary: number | null;
    appliedAt: Date;
  }): Promise<ApplicationRecord> {
    if (this.applicationKeys.has(`${input.jobId}:${input.seekerId}`)) {
      throw new AppError('CONFLICT', 'Anda sudah pernah melamar ke lowongan ini', {
        status: 409,
        details: [
          {
            field: 'job_id',
            code: 'DUPLICATE_APPLICATION',
            message: 'Hanya satu lamaran diperbolehkan per lowongan',
          },
        ],
      });
    }
    const application = this.seedApplication({
      ...input,
      status: 'submitted',
    });
    return { ...application };
  }

  async findApplicationById(id: string): Promise<ApplicationWithRelations | null> {
    const application = this.applications.get(id);
    if (!application) return null;
    const job = this.jobs.get(application.jobId);
    const seeker = this.identitiesBySeekerId.get(application.seekerId);
    if (!job || !seeker) return null;
    const history = (this.history.get(id) ?? [])
      .slice()
      .sort(
        (a, b) =>
          a.changedAt.getTime() - b.changedAt.getTime() || a.id.localeCompare(b.id),
      )
      .map((entry) => ({ ...entry }));
    return {
      application: { ...application },
      job: { ...job },
      seeker: { ...seeker },
      history,
    };
  }

  async listApplicationsBySeeker(seekerId: string, query: { page: number; limit: number }) {
    const filtered = [...this.applications.values()]
      .filter((application) => application.seekerId === seekerId)
      .sort(
        (a, b) =>
          b.appliedAt.getTime() - a.appliedAt.getTime() || a.id.localeCompare(b.id),
      );
    const start = (query.page - 1) * query.limit;
    const data = filtered.slice(start, start + query.limit).map((app) => {
      const job = this.jobs.get(app.jobId);
      const cv = this.cvs.get(app.cvId);
      const match = this.matchResults.get(`${app.jobId}:${app.seekerId}`);
      const history = (this.history.get(app.id) ?? [])
        .slice()
        .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime() || b.id.localeCompare(a.id))
        .map((entry) => ({ ...entry }));
      return {
        application: { ...app },
        jobTitle: job?.title ?? '',
        companyName: job?.companyName ?? '',
        location: this.jobLocations.get(app.jobId) ?? null,
        cvFileName: cv?.fileName ?? null,
        fitScore: match ? match.totalScore : null,
        history,
      };
    });
    return {
      data,
      total: filtered.length,
    };
  }

  async updateApplicationStatus(
    input: UpdateApplicationStatusInput,
  ): Promise<ApplicationWithRelations> {
    const application = this.applications.get(input.applicationId);
    if (!application) throw AppError.notFound('Lamaran tidak ditemukan');
    application.status = input.status;
    const history = this.history.get(input.applicationId) ?? [];
    history.push({
      id: randomUUID(),
      applicationId: input.applicationId,
      status: input.status,
      changedBy: input.changedBy,
      note: input.note,
      changedAt: input.changedAt,
    });
    this.history.set(input.applicationId, history);
    const result = await this.findApplicationById(input.applicationId);
    if (!result) throw AppError.notFound('Lamaran tidak ditemukan');
    return result;
  }

  async listJobApplicants(jobId: string, query: { page: number; limit: number }) {
    const filtered = [...this.applications.values()]
      .filter((application) => application.jobId === jobId)
      .sort(
        (a, b) =>
          b.appliedAt.getTime() - a.appliedAt.getTime() || a.id.localeCompare(b.id),
      );
    const start = (query.page - 1) * query.limit;
    const data: ApplicantListRecord[] = filtered
      .slice(start, start + query.limit)
      .map((application) => {
        const identity = this.identitiesBySeekerId.get(application.seekerId);
        const profile = this.profiles.get(application.seekerId);
        return {
          application: { ...application },
          seeker: {
            id: application.seekerId,
            fullName: profile?.fullName ?? identity?.fullName ?? '',
            headline: profile?.headline ?? null,
            location: profile?.location ?? null,
            preferredJobType: profile?.preferredJobType ?? null,
            expectedSalary: profile?.expectedSalary ?? null,
          },
          matchResult:
            this.matchResults.get(`${jobId}:${application.seekerId}`) ?? null,
          claims: (this.claims.get(application.cvId) ?? []).map((claim) => ({
            ...claim,
          })),
          cvFileKey: this.cvs.get(application.cvId)?.fileUrl ?? null,
        };
      });
    return { data, total: filtered.length };
  }

  async createApplicationDraft(input: {
    jobId: string;
    seekerId: string;
    cvId: string;
    content: ApplicationDraftRecord['content'];
    diff: ApplicationDraftRecord['diff'];
    createdAt: Date;
  }): Promise<ApplicationDraftRecord> {
    const draft: ApplicationDraftRecord = {
      id: randomUUID(),
      jobId: input.jobId,
      seekerId: input.seekerId,
      cvId: input.cvId,
      content: clone(input.content),
      diff: clone(input.diff),
      status: 'pending_review',
      createdAt: input.createdAt,
      approvedAt: null,
    };
    this.drafts.set(draft.id, draft);
    return clone(draft);
  }

  async findApplicationDraftById(id: string): Promise<ApplicationDraftRecord | null> {
    const draft = this.drafts.get(id);
    return draft ? clone(draft) : null;
  }

  async updateApplicationDraft(
    id: string,
    input: {
      content: ApplicationDraftRecord['content'];
      diff: ApplicationDraftRecord['diff'];
      status: ApplicationDraftRecord['status'];
      approvedAt: Date | null;
    },
  ): Promise<ApplicationDraftRecord> {
    const draft = this.drafts.get(id);
    if (!draft) throw AppError.notFound('Draf lamaran tidak ditemukan');
    draft.content = clone(input.content);
    draft.diff = clone(input.diff);
    draft.status = input.status;
    draft.approvedAt = input.approvedAt;
    return clone(draft);
  }
}

export interface ApplicationsApiTestContext {
  authRepo: InMemoryAuthRepository;
  authService: AuthService;
  repo: InMemoryApplicationsRepository;
  auditRepo: InMemoryAuditRepository;
  auditService: AuditService;
  taskQueue: RecordingTaskQueue;
  notificationPort: RecordingNotificationPort;
  service: ApplicationsService;
  app: Express;
  clock: Date;
}

export interface CreateApplicationsTestContextOptions {
  rateLimiter?: ApplicationRateLimiter;
  signCvFile?: CvFileSigner;
}

export function createApplicationsApiTestContext(
  options: CreateApplicationsTestContextOptions = {},
): ApplicationsApiTestContext {
  const clock = new Date('2026-12-30T10:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const authService = createAuthService(authRepo, {
    jwtSecret: APPLICATIONS_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: APPLICATIONS_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: APPLICATIONS_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    now: () => clock,
  });
  const repo = new InMemoryApplicationsRepository();
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const auditService = createAuditService(auditRepo);
  const taskQueue = new RecordingTaskQueue();
  const notificationPort = createRecordingNotificationPort();
  const notifier = createTriggeredApplicationNotifier(() => notificationPort);
  const service = createApplicationsService({
    repository: repo,
    taskQueue,
    audit: auditService,
    notifier,
    frontendUrl: APPLICATIONS_TEST_ENV.FRONTEND_URL,
    signCvFile:
      options.signCvFile ??
      (async (fileKey) => ({
        url: `https://signed.example/${fileKey}`,
        expires_at: new Date(clock.getTime() + 300_000).toISOString(),
      })),
    now: () => clock,
  });
  const rateLimiter =
    options.rateLimiter ?? createInMemoryApplicationRateLimiter();
  const app = createApp(APPLICATIONS_TEST_ENV, {
    authService,
    applicationsService: service,
    applicationRateLimiter: rateLimiter,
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
    service,
    app,
    clock,
  };
}

export async function seedApplicationsSeeker(
  ctx: ApplicationsApiTestContext,
  email: string,
  options: Parameters<InMemoryApplicationsRepository['seedSeeker']>[2] = {},
): Promise<{
  user: Awaited<ReturnType<typeof seedTestUser>>;
  auth: TestAuthCookies;
  identity: SeekerIdentityRecord;
  profile: ApplicationProfileRecord | null;
}> {
  const user = await seedTestUser(ctx.authRepo, email, 'seeker');
  const { identity, profile } = ctx.repo.seedSeeker(user.id, email, options);
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth, identity, profile };
}

export async function seedApplicationsEmployer(
  ctx: ApplicationsApiTestContext,
  email: string,
): Promise<{
  user: Awaited<ReturnType<typeof seedTestUser>>;
  auth: TestAuthCookies;
}> {
  const user = await seedTestUser(ctx.authRepo, email, 'employer');
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth };
}
