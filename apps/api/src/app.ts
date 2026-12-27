import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pino, { type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { AppEnv } from '@bridge/config';
import { AppError, type TaskQueuePort } from '@bridge/shared';
import { createAuthService, createPrismaAuthRepository, type AuthService } from '@bridge/auth';
import { createDatabaseClient } from '@bridge/database';
import { createLazyTaskQueue, type TaskLogger } from '@bridge/queue';
import { requestIdMiddleware } from './http/middleware/request-id.js';
import { notFoundHandler } from './http/middleware/not-found.js';
import { errorHandler } from './http/middleware/error-handler.js';
import { csrfProtection } from './http/middleware/csrf.js';
import { healthRouter } from './http/routes/health.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createTasksRouter } from './modules/tasks/tasks.routes.js';

export function createLogger(env: AppEnv): Logger {
  return pino({
    level: env.LOG_LEVEL,
    base: { service: env.APP_NAME },
    redact: {
      paths: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    },
  });
}

export function createTaskLogger(logger: Logger): TaskLogger {
  return {
    debug: (data, message) => logger.debug(data, message),
    info: (data, message) => logger.info(data, message),
    warn: (data, message) => logger.warn(data, message),
    error: (data, message) => logger.error(data, message),
  };
}

export interface CreateAppDependencies {
  authService?: AuthService;
  taskQueue?: TaskQueuePort;
}

export function createApp(env: AppEnv, deps: CreateAppDependencies = {}): Express {
  const app = express();
  app.disable('x-powered-by');

  // 1. Request ID paling awal agar dipakai logger dan semua respons.
  app.use(requestIdMiddleware);

  // 2. Log terstruktur JSON yang menyertakan request_id (NFR-OBS-01).
  const logger = createLogger(env);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as { requestId?: string }).requestId ?? 'unknown',
      customProps: (req) => ({
        request_id: (req as { requestId?: string }).requestId ?? 'unknown',
      }),
    }),
  );

  // 3. Header keamanan standar dan CORS allowlist (NFR-SEC-09).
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
      exposedHeaders: ['X-Request-ID'],
    }),
  );

  // 4. Parser cookie & JSON global (upload multipart CV ditangani terpisah di modul CV).
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // 5. Proteksi CSRF double-submit untuk request yang mengubah state (NFR-SEC-09).
  app.use(csrfProtection());

  // 6. Routes.
  app.use(healthRouter(env.APP_NAME));

  const authService =
    deps.authService ??
    createAuthService(createPrismaAuthRepository(createDatabaseClient({ connectionString: env.DATABASE_URL })), {
      jwtSecret: env.JWT_SECRET,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
    });

  app.use('/api/v1/auth', createAuthRouter(authService, env));

  const taskQueue =
    deps.taskQueue ??
    createLazyTaskQueue({
      redisUrl: env.REDIS_URL,
      logger: createTaskLogger(logger),
    });
  app.use('/api/v1/tasks', createTasksRouter(taskQueue, authService));
  // Modul berikutnya dipasang di sini: /me, /jobs, dst.

  // 7. 404 dan error handler harus didaftarkan paling akhir.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
