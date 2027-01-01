import { z } from 'zod';

const logLevelSchema = z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

const optionalUrlSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().url().optional(),
);

const optionalNonEmptyStringSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const optionalPortSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.coerce.number().int().min(1).max(65535).optional(),
);

const optionalBooleanSchema = z.preprocess(
  (value) => {
    if (typeof value !== 'string') return value;
    const normalized = value.trim().toLowerCase();
    if (normalized === '') return undefined;
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    return value;
  },
  z.boolean().optional(),
);

const aiEnvShape = {
  ORCHESTRATOR_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.string().url().default('http://localhost:8000'),
  ),
  /** Shared secret header `Authorization: Bearer` ke backend-ai (TRD-16 §11). */
  SERVICE_TOKEN: optionalNonEmptyStringSchema,
};

const notificationEnvShape = {
  BREVO_API_KEY: optionalNonEmptyStringSchema,
  EMAIL_FROM_ADDRESS: optionalNonEmptyStringSchema,
  EMAIL_FROM_NAME: z.string().min(1).default('Bridge'),
  EMAIL_FROM: optionalNonEmptyStringSchema,
  BREVO_API_URL: z.string().url().default('https://api.brevo.com/v3/smtp/email'),
  EMAIL_SEND_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(10_000),
  SMTP_HOST: optionalNonEmptyStringSchema,
  SMTP_PORT: optionalPortSchema,
  SMTP_SECURE: optionalBooleanSchema,
  SMTP_USER: optionalNonEmptyStringSchema,
  SMTP_PASSWORD: optionalNonEmptyStringSchema,
  EMAIL_DEDUPE_WINDOW_SECONDS: z.coerce.number().int().positive().max(3600).default(60),
  EMAIL_OUTBOX_RETRY_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(4),
  EMAIL_OUTBOX_RETRY_BACKOFF_MS: z.coerce.number().int().positive().max(60_000).default(500),
};

const observabilityEnvShape = {
  ALERT_WEBHOOK_URL: optionalUrlSchema,
  ALERT_COOLDOWN_SECONDS: z.coerce.number().int().nonnegative().default(300),
  ALERT_ERROR_RATE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.05),
  ALERT_ERROR_RATE_MIN_REQUESTS: z.coerce.number().int().positive().default(20),
  ALERT_ERROR_RATE_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  ALERT_DLQ_THRESHOLD: z.coerce.number().int().positive().default(1),
  ALERT_LLM_COST_THRESHOLD_USD: z.coerce.number().nonnegative().default(5),
  ALERT_LLM_COST_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  QUEUE_METRICS_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
};

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  LOG_LEVEL: logLevelSchema.default('info'),
  APP_NAME: z.string().min(1).default('bridge-api'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL wajib diisi'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET minimal 32 karakter'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(604800),
  PASSWORD_RESET_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().max(86400).default(1800),
  LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_FAILURE_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(5),
  AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(60),
  PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(60),
  JOB_ANALYZE_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(10),
  JOB_ANALYZE_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  CV_UPLOAD_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(10),
  CV_UPLOAD_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(5),
  MATCH_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  PRESELECT_N: z.coerce.number().int().positive().default(50),
  SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.35),
  MANDATORY_SCORE_THRESHOLD: z.coerce.number().min(0).max(100).default(50),
  CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
  CLOUDINARY_API_KEY: z.string().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  CLOUDINARY_CV_FOLDER: z.string().min(1).default('bridge/cvs'),
  CLOUDINARY_COMPANY_LOGO_FOLDER: z.string().min(1).default('bridge/companies'),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(300),
  ...aiEnvShape,
  ...notificationEnvShape,
  ...observabilityEnvShape,
});

export type AppEnv = z.infer<typeof envSchema>;

const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  WORKER_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  WORKER_HOST: z.string().min(1).default('0.0.0.0'),
  FRONTEND_URL: z.string().url().default('http://localhost:5173'),
  LOG_LEVEL: logLevelSchema.default('info'),
  APP_NAME: z.string().min(1).default('bridge-worker'),
  DATABASE_URL: optionalNonEmptyStringSchema,
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(5),
  MATCH_WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  PRESELECT_N: z.coerce.number().int().positive().default(50),
  SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.35),
  MANDATORY_SCORE_THRESHOLD: z.coerce.number().min(0).max(100).default(50),
  CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
  CLOUDINARY_API_KEY: z.string().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  CLOUDINARY_CV_FOLDER: z.string().min(1).default('bridge/cvs'),
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(300),
  ...aiEnvShape,
  ...notificationEnvShape,
  ...observabilityEnvShape,
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const fieldErrors = z.flattenError(parsed.error).fieldErrors;
    console.error('Konfigurasi environment tidak valid:', fieldErrors);
    process.exit(1);
  }

  return parsed.data;
}

export function loadWorkerConfig(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  const parsed = workerEnvSchema.safeParse(source);

  if (!parsed.success) {
    const fieldErrors = z.flattenError(parsed.error).fieldErrors;
    console.error('Konfigurasi environment worker tidak valid:', fieldErrors);
    process.exit(1);
  }

  return parsed.data;
}
