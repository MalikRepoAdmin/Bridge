import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pino, { type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import type { AppEnv } from '@bridge/config';
import { AppError } from '@bridge/shared';
import { requestIdMiddleware } from './http/middleware/request-id.js';
import { notFoundHandler } from './http/middleware/not-found.js';
import { errorHandler } from './http/middleware/error-handler.js';
import { healthRouter } from './http/routes/health.js';

export function createLogger(env: AppEnv): Logger {
  return pino({
    level: env.LOG_LEVEL,
    base: { service: env.APP_NAME },
  });
}

export function createApp(env: AppEnv): Express {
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

  // 4. Parser JSON global (upload multipart CV ditangani terpisah di modul CV).
  app.use(express.json({ limit: '1mb' }));

  // 5. Routes.
  app.use(healthRouter(env.APP_NAME));
  // Modul berikutnya dipasang di sini: /auth, /me, /jobs, dst.

  // 6. 404 dan error handler harus didaftarkan paling akhir.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
