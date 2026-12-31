import type { Logger } from 'pino';
import { loadWorkerConfig, type WorkerEnv } from '@bridge/config';
import {
  createDatabaseClient,
  type DatabaseClient,
} from '@bridge/database';
import type { EmailProvider } from '@bridge/notifications';
import { createEmailProviderFromEnv } from '@bridge/notifications';
import { createLazyTaskQueue, type TaskHandlers } from '@bridge/queue';
import { createTaskLoggerAdapter, createWorkerLogger } from '../logger.js';
import {
  createAiClientFromEnv,
  type AiClient,
  type FileStorage,
  type TaskQueuePort,
} from '@bridge/shared';
import { createCloudinaryStorageFromEnv } from '@bridge/storage';
import { createPrismaWorkerTaskRepository } from './prisma-repository.js';
import type { WorkerHandlerDependencies, WorkerTaskRepository } from './ports.js';
import { permanentTaskError } from './errors.js';
import { runParseCv } from './parse-cv.js';
import { runBuildCv } from './build-cv.js';
import { runEmbedCv } from './embed-cv.js';
import { runEmbedJob } from './embed-job.js';
import { runAnalyzeJob } from './analyze-job.js';
import { runMatch } from './match.js';
import { runDraftCoverLetter } from './draft-cover-letter.js';
import { runAnalyzeCv } from './analyze-cv.js';
import { runAssessJobRisk } from './assess-job-risk.js';
import { runClassifyClaims } from './classify-claims.js';
import { runSendEvidenceRequest } from './send-evidence-request.js';
import { runAgentAction } from './agent-action.js';
import {
  createDailyRiskScheduler,
  type DailyRiskScheduler,
} from '../risk-scheduler.js';

export interface HandlerResolver {
  getRepo(): WorkerTaskRepository;
  getAiClient(): AiClient;
  getStorage(): FileStorage;
  getStorageOptional(): FileStorage | undefined;
  getTaskQueue(): TaskQueuePort;
  getTaskQueueOptional(): TaskQueuePort | undefined;
  getEmailProvider(): EmailProvider;
  getEmailProviderOptional(): EmailProvider | undefined;
  getLogger(): Logger | undefined;
  getNow(): () => Date;
  getFrontendUrl(): string;
  close(): Promise<void>;
}

export function createHandlerResolver(
  dependencies: WorkerHandlerDependencies = {},
): HandlerResolver {
  let cachedEnv: WorkerEnv | null = dependencies.env ?? null;
  let cachedLogger: Logger | null | undefined = dependencies.logger;
  let cachedPrisma: DatabaseClient | null = dependencies.prisma ?? null;
  let ownsPrisma = false;
  let cachedQueue: TaskQueuePort | null = dependencies.taskQueue ?? null;
  let ownsQueue = false;
  let cachedAiClient: AiClient | null = dependencies.aiClient ?? null;
  let cachedStorage: FileStorage | null = dependencies.storage ?? null;
  let cachedEmailProvider: EmailProvider | null = dependencies.emailProvider ?? null;
  let cachedRepo: WorkerTaskRepository | null = null;

  const now = dependencies.now ?? (() => new Date());

  function getEnv(): WorkerEnv {
    if (!cachedEnv) {
      cachedEnv = loadWorkerConfig();
    }
    return cachedEnv;
  }

  function getLogger(): Logger | undefined {
    if (cachedLogger === undefined) {
      cachedLogger = createWorkerLogger(getEnv());
    }
    return cachedLogger ?? undefined;
  }

  function getPrisma(): DatabaseClient {
    if (cachedPrisma) return cachedPrisma;
    const env = getEnv();
    if (!env.DATABASE_URL) {
      throw permanentTaskError(
        'DATABASE_NOT_CONFIGURED',
        'DATABASE_URL belum dikonfigurasi untuk worker',
      );
    }
    cachedPrisma = createDatabaseClient({ connectionString: env.DATABASE_URL });
    ownsPrisma = true;
    return cachedPrisma;
  }

  function getRepo(): WorkerTaskRepository {
    if (cachedRepo) return cachedRepo;
    if (dependencies.repository) {
      cachedRepo = dependencies.repository as WorkerTaskRepository;
      return cachedRepo;
    }
    cachedRepo = createPrismaWorkerTaskRepository(getPrisma);
    return cachedRepo;
  }

  function getAiClient(): AiClient {
    if (cachedAiClient) return cachedAiClient;
    cachedAiClient = createAiClientFromEnv(getEnv());
    return cachedAiClient;
  }

  function getStorage(): FileStorage {
    if (cachedStorage) return cachedStorage;
    try {
      cachedStorage = createCloudinaryStorageFromEnv(getEnv());
      return cachedStorage;
    } catch (error) {
      if (error instanceof Error && error.name === 'StorageError') {
        throw permanentTaskError('STORAGE_NOT_CONFIGURED', error.message);
      }
      throw error;
    }
  }

  function getStorageOptional(): FileStorage | undefined {
    try {
      return getStorage();
    } catch {
      return undefined;
    }
  }

  function getTaskQueue(): TaskQueuePort {
    if (cachedQueue) return cachedQueue;
    cachedQueue = createLazyTaskQueue({
      redisUrl: getEnv().REDIS_URL,
      logger: createTaskLoggerAdapter(getLogger() ?? createWorkerLogger(getEnv())),
    });
    ownsQueue = true;
    return cachedQueue;
  }

  function getTaskQueueOptional(): TaskQueuePort | undefined {
    if (cachedQueue) return cachedQueue;
    if (!dependencies.taskQueue && !dependencies.env && !process.env.REDIS_URL) {
      return undefined;
    }
    return getTaskQueue();
  }

  function getEmailProvider(): EmailProvider {
    if (cachedEmailProvider) return cachedEmailProvider;
    try {
      cachedEmailProvider = createEmailProviderFromEnv(getEnv());
      return cachedEmailProvider;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Penyedia email gagal dikonfigurasi';
      throw permanentTaskError('EMAIL_PROVIDER_NOT_CONFIGURED', message);
    }
  }

  function getEmailProviderOptional(): EmailProvider | undefined {
    if (cachedEmailProvider) return cachedEmailProvider;
    try {
      return getEmailProvider();
    } catch {
      return undefined;
    }
  }

  function getFrontendUrl(): string {
    return (dependencies.env?.FRONTEND_URL ?? getEnv().FRONTEND_URL).replace(/\/+$/, '');
  }

  async function close(): Promise<void> {
    if (ownsQueue && cachedQueue?.close) {
      await cachedQueue.close().catch(() => undefined);
      cachedQueue = null;
      ownsQueue = false;
    }
    if (ownsPrisma && cachedPrisma) {
      await cachedPrisma.$disconnect().catch(() => undefined);
      cachedPrisma = null;
      ownsPrisma = false;
    }
  }

  return {
    getRepo,
    getAiClient,
    getStorage,
    getStorageOptional,
    getTaskQueue,
    getTaskQueueOptional,
    getEmailProvider,
    getEmailProviderOptional,
    getLogger,
    getNow: () => now,
    getFrontendUrl,
    close,
  };
}

function createConcurrencyLimiter(limit: number) {
  let active = 0;
  const waiters: Array<() => void> = [];

  async function acquire(): Promise<void> {
    if (active < limit) {
      active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  }

  function release(): void {
    const next = waiters.shift();
    if (next) {
      next();
      return;
    }
    active -= 1;
  }

  return {
    async run<T>(task: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await task();
      } finally {
        release();
      }
    },
  };
}

function buildHandlers(resolver: HandlerResolver, dependencies: WorkerHandlerDependencies): TaskHandlers {
  const requestedMatchConcurrency =
    dependencies.matchConcurrency ?? dependencies.env?.MATCH_WORKER_CONCURRENCY ?? 2;
  const matchLimiter = createConcurrencyLimiter(
    Number.isInteger(requestedMatchConcurrency) && requestedMatchConcurrency > 0
      ? requestedMatchConcurrency
      : 2,
  );
  return {
    parse_cv: (payload, context) =>
      runParseCv(payload, context, {
        repo: resolver.getRepo(),
        storage: resolver.getStorage(),
        aiClient: resolver.getAiClient(),
        logger: resolver.getLogger(),
      }),

    build_cv: (payload, context) =>
      runBuildCv(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        logger: resolver.getLogger(),
      }),

    embed_cv: (payload, context) =>
      runEmbedCv(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        taskQueue: resolver.getTaskQueueOptional(),
        logger: resolver.getLogger(),
      }),

    analyze_job: (payload, context) =>
      runAnalyzeJob(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        logger: resolver.getLogger(),
      }),

    embed_job: (payload, context) =>
      runEmbedJob(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        taskQueue: resolver.getTaskQueueOptional(),
        logger: resolver.getLogger(),
      }),

    match: (payload, context) =>
      matchLimiter.run(() =>
        runMatch(payload, context, {
          repo: resolver.getRepo(),
          aiClient: resolver.getAiClient(),
          logger: resolver.getLogger(),
          now: resolver.getNow(),
          ...(dependencies.thresholdMandatory !== undefined
            ? { thresholdMandatory: dependencies.thresholdMandatory }
            : dependencies.env?.MANDATORY_SCORE_THRESHOLD !== undefined
              ? { thresholdMandatory: dependencies.env.MANDATORY_SCORE_THRESHOLD }
              : {}),
          ...(dependencies.preselectN !== undefined
            ? { preselectN: dependencies.preselectN }
            : dependencies.env?.PRESELECT_N !== undefined
              ? { preselectN: dependencies.env.PRESELECT_N }
              : {}),
          ...(dependencies.similarityThreshold !== undefined
            ? { similarityThreshold: dependencies.similarityThreshold }
            : dependencies.env?.SIMILARITY_THRESHOLD !== undefined
              ? { similarityThreshold: dependencies.env.SIMILARITY_THRESHOLD }
              : {}),
        }),
      ),

    draft_cover_letter: (payload, context) =>
      runDraftCoverLetter(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        logger: resolver.getLogger(),
        now: resolver.getNow(),
      }),

    analyze_cv: (payload, context) =>
      runAnalyzeCv(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        storage: resolver.getStorageOptional(),
        logger: resolver.getLogger(),
      }),

    assess_job_risk: (payload, context) =>
      runAssessJobRisk(payload, context, {
        repo: resolver.getRepo(),
        logger: resolver.getLogger(),
        now: resolver.getNow(),
      }),

    classify_claims: (payload, context) =>
      runClassifyClaims(payload, context, {
        repo: resolver.getRepo(),
        aiClient: resolver.getAiClient(),
        storage: resolver.getStorageOptional(),
        logger: resolver.getLogger(),
      }),

    send_evidence_request: (payload, context) =>
      runSendEvidenceRequest(payload, context, {
        repo: resolver.getRepo(),
        emailProvider: resolver.getEmailProviderOptional(),
        frontendUrl: resolver.getFrontendUrl(),
        logger: resolver.getLogger(),
        now: resolver.getNow(),
      }),

    agent_action: (payload, context) =>
      runAgentAction(payload, context, {
        repo: resolver.getRepo(),
        taskQueue: resolver.getTaskQueueOptional(),
        emailProvider: resolver.getEmailProviderOptional(),
        frontendUrl: resolver.getFrontendUrl(),
        logger: resolver.getLogger(),
        now: resolver.getNow(),
      }),
  };
}

/**
 * Registri lengkap 12 handler tugas `apps/worker` (T-CV-03/05/06, T-LOW-04/05,
 * T-MAT-07, T-GJR-03, T-LAM-03, T-AST-02, T-CLM-02/04, T-AGT-06).
 *
 * Dependensi (Prisma, AiClient, storage, antrean, email) dibuat secara lazy
 * saat tugas benar-benar diproses sehingga worker dapat start tanpa koneksi
 * AI/DB bila belum ada job.
 */
export function createWorkerHandlers(
  dependencies: WorkerHandlerDependencies = {},
): TaskHandlers {
  const resolver = createHandlerResolver(dependencies);
  return buildHandlers(resolver, dependencies);
}

export interface WorkerHandlersRuntime {
  handlers: TaskHandlers;
  close(): Promise<void>;
  /** Scheduler harian assess_job_risk (null bila antrean tidak dikonfigurasi). */
  createRiskScheduler(options?: { scheduleHour?: number }): DailyRiskScheduler | null;
}

/**
 * Varian runtime yang menyediakan `close()` untuk memutus koneksi Prisma dan
 * antrean yang dibuat oleh handler saat shutdown graceful.
 */
export function createWorkerHandlersRuntime(options: {
  env: WorkerEnv;
  logger: Logger;
  dependencies?: Omit<WorkerHandlerDependencies, 'env' | 'logger'>;
}): WorkerHandlersRuntime {
  const dependencies: WorkerHandlerDependencies = {
    ...options.dependencies,
    env: options.env,
    logger: options.logger,
  };
  const resolver = createHandlerResolver(dependencies);
  return {
    handlers: buildHandlers(resolver, dependencies),
    close: () => resolver.close(),
    createRiskScheduler(options = {}) {
      const taskQueue = resolver.getTaskQueueOptional();
      if (!taskQueue) return null;
      return createDailyRiskScheduler({
        listOpenJobs: () => resolver.getRepo().listOpenJobs(),
        taskQueue,
        now: resolver.getNow(),
        logger: resolver.getLogger(),
        ...(options.scheduleHour !== undefined
          ? { scheduleHour: options.scheduleHour }
          : {}),
      });
    },
  };
}

export type {
  WorkerHandlerDependencies,
  WorkerTaskRepository,
} from './ports.js';
export { createPrismaWorkerTaskRepository } from './prisma-repository.js';
export { runParseCv } from './parse-cv.js';
export { runBuildCv } from './build-cv.js';
export { runEmbedCv } from './embed-cv.js';
export { runEmbedJob } from './embed-job.js';
export { runAnalyzeJob } from './analyze-job.js';
export { runMatch } from './match.js';
export { runDraftCoverLetter } from './draft-cover-letter.js';
export { runAnalyzeCv } from './analyze-cv.js';
export { runAssessJobRisk } from './assess-job-risk.js';
export { runClassifyClaims } from './classify-claims.js';
export { runSendEvidenceRequest } from './send-evidence-request.js';
export { runAgentAction } from './agent-action.js';
export { extractCvText, extractTextFromDocx, extractTextFromPdf } from './extract-cv-text.js';
