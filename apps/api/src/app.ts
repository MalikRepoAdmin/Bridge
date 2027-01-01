import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pino, {
  type DestinationStream,
  type Logger,
  type LoggerOptions,
} from 'pino';
import { pinoHttp } from 'pino-http';
import type { AppEnv } from '@bridge/config';
import {
  AlertManager,
  AppError,
  MetricsRegistry,
  createAiClientFromEnv,
  type AiClient,
  type EmailDeliveryOutbox,
  type FileStorage,
  type NotificationPort,
  type TaskQueuePort,
} from '@bridge/shared';
import {
  createAuthService,
  createAccountService,
  createAdminUserService,
  type AccountService,
  type AdminUserService,
  type AuthRateLimiter,
  type AuthService,
  type LoginRateLimiter,
} from '@bridge/auth';
import {
  createAuditLogQueryService,
  createAuditService,
  type AuditLogQueryService,
  type AuditRecorder,
  type AuditService,
} from '@bridge/core/audit';
import {
  createApplicationsService,
  type ApplicationRateLimiter,
  type ApplicationsService,
} from '@bridge/core/applications';
import {
  createAgentService,
  type AgentRunRateLimiter,
  type AgentService,
} from '@bridge/core/agent';
import {
  createAssistantService,
  type AiQuotaService,
  type AssistantService,
} from '@bridge/core/assistant';
import {
  createAnalyticsService,
  type AnalyticsService,
} from '@bridge/core/analytics';
import {
  createClaimsService,
  type ClaimsService,
  type EvidenceRateLimiter,
} from '@bridge/core/claims';
import { createCvService, type CvService, type CvUploadRateLimiter } from '@bridge/core/cv';
import { createJobsService, type JobAnalyzeRateLimiter, type JobsService, type PublicJobsRateLimiter } from '@bridge/core/jobs';
import {
  createJobModerationService,
  type JobModerationService,
} from '@bridge/core/jobs';
import {
  createMatchingRankingService,
  type MatchingRankingService,
} from '@bridge/core/matching';
import {
  createProfilesService,
  type CompanyLogoStorage,
  type ProfilesService,
} from '@bridge/core/profiles';
import {
  createRiskModerationService,
  type RiskModerationService,
} from '@bridge/core/risk';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  createEmailProviderFromEnv,
  createInAppNotificationService,
  createNotificationService,
  createPrismaNotificationRepository,
  type EmailDedupeStore,
  type InAppNotificationService,
  type NotificationLogger,
} from '@bridge/notifications';
import {
  createLazyEmailDeliveryOutbox,
  createLazyTaskQueue,
  type TaskLogger,
} from '@bridge/queue';
import { createCloudinaryStorageFromEnv } from '@bridge/storage';
import { requestIdMiddleware } from './http/middleware/request-id.js';
import { notFoundHandler } from './http/middleware/not-found.js';
import { errorHandler } from './http/middleware/error-handler.js';
import { csrfProtection } from './http/middleware/csrf.js';
import { httpObservabilityMiddleware } from './http/middleware/http-metrics.js';
import { healthRouter } from './http/routes/health.js';
import { metricsRouter } from './http/routes/metrics.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createPrismaAuthRepository } from './modules/auth/prisma-repository.js';
import { createInMemoryAuthRateLimiter } from './modules/auth/in-memory-auth-rate-limiter.js';
import { createRedisAuthRateLimiter } from './modules/auth/redis-auth-rate-limiter.js';
import { createRedisLoginRateLimiter } from './modules/auth/redis-login-rate-limiter.js';
import { createPrismaAuditRepository } from './modules/audit/prisma-repository.js';
import { createAuditRouter } from './modules/audit/audit.routes.js';
import { createTasksRouter } from './modules/tasks/tasks.routes.js';
import { createNotificationsRouter } from './modules/notifications/notifications.routes.js';
import { createRedisEmailDedupeStore } from './modules/notifications/redis-email-dedupe-store.js';
import { createProfilesRouter } from './modules/profiles/profiles.routes.js';
import { createPrismaProfilesRepository } from './modules/profiles/prisma-repository.js';
import { createTriggeredCompanyVerificationNotifier } from './modules/profiles/notification-adapter.js';
import { createJobsRouter } from './modules/jobs/jobs.routes.js';
import { createPrismaJobsRepository } from './modules/jobs/prisma-repository.js';
import { createMatchingRouter } from './modules/matching/matching.routes.js';
import { createPrismaMatchingRepository } from './modules/matching/prisma-repository.js';
import { createApplicationsRouter } from './modules/applications/applications.routes.js';
import { createPrismaApplicationsRepository } from './modules/applications/prisma-repository.js';
import { createTriggeredApplicationNotifier } from './modules/applications/notification-adapter.js';
import { createInMemoryApplicationRateLimiter } from './modules/applications/in-memory-application-rate-limiter.js';
import { createRedisApplicationRateLimiter } from './modules/applications/redis-application-rate-limiter.js';
import { createInMemoryPublicJobsRateLimiter } from './modules/jobs/in-memory-public-jobs-rate-limiter.js';
import { createRedisPublicJobsRateLimiter } from './modules/jobs/redis-public-jobs-rate-limiter.js';
import { createInMemoryJobAnalyzeRateLimiter } from './modules/jobs/in-memory-job-analyze-rate-limiter.js';
import { createRedisJobAnalyzeRateLimiter } from './modules/jobs/redis-job-analyze-rate-limiter.js';
import { createCvRouter } from './modules/cv/cv.routes.js';
import { createPrismaCvRepository } from './modules/cv/prisma-repository.js';
import { createInMemoryCvUploadRateLimiter } from './modules/cv/in-memory-cv-rate-limiter.js';
import { createRedisCvUploadRateLimiter } from './modules/cv/redis-cv-rate-limiter.js';
import { createClaimsRouter } from './modules/claims/claims.routes.js';
import { createPrismaClaimsRepository } from './modules/claims/prisma-repository.js';
import { createTriggeredClaimNotifier } from './modules/claims/notification-adapter.js';
import { createInMemoryEvidenceRateLimiter } from './modules/claims/in-memory-evidence-rate-limiter.js';
import { createRedisEvidenceRateLimiter } from './modules/claims/redis-evidence-rate-limiter.js';
import { createRiskRouter } from './modules/risk/risk.routes.js';
import { createPrismaRiskRepository } from './modules/risk/prisma-repository.js';
import { createAgentRouter } from './modules/agent/agent.routes.js';
import { createPrismaAgentRepository } from './modules/agent/prisma-repository.js';
import { createAiAgentProposer } from './modules/agent/ai-proposer.js';
import { createAgentToolServices } from './modules/agent/tool-services.js';
import { createTriggeredAgentNotifier } from './modules/agent/notification-adapter.js';
import { createInMemoryAgentRunRateLimiter } from './modules/agent/in-memory-agent-run-rate-limiter.js';
import { createRedisAgentRunRateLimiter } from './modules/agent/redis-agent-run-rate-limiter.js';
import { createApiAlertManager } from './observability/alerts.js';
import { createPrismaAccountRepository } from './modules/account/prisma-repository.js';
import { createAccountRouter } from './modules/account/account.routes.js';
import {
  createPrismaAdminUserRepository,
  createPrismaJobModerationRepository,
} from './modules/admin/prisma-repository.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import {
  createTriggeredAdminUserNotifier,
  createTriggeredJobModerationNotifier,
} from './modules/admin/notification-adapter.js';
import { createPrismaAssistantRepository } from './modules/assistant/prisma-repository.js';
import { createAssistantRouter } from './modules/assistant/assistant.routes.js';
import { createInMemoryAiQuota } from './modules/assistant/in-memory-ai-quota.js';
import { createRedisAiQuota } from './modules/assistant/redis-ai-quota.js';
import { createApiAiUsageRecorder } from './modules/assistant/usage-recorder.js';
import { createPrismaAnalyticsRepository } from './modules/analytics/prisma-repository.js';
import { createAnalyticsRouter } from './modules/analytics/analytics.routes.js';

export function createLogger(env: AppEnv, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: env.LOG_LEVEL,
    base: { service: env.APP_NAME },
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: {
      paths: [
        'password',
        'token',
        'secret',
        'authorization',
        'cookie',
        '*.password',
        '*.token',
        '*.secret',
        '*.authorization',
        '*.cookie',
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        'headers.authorization',
        'headers.cookie',
      ],
      censor: '[REDACTED]',
    },
  };

  return destination ? pino(options, destination) : pino(options);
}

export function createTaskLogger(logger: Logger): TaskLogger {
  return {
    debug: (data, message) => logger.debug(data, message),
    info: (data, message) => logger.info(data, message),
    warn: (data, message) => logger.warn(data, message),
    error: (data, message) => logger.error(data, message),
  };
}

export function createNotificationLogger(logger: Logger): NotificationLogger {
  return {
    debug: (data, message) => logger.debug(data, message),
    info: (data, message) => logger.info(data, message),
    warn: (data, message) => logger.warn(data, message),
    error: (data, message) => logger.error(data, message),
  };
}

export interface CreateAppDependencies {
  authService?: AuthService;
  auditService?: AuditRecorder;
  auditLogQueryService?: AuditLogQueryService;
  profilesService?: ProfilesService;
  jobsService?: JobsService;
  matchingRankingService?: MatchingRankingService;
  applicationsService?: ApplicationsService;
  claimsService?: ClaimsService;
  riskModerationService?: RiskModerationService;
  agentService?: AgentService;
  accountService?: AccountService;
  adminUserService?: AdminUserService;
  jobModerationService?: JobModerationService;
  assistantService?: AssistantService;
  analyticsService?: AnalyticsService;
  aiQuotaService?: AiQuotaService;
  aiClient?: AiClient;
  cvService?: CvService;
  cvStorage?: FileStorage;
  loginRateLimiter?: LoginRateLimiter;
  authRateLimiter?: AuthRateLimiter;
  publicJobsRateLimiter?: PublicJobsRateLimiter;
  jobAnalyzeRateLimiter?: JobAnalyzeRateLimiter;
  cvUploadRateLimiter?: CvUploadRateLimiter;
  applicationRateLimiter?: ApplicationRateLimiter;
  evidenceRateLimiter?: EvidenceRateLimiter;
  agentRunRateLimiter?: AgentRunRateLimiter;
  notificationService?: NotificationPort;
  inAppNotificationService?: InAppNotificationService;
  emailOutbox?: EmailDeliveryOutbox;
  emailDedupeStore?: EmailDedupeStore;
  taskQueue?: TaskQueuePort;
  metricsRegistry?: MetricsRegistry;
  alertManager?: AlertManager;
  logger?: Logger;
}

export function createApp(env: AppEnv, deps: CreateAppDependencies = {}): Express {
  const app = express();
  app.disable('x-powered-by');

  const logger = deps.logger ?? createLogger(env);
  const metricsRegistry =
    deps.metricsRegistry ?? new MetricsRegistry({ service: env.APP_NAME });
  const alertManager =
    deps.alertManager ?? createApiAlertManager(env, metricsRegistry, logger);

  // 1. Request ID paling awal agar dipakai logger dan semua respons.
  app.use(requestIdMiddleware);

  // 2. Log terstruktur JSON yang menyertakan field kanonik (NFR-OBS-01).
  app.use(
    pinoHttp({
      logger,
      genReqId: (rawReq) => (rawReq as { requestId?: string }).requestId ?? 'unknown',
      customProps: (rawReq, rawRes) => {
        const req = rawReq as unknown as Request;
        const res = rawRes as unknown as Response;
        const errorCode = res.locals?.errorCode;
        const receivedAt = typeof req.receivedAt === 'number' ? req.receivedAt : Date.now();

        return {
          request_id: req.requestId ?? 'unknown',
          ...(req.user?.id ? { user_id: req.user.id } : {}),
          duration_ms: Math.max(0, Date.now() - receivedAt),
          ...(typeof errorCode === 'string' ? { error_code: errorCode } : {}),
          status: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'failed' : 'success',
        };
      },
      serializers: {
        req: (rawReq: { method?: string; url?: string }) => {
          const rawPath = (rawReq.url ?? '').split('?')[0] ?? '';
          const path = rawPath.replace(
            /^(\/api\/v1\/evidence\/)[^/]+/,
            '$1[REDACTED]',
          );
          return {
            method: rawReq.method,
            path,
          };
        },
        res: (rawRes: { statusCode?: number }) => ({
          status_code: rawRes.statusCode,
        }),
      },
      customLogLevel: (req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );

  // 3. Metrik latensi/galat API + evaluasi alert laju galat.
  app.use(
    httpObservabilityMiddleware({
      registry: metricsRegistry,
      alerts: alertManager,
    }),
  );

  // 4. Header keamanan standar dan CORS allowlist (NFR-SEC-09).
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(AppError.forbidden('Asal permintaan tidak diizinkan'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-ID'],
      exposedHeaders: ['X-Request-ID', 'Retry-After'],
    }),
  );

  // 5. Parser cookie & JSON global (upload multipart CV ditangani terpisah di modul CV).
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // 6. Proteksi CSRF double-submit untuk request yang mengubah state (NFR-SEC-09).
  // Endpoint publik /evidence/{token} tidak memakai cookie sesi (referensi tanpa akun).
  app.use(csrfProtection({ exemptPathPrefixes: ['/api/v1/evidence/'] }));

  // 7. Routes.
  app.use(healthRouter(env.APP_NAME));
  app.use(metricsRouter(metricsRegistry));

  let prisma: DatabaseClient | undefined;
  const getPrisma = (): DatabaseClient =>
    (prisma ??= createDatabaseClient({ connectionString: env.DATABASE_URL }));

  let notificationService = deps.notificationService;
  let emailOutbox = deps.emailOutbox;
  let emailDedupeStore = deps.emailDedupeStore;
  const getNotificationService = (): NotificationPort => {
    if (!notificationService) {
      emailDedupeStore ??= createRedisEmailDedupeStore({
        redisUrl: env.REDIS_URL,
        onError: (error) => {
          logger.warn(
            {
              event: 'email_dedupe_error',
              error_name: error instanceof Error ? error.name : 'UnknownError',
              error_message: error instanceof Error ? error.message : String(error),
            },
            'email_dedupe_error',
          );
        },
      });
      emailOutbox ??= createLazyEmailDeliveryOutbox({
        redisUrl: env.REDIS_URL,
        attempts: env.EMAIL_OUTBOX_RETRY_ATTEMPTS,
        backoffMs: env.EMAIL_OUTBOX_RETRY_BACKOFF_MS,
        logger: createTaskLogger(logger),
      });
      notificationService = createNotificationService({
        provider: createEmailProviderFromEnv(env),
        repository: createPrismaNotificationRepository(getPrisma()),
        logger: createNotificationLogger(logger),
        dedupe: {
          store: emailDedupeStore,
          windowSeconds: env.EMAIL_DEDUPE_WINDOW_SECONDS,
        },
        outbox: emailOutbox,
      });
    }
    return notificationService;
  };

  let authService = deps.authService;
  let auditService = deps.auditService as AuditService | undefined;
  let auditLogQueryService = deps.auditLogQueryService;
  const getAuditService = (): AuditService =>
    (auditService ??= createAuditService(createPrismaAuditRepository(getPrisma())));
  const getAuditLogQueryService = (): AuditLogQueryService => {
    if (deps.auditLogQueryService) return deps.auditLogQueryService;
    const audit = getAuditService();
    if (typeof audit.list === 'function') {
      const list = audit.list;
      return { list: (query) => list(query) };
    }
    return (auditLogQueryService ??= createAuditLogQueryService(
      createPrismaAuditRepository(getPrisma()),
    ));
  };

  let cvStorage = deps.cvStorage;
  const getCvStorage = (): FileStorage => {
    cvStorage ??= createCloudinaryStorageFromEnv(env);
    return cvStorage;
  };
  const lazyLogoStorage: CompanyLogoStorage = {
    async uploadLogo(input) {
      const storage = getCvStorage();
      if (typeof storage.uploadPublic !== 'function') {
        throw new Error('Storage aktif tidak mendukung unggah logo publik');
      }
      const uploaded = await storage.uploadPublic(input.buffer, {
        companyId: input.companyId,
        originalName: input.originalName,
        mimeType: input.mimeType,
      });
      return { url: uploaded.url };
    },
  };

  const profilesService: ProfilesService =
    deps.profilesService ??
    createProfilesService(createPrismaProfilesRepository(getPrisma), {
      audit: {
        record: (input) => getAuditService().record(input),
      },
      notifications: createTriggeredCompanyVerificationNotifier(
        getNotificationService,
        createNotificationLogger(logger),
      ),
      logoStorage: lazyLogoStorage,
      frontendUrl: env.FRONTEND_URL,
    });

  if (!authService) {
    const loginRateLimiter =
      deps.loginRateLimiter ??
      createRedisLoginRateLimiter({
        redisUrl: env.REDIS_URL,
        maxFailures: env.LOGIN_MAX_FAILED_ATTEMPTS,
        windowSeconds: env.LOGIN_FAILURE_WINDOW_SECONDS,
        onError: (error) => {
          logger.warn(
            {
              event: 'login_rate_limiter_error',
              error_name: error instanceof Error ? error.name : 'UnknownError',
              error_message: error instanceof Error ? error.message : String(error),
            },
            'login_rate_limiter_error',
          );
        },
      });
    authService = createAuthService(createPrismaAuthRepository(getPrisma()), {
      jwtSecret: env.JWT_SECRET,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
      audit: getAuditService(),
      rateLimiter: loginRateLimiter,
      notifications: getNotificationService(),
      profileInitializer: profilesService,
      frontendUrl: env.FRONTEND_URL,
      passwordResetTokenTtlSeconds: env.PASSWORD_RESET_TOKEN_TTL_SECONDS,
    });
  }

  const authRateLimiter =
    deps.authRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryAuthRateLimiter({
          maxRequests: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
        })
      : createRedisAuthRateLimiter({
          redisUrl: env.REDIS_URL,
          maxRequests: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.AUTH_RATE_LIMIT_WINDOW_SECONDS,
          onError: (error) => {
            logger.warn(
              {
                event: 'auth_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'auth_rate_limiter_error',
            );
          },
        }));

  app.use(
    '/api/v1/auth',
    createAuthRouter(authService, env, { authRateLimiter }),
  );

  const inAppNotificationService =
    deps.inAppNotificationService ??
    createInAppNotificationService(createPrismaNotificationRepository(getPrisma()));
  app.use(
    '/api/v1/me/notifications',
    createNotificationsRouter(inAppNotificationService, authService),
  );

  const taskQueue =
    deps.taskQueue ??
    createLazyTaskQueue({
      redisUrl: env.REDIS_URL,
      logger: createTaskLogger(logger),
    });
  const publicJobsRateLimiter =
    deps.publicJobsRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryPublicJobsRateLimiter({
          maxRequests: env.PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS,
        })
      : createRedisPublicJobsRateLimiter({
          redisUrl: env.REDIS_URL,
          maxRequests: env.PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS,
          onError: (error) => {
            logger.warn(
              {
                event: 'public_jobs_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'public_jobs_rate_limiter_error',
            );
          },
        }));
  const jobAnalyzeRateLimiter =
    deps.jobAnalyzeRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryJobAnalyzeRateLimiter({
          maxRequests: env.JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS,
        })
      : createRedisJobAnalyzeRateLimiter({
          redisUrl: env.REDIS_URL,
          maxRequests: env.JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS,
          onError: (error) => {
            logger.warn(
              {
                event: 'job_analyze_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'job_analyze_rate_limiter_error',
            );
          },
        }));
  const cvUploadRateLimiter =
    deps.cvUploadRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryCvUploadRateLimiter({
          maxRequests: env.CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS,
        })
      : createRedisCvUploadRateLimiter({
          redisUrl: env.REDIS_URL,
          maxRequests: env.CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS,
          windowSeconds: env.CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS,
          onError: (error) => {
            logger.warn(
              {
                event: 'cv_upload_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'cv_upload_rate_limiter_error',
            );
          },
        }));
  const lazyCvStorage: FileStorage = {
    uploadPrivate: (buffer, meta) => getCvStorage().uploadPrivate(buffer, meta),
    getSignedUrl: (key, ttlSec) => getCvStorage().getSignedUrl(key, ttlSec),
    delete: (key) => getCvStorage().delete(key),
    downloadPrivate: (key) => {
      const storage = getCvStorage();
      if (!storage.downloadPrivate) {
        throw new Error('downloadPrivate tidak didukung oleh storage aktif');
      }
      return storage.downloadPrivate(key);
    },
  };
  const cvService: CvService =
    deps.cvService ??
    createCvService(createPrismaCvRepository(getPrisma), {
      storage: lazyCvStorage,
      taskQueue,
      signedUrlTtlSeconds: env.SIGNED_URL_TTL_SECONDS,
      profileMerger: {
        mergeFromCv: (userId, parsedData) =>
          profilesService.mergeFromCv(userId, parsedData),
      },
    });
  const jobsService: JobsService =
    deps.jobsService ??
    createJobsService(createPrismaJobsRepository(getPrisma), {
      audit: {
        record: (input) => getAuditService().record(input),
      },
      taskQueue,
    });
  const matchingRankingService: MatchingRankingService =
    deps.matchingRankingService ??
    createMatchingRankingService(createPrismaMatchingRepository(getPrisma), {
      taskQueue,
    });
  const applicationRateLimiter: ApplicationRateLimiter =
    deps.applicationRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryApplicationRateLimiter()
      : createRedisApplicationRateLimiter({
          redisUrl: env.REDIS_URL,
          onError: (error) => {
            logger.warn(
              {
                event: 'application_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'application_rate_limiter_error',
            );
          },
        }));
  const applicationsService: ApplicationsService =
    deps.applicationsService ??
    createApplicationsService({
      repository: createPrismaApplicationsRepository(getPrisma),
      taskQueue,
      audit: {
        record: (input) => getAuditService().record(input),
      },
      notifier: createTriggeredApplicationNotifier(
        getNotificationService,
        createNotificationLogger(logger),
      ),
      signCvFile: async (fileKey) => {
        const url = await lazyCvStorage.getSignedUrl(fileKey, env.SIGNED_URL_TTL_SECONDS);
        return {
          url,
          expires_at: new Date(Date.now() + env.SIGNED_URL_TTL_SECONDS * 1000).toISOString(),
        };
      },
      frontendUrl: env.FRONTEND_URL,
    });
  const evidenceRateLimiter: EvidenceRateLimiter =
    deps.evidenceRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryEvidenceRateLimiter()
      : createRedisEvidenceRateLimiter({
          redisUrl: env.REDIS_URL,
          onError: (error) => {
            logger.warn(
              {
                event: 'evidence_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'evidence_rate_limiter_error',
            );
          },
        }));
  const claimsService: ClaimsService =
    deps.claimsService ??
    createClaimsService({
      repository: createPrismaClaimsRepository(getPrisma),
      taskQueue,
      audit: {
        record: (input) => getAuditService().record(input),
      },
      notifier: createTriggeredClaimNotifier(
        getNotificationService,
        createNotificationLogger(logger),
      ),
    });
  const riskModerationService: RiskModerationService =
    deps.riskModerationService ??
    createRiskModerationService({
      repository: createPrismaRiskRepository(getPrisma),
      audit: {
        record: (input) => getAuditService().record(input),
      },
    });
  let aiClient = deps.aiClient;
  const getAiClient = (): AiClient =>
    (aiClient ??= createAiClientFromEnv(env));
  const agentRunRateLimiter: AgentRunRateLimiter =
    deps.agentRunRateLimiter ??
    (env.NODE_ENV === 'test'
      ? createInMemoryAgentRunRateLimiter()
      : createRedisAgentRunRateLimiter({
          redisUrl: env.REDIS_URL,
          onError: (error) => {
            logger.warn(
              {
                event: 'agent_run_rate_limiter_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'agent_run_rate_limiter_error',
            );
          },
        }));
  const recordApiAiUsage = createApiAiUsageRecorder({
    logger,
    alertManager,
    metricsRegistry,
    serviceName: env.APP_NAME,
  });
  const agentService: AgentService =
    deps.agentService ??
    createAgentService({
      repository: createPrismaAgentRepository(getPrisma),
      ai: createAiAgentProposer(getAiClient),
      toolServices: createAgentToolServices({
        profilesService,
        cvService,
        jobsService,
        applicationsService,
        claimsService,
        matchingRankingService,
      }),
      audit: {
        record: (input) => getAuditService().record(input),
      },
      taskQueue,
      notifier: createTriggeredAgentNotifier(
        getNotificationService,
        createNotificationLogger(logger),
      ),
      logger: createNotificationLogger(logger),
      onAiUsage: recordApiAiUsage,
    });
  const lazyNotifications: NotificationPort = {
    notifyInApp: (input) => getNotificationService().notifyInApp(input),
    sendEmail: (input) => getNotificationService().sendEmail(input),
  };
  const accountService: AccountService =
    deps.accountService ??
    createAccountService(createPrismaAccountRepository(getPrisma), {
      audit: {
        record: (input) => getAuditService().record(input),
      },
      storage: lazyCvStorage,
      notifications: lazyNotifications,
      logger: createNotificationLogger(logger),
    });
  const adminUserService: AdminUserService =
    deps.adminUserService ??
    createAdminUserService(createPrismaAdminUserRepository(getPrisma), {
      audit: {
        record: (input) => getAuditService().record(input),
      },
      notifier: createTriggeredAdminUserNotifier(
        getNotificationService,
        createNotificationLogger(logger),
      ),
    });
  const jobModerationService: JobModerationService =
    deps.jobModerationService ??
    createJobModerationService(createPrismaJobModerationRepository(getPrisma), {
      audit: {
        record: (input) => getAuditService().record(input),
      },
      notifier: createTriggeredJobModerationNotifier(
        getNotificationService,
        createNotificationLogger(logger),
      ),
    });
  const aiQuotaService: AiQuotaService =
    deps.aiQuotaService ??
    (env.NODE_ENV === 'test'
      ? createInMemoryAiQuota()
      : createRedisAiQuota({
          redisUrl: env.REDIS_URL,
          onError: (error) => {
            logger.warn(
              {
                event: 'ai_quota_redis_error',
                error_name: error instanceof Error ? error.name : 'UnknownError',
                error_message: error instanceof Error ? error.message : String(error),
              },
              'ai_quota_redis_error',
            );
          },
        }));
  const assistantService: AssistantService =
    deps.assistantService ??
    createAssistantService({
      repository: createPrismaAssistantRepository(getPrisma),
      aiClient: {
        post: (path, body, options) => getAiClient().post(path, body, options),
      },
      quota: aiQuotaService,
      taskQueue,
      onAiUsage: recordApiAiUsage,
      logger: createNotificationLogger(logger),
    });
  const analyticsService: AnalyticsService =
    deps.analyticsService ??
    createAnalyticsService(createPrismaAnalyticsRepository(getPrisma));
  app.use('/api/v1/tasks', createTasksRouter(taskQueue, authService));
  app.use(
    '/api/v1',
    createRiskRouter(riskModerationService, authService, { publicJobsRateLimiter }),
  );
  app.use(
    '/api/v1',
    createJobsRouter(jobsService, authService, {
      publicJobsRateLimiter,
      jobAnalyzeRateLimiter,
    }),
  );
  app.use(
    '/api/v1',
    createMatchingRouter(matchingRankingService, authService),
  );
  app.use(
    '/api/v1',
    createApplicationsRouter(applicationsService, authService, {
      rateLimiter: applicationRateLimiter,
    }),
  );
  app.use(
    '/api/v1',
    createClaimsRouter(claimsService, authService, { rateLimiter: evidenceRateLimiter }),
  );
  app.use(
    '/api/v1',
    createAgentRouter(agentService, authService, { rateLimiter: agentRunRateLimiter }),
  );
  app.use(
    '/api/v1',
    createProfilesRouter(profilesService, authService, {
      profileSummary: assistantService,
    }),
  );
  app.use(
    '/api/v1',
    createAuditRouter(
      { list: (query) => getAuditLogQueryService().list(query) },
      authService,
    ),
  );
  app.use(
    '/api/v1',
    createCvRouter(cvService, authService, { cvUploadRateLimiter }),
  );
  app.use('/api/v1', createAccountRouter(accountService, authService));
  app.use(
    '/api/v1',
    createAdminRouter({ adminUserService, jobModerationService, authService }),
  );
  app.use('/api/v1', createAssistantRouter(assistantService, authService));
  app.use('/api/v1', createAnalyticsRouter(analyticsService, authService));
  // Modul berikutnya dipasang di sini: /claims, /analytics, dst.

  // 8. 404 dan error handler harus didaftarkan paling akhir.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
