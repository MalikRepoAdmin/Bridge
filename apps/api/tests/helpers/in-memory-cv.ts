import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import { loadConfig } from '@bridge/config';
import { createAuthService, type AuthService } from '@bridge/auth';
import { createAuditService } from '@bridge/core/audit';
import {
  createCvService,
  type CvCreateInput,
  type CvRecord,
  type CvRepository,
  type CvService,
  type CvUploadRateLimiter,
  type ParseStatus,
} from '@bridge/core/cv';
import {
  createProfilesService,
  type ProfilesService,
} from '@bridge/core/profiles';
import { resolveTaskId, type JobName } from '@bridge/queue';
import type {
  EnqueueTaskInput,
  EnqueueTaskResult,
  FileStorage,
  TaskQueuePort,
  TaskRecord,
  TaskStatus,
  UploadPrivateMeta,
  UploadedPrivateFile,
} from '@bridge/shared';
import { AppError } from '@bridge/shared';
import { createApp } from '../../src/app.js';
import {
  createInMemoryCvUploadRateLimiter,
  type InMemoryCvUploadRateLimiter,
} from '../../src/modules/cv/in-memory-cv-rate-limiter.js';
import { InMemoryAuthRepository, seedTestUser } from './in-memory-auth.js';
import {
  InMemoryAuditRepository,
  InMemoryProfilesRepository,
  RecordingCompanyVerificationNotifier,
  loginTestUser,
  type TestAuthCookies,
} from './in-memory-profiles.js';

export const CV_TEST_ENV = loadConfig({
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

export class InMemoryCvRepository implements CvRepository {
  cvs: CvRecord[] = [];
  applications: Array<{ cvId: string; hrUserId: string }> = [];
  private readonly localSeekerProfiles = new Map<string, string>();
  private readonly seekerUserByProfileId = new Map<string, string>();

  constructor(
    private readonly findSeekerProfileId?: (userId: string) => Promise<string | null>,
  ) {}

  async ensureSeekerProfileId(userId: string): Promise<string> {
    const existing = await this.findSeekerProfileId?.(userId);
    const profileId = existing ?? this.localSeekerProfiles.get(userId) ?? randomUUID();
    if (!existing) {
      this.localSeekerProfiles.set(userId, profileId);
    }
    this.seekerUserByProfileId.set(profileId, userId);
    return profileId;
  }

  seedSeekerProfile(userId: string, profileId = randomUUID()): string {
    this.localSeekerProfiles.set(userId, profileId);
    this.seekerUserByProfileId.set(profileId, userId);
    return profileId;
  }

  async createCv(input: CvCreateInput): Promise<CvRecord> {
    const row: CvRecord = {
      id: randomUUID(),
      seekerId: input.seekerId,
      seekerUserId: this.seekerUserByProfileId.get(input.seekerId) ?? '',
      source: input.source,
      fileUrl: null,
      fileName: input.fileName ?? null,
      parsedData: null,
      parseStatus: input.parseStatus ?? 'pending',
      embeddingModelVersion: null,
      createdAt: input.createdAt ?? new Date(),
      deletedAt: null,
    };
    this.cvs.push(row);
    return { ...row };
  }

  async updateFileUrl(id: string, fileUrl: string): Promise<CvRecord> {
    const row = this.cvs.find((item) => item.id === id);
    if (!row) throw AppError.notFound('CV tidak ditemukan');
    row.fileUrl = fileUrl;
    return { ...row };
  }

  async updateParseStatus(id: string, parseStatus: ParseStatus): Promise<void> {
    const row = this.cvs.find((item) => item.id === id);
    if (row) row.parseStatus = parseStatus;
  }

  async saveParsedData(id: string, parsedData: unknown): Promise<CvRecord> {
    const row = this.cvs.find((item) => item.id === id);
    if (!row || row.deletedAt) throw AppError.notFound('CV tidak ditemukan');
    row.parsedData = parsedData;
    return { ...row };
  }

  async softDeleteCv(id: string, deletedAt: Date): Promise<void> {
    const row = this.cvs.find((item) => item.id === id);
    if (row) row.deletedAt = deletedAt;
  }

  async hasApplications(cvId: string): Promise<boolean> {
    return this.applications.some((item) => item.cvId === cvId);
  }

  async listCvsBySeekerId(
    seekerId: string,
    query: { page: number; limit: number },
  ): Promise<{ data: CvRecord[]; total: number }> {
    const filtered = this.cvs
      .filter((item) => item.seekerId === seekerId && item.deletedAt === null)
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime();
        if (diff !== 0) return diff;
        return b.id.localeCompare(a.id);
      });
    const start = (query.page - 1) * query.limit;
    return {
      data: filtered.slice(start, start + query.limit).map((row) => ({ ...row })),
      total: filtered.length,
    };
  }

  async deleteCv(id: string): Promise<void> {
    this.cvs = this.cvs.filter((item) => item.id !== id);
  }

  async findCvById(id: string): Promise<CvRecord | null> {
    const row = this.cvs.find((item) => item.id === id);
    return row ? { ...row } : null;
  }

  async hasHrAccessToCv(hrUserId: string, cvId: string): Promise<boolean> {
    return this.applications.some(
      (item) => item.hrUserId === hrUserId && item.cvId === cvId,
    );
  }
}

export class InMemoryCvStorage implements FileStorage {
  uploads: Array<{
    buffer: Buffer;
    meta: UploadPrivateMeta;
    file: UploadedPrivateFile;
  }> = [];
  files = new Map<string, Buffer>();
  deleted: string[] = [];
  signedRequests: Array<{ key: string; ttlSec?: number }> = [];
  failUpload = false;
  failSign = false;
  failDelete = false;
  failDeleteTimes = 0;
  private sequence = 0;

  async uploadPrivate(
    buffer: Buffer,
    meta: UploadPrivateMeta = {},
  ): Promise<UploadedPrivateFile> {
    if (this.failUpload) {
      throw new Error('storage upload down');
    }
    const format = meta.extension === 'docx' || /\.docx$/i.test(meta.originalName ?? '')
      ? 'docx'
      : 'pdf';
    this.sequence += 1;
    const randomName = this.sequence.toString(16).padStart(32, '0');
    const cvId = meta.cvId ?? 'tanpa-cv';
    const key = `cloudinary/raw/private/${format}/bridge/cvs/${cvId}/${randomName}`;
    const file: UploadedPrivateFile = {
      key,
      url: `https://private.cloudinary.test/${key}`,
      format,
      bytes: buffer.length,
    };
    this.uploads.push({ buffer, meta, file });
    this.files.set(key, Buffer.from(buffer));
    return { ...file };
  }

  async downloadPrivate(key: string): Promise<Buffer> {
    const buffer = this.files.get(key);
    if (!buffer) throw new Error(`file tidak ditemukan: ${key}`);
    return Buffer.from(buffer);
  }

  async getSignedUrl(key: string, ttlSec = 300): Promise<string> {
    if (this.failSign) {
      throw new Error('storage sign down');
    }
    this.signedRequests.push({ key, ttlSec });
    return `https://signed.bridge.test/${encodeURIComponent(key)}?ttl=${ttlSec}`;
  }

  async delete(key: string): Promise<void> {
    if (this.failDelete) {
      throw new Error('storage delete down');
    }
    if (this.failDeleteTimes > 0) {
      this.failDeleteTimes -= 1;
      throw new Error('storage delete transient');
    }
    this.deleted.push(key);
    this.files.delete(key);
  }
}

export class InMemoryCvTaskQueue implements TaskQueuePort {
  enqueued: EnqueueTaskInput[] = [];
  tasks = new Map<string, TaskRecord>();
  failNext = false;

  async enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('queue down');
    }
    this.enqueued.push(input);
    const taskId = resolveTaskId({
      name: input.name as JobName,
      taskId: input.taskId,
      idempotencyKey: input.idempotencyKey,
    });
    if (!this.tasks.has(taskId)) {
      this.tasks.set(taskId, {
        taskId,
        status: 'pending',
        owner: { userId: input.userId, role: input.role },
        error: null,
      });
    }
    return { taskId };
  }

  async getTask(taskId: string): Promise<TaskRecord | null> {
    const task = this.tasks.get(taskId);
    return task ? { ...task, owner: { ...task.owner } } : null;
  }

  setTaskStatus(taskId: string, status: TaskStatus): void {
    const task = this.tasks.get(taskId);
    if (task) task.status = status;
  }
}

export interface CvTestContext {
  authRepo: InMemoryAuthRepository;
  profilesRepo: InMemoryProfilesRepository;
  profilesService: ProfilesService;
  auditRepo: InMemoryAuditRepository;
  authService: AuthService;
  cvRepo: InMemoryCvRepository;
  cvStorage: InMemoryCvStorage;
  taskQueue: InMemoryCvTaskQueue;
  cvService: CvService;
  cvUploadRateLimiter: CvUploadRateLimiter;
  app: Express;
  clock: Date;
}

export function createCvTestContext(options: {
  uploadRateLimiter?: CvUploadRateLimiter;
} = {}): CvTestContext {
  const clock = new Date('2026-12-29T12:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const profilesRepo = new InMemoryProfilesRepository(
    (userId) => authRepo.users.find((user) => user.id === userId)?.email ?? null,
  );
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const auditService = createAuditService(auditRepo);
  const notifier = new RecordingCompanyVerificationNotifier();
  const profilesService = createProfilesService(profilesRepo, {
    audit: auditService,
    notifications: notifier,
    frontendUrl: 'https://app.bridge.id',
    now: () => clock,
  });
  const authService = createAuthService(authRepo, {
    jwtSecret: CV_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: CV_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: CV_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    profileInitializer: profilesService,
    now: () => clock,
  });
  const cvRepo = new InMemoryCvRepository(async (userId) => {
    const profile = await profilesRepo.findSeekerProfileByUserId(userId);
    return profile?.id ?? null;
  });
  const cvStorage = new InMemoryCvStorage();
  const taskQueue = new InMemoryCvTaskQueue();
  const cvService = createCvService(cvRepo, {
    storage: cvStorage,
    taskQueue,
    signedUrlTtlSeconds: 300,
    now: () => clock,
    profileMerger: {
      mergeFromCv: (userId, parsedData) =>
        profilesService.mergeFromCv(userId, parsedData),
    },
  });
  const cvUploadRateLimiter =
    options.uploadRateLimiter ??
    createInMemoryCvUploadRateLimiter({
      maxRequests: CV_TEST_ENV.CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS,
      windowSeconds: CV_TEST_ENV.CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS,
      now: () => clock,
    });
  const app = createApp(CV_TEST_ENV, {
    authService,
    profilesService,
    auditService,
    cvService,
    cvStorage,
    taskQueue,
    cvUploadRateLimiter,
  });
  return {
    authRepo,
    profilesRepo,
    profilesService,
    auditRepo,
    authService,
    cvRepo,
    cvStorage,
    taskQueue,
    cvService,
    cvUploadRateLimiter,
    app,
    clock,
  };
}

export async function seedCvSeeker(
  ctx: CvTestContext,
  email: string,
  options: { createProfile?: boolean } = {},
): Promise<{ user: { id: string; email: string }; auth: TestAuthCookies }> {
  const user = await seedTestUser(ctx.authRepo, email, 'seeker');
  if (options.createProfile !== false) {
    await ctx.profilesService.initializeProfileForUser({
      id: user.id,
      email: user.email,
      role: 'seeker',
    });
  }
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth };
}

export async function seedCvEmployer(
  ctx: CvTestContext,
  email: string,
): Promise<{ user: { id: string; email: string }; auth: TestAuthCookies }> {
  const user = await seedTestUser(ctx.authRepo, email, 'employer');
  await ctx.profilesService.initializeProfileForUser({
    id: user.id,
    email: user.email,
    role: 'employer',
  });
  const auth = await loginTestUser(ctx.app, email);
  return { user, auth };
}

export type { InMemoryCvUploadRateLimiter };
