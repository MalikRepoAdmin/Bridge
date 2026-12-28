import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '@bridge/config';

describe('T-ARC-07 konfigurasi environment worker', () => {
  it('memakai default yang aman tanpa variabel wajib', () => {
    expect(loadWorkerConfig({})).toEqual({
      NODE_ENV: 'development',
      WORKER_PORT: 3001,
      WORKER_HOST: '0.0.0.0',
      FRONTEND_URL: 'http://localhost:5173',
      LOG_LEVEL: 'info',
      APP_NAME: 'bridge-worker',
      REDIS_URL: 'redis://localhost:6379',
      WORKER_CONCURRENCY: 5,
      MATCH_WORKER_CONCURRENCY: 2,
      CLOUDINARY_CV_FOLDER: 'bridge/cvs',
      SIGNED_URL_TTL_SECONDS: 300,
      EMAIL_FROM_NAME: 'Bridge',
      BREVO_API_URL: 'https://api.brevo.com/v3/smtp/email',
      EMAIL_SEND_TIMEOUT_MS: 10000,
      ALERT_COOLDOWN_SECONDS: 300,
      ALERT_ERROR_RATE_THRESHOLD: 0.05,
      ALERT_ERROR_RATE_MIN_REQUESTS: 20,
      ALERT_ERROR_RATE_WINDOW_SECONDS: 60,
      ALERT_DLQ_THRESHOLD: 1,
      ALERT_LLM_COST_THRESHOLD_USD: 5,
      ALERT_LLM_COST_WINDOW_SECONDS: 3600,
      QUEUE_METRICS_INTERVAL_MS: 5000,
    });
  });

  it('mengurai override string angka dan level log', () => {
    const env = loadWorkerConfig({
      NODE_ENV: 'production',
      WORKER_PORT: '4100',
      WORKER_HOST: '127.0.0.1',
      LOG_LEVEL: 'debug',
      APP_NAME: 'bridge-worker-prod',
      REDIS_URL: 'rediss://redis.internal:6380',
      WORKER_CONCURRENCY: '8',
      MATCH_WORKER_CONCURRENCY: '1',
      ALERT_WEBHOOK_URL: 'https://hooks.example.com/alerts',
      ALERT_COOLDOWN_SECONDS: '60',
      ALERT_ERROR_RATE_THRESHOLD: '0.2',
      ALERT_ERROR_RATE_MIN_REQUESTS: '5',
      ALERT_ERROR_RATE_WINDOW_SECONDS: '30',
      ALERT_DLQ_THRESHOLD: '2',
      ALERT_LLM_COST_THRESHOLD_USD: '1.5',
      ALERT_LLM_COST_WINDOW_SECONDS: '600',
      QUEUE_METRICS_INTERVAL_MS: '1000',
    });

    expect(env).toEqual({
      NODE_ENV: 'production',
      WORKER_PORT: 4100,
      WORKER_HOST: '127.0.0.1',
      FRONTEND_URL: 'http://localhost:5173',
      LOG_LEVEL: 'debug',
      APP_NAME: 'bridge-worker-prod',
      REDIS_URL: 'rediss://redis.internal:6380',
      WORKER_CONCURRENCY: 8,
      MATCH_WORKER_CONCURRENCY: 1,
      CLOUDINARY_CV_FOLDER: 'bridge/cvs',
      SIGNED_URL_TTL_SECONDS: 300,
      EMAIL_FROM_NAME: 'Bridge',
      BREVO_API_URL: 'https://api.brevo.com/v3/smtp/email',
      EMAIL_SEND_TIMEOUT_MS: 10000,
      ALERT_WEBHOOK_URL: 'https://hooks.example.com/alerts',
      ALERT_COOLDOWN_SECONDS: 60,
      ALERT_ERROR_RATE_THRESHOLD: 0.2,
      ALERT_ERROR_RATE_MIN_REQUESTS: 5,
      ALERT_ERROR_RATE_WINDOW_SECONDS: 30,
      ALERT_DLQ_THRESHOLD: 2,
      ALERT_LLM_COST_THRESHOLD_USD: 1.5,
      ALERT_LLM_COST_WINDOW_SECONDS: 600,
      QUEUE_METRICS_INTERVAL_MS: 1000,
    });
  });
});
