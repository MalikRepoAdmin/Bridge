import { loadConfig } from '@bridge/config';
import { createLazyEmailDeliveryOutbox, createLazyTaskQueue } from '@bridge/queue';
import { createApp, createLogger, createTaskLogger } from './app.js';
import { createRedisAuthRateLimiter } from './modules/auth/redis-auth-rate-limiter.js';
import { createRedisEmailDedupeStore } from './modules/notifications/redis-email-dedupe-store.js';
import { createRedisPublicJobsRateLimiter } from './modules/jobs/redis-public-jobs-rate-limiter.js';
import { createRedisJobAnalyzeRateLimiter } from './modules/jobs/redis-job-analyze-rate-limiter.js';
import { createRedisCvUploadRateLimiter } from './modules/cv/redis-cv-rate-limiter.js';

const env = loadConfig();
const logger = createLogger(env);
const taskQueue = createLazyTaskQueue({
  redisUrl: env.REDIS_URL,
  logger: createTaskLogger(logger),
});
const emailOutbox = createLazyEmailDeliveryOutbox({
  redisUrl: env.REDIS_URL,
  attempts: env.EMAIL_OUTBOX_RETRY_ATTEMPTS,
  backoffMs: env.EMAIL_OUTBOX_RETRY_BACKOFF_MS,
  logger: createTaskLogger(logger),
});
const emailDedupeStore = createRedisEmailDedupeStore({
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
const authRateLimiter = createRedisAuthRateLimiter({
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
});

const publicJobsRateLimiter = createRedisPublicJobsRateLimiter({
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
});

const jobAnalyzeRateLimiter = createRedisJobAnalyzeRateLimiter({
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
});

const cvUploadRateLimiter = createRedisCvUploadRateLimiter({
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
});

const app = createApp(env, {
  taskQueue,
  emailOutbox,
  emailDedupeStore,
  authRateLimiter,
  publicJobsRateLimiter,
  jobAnalyzeRateLimiter,
  cvUploadRateLimiter,
});

const server = app.listen(env.PORT, () => {
  logger.info({ event: 'server_started', port: env.PORT }, 'server_started');
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ event: 'server_shutting_down', signal }, 'server_shutting_down');

  server.close(async (err) => {
    try {
      await taskQueue.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'task_queue_close_error');
    }

    try {
      await emailOutbox.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'email_outbox_close_error');
    }

    try {
      await emailDedupeStore.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'email_dedupe_close_error');
    }

    try {
      await authRateLimiter.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'auth_rate_limiter_close_error');
    }

    try {
      await publicJobsRateLimiter.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'public_jobs_rate_limiter_close_error');
    }

    try {
      await jobAnalyzeRateLimiter.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'job_analyze_rate_limiter_close_error');
    }

    try {
      await cvUploadRateLimiter.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'cv_upload_rate_limiter_close_error');
    }

    if (err) {
      logger.error({ err }, 'server_close_error');
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('error', (err) => {
  logger.error({ err }, 'server_error');
  process.exit(1);
});
