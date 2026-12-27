import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '@bridge/config';

describe('T-ARC-07 konfigurasi environment worker', () => {
  it('memakai default yang aman tanpa variabel wajib', () => {
    expect(loadWorkerConfig({})).toEqual({
      NODE_ENV: 'development',
      WORKER_PORT: 3001,
      WORKER_HOST: '0.0.0.0',
      LOG_LEVEL: 'info',
      APP_NAME: 'bridge-worker',
      REDIS_URL: 'redis://localhost:6379',
      WORKER_CONCURRENCY: 5,
      MATCH_WORKER_CONCURRENCY: 2,
      CLOUDINARY_CV_FOLDER: 'bridge/cvs',
      SIGNED_URL_TTL_SECONDS: 300,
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
    });

    expect(env).toEqual({
      NODE_ENV: 'production',
      WORKER_PORT: 4100,
      WORKER_HOST: '127.0.0.1',
      LOG_LEVEL: 'debug',
      APP_NAME: 'bridge-worker-prod',
      REDIS_URL: 'rediss://redis.internal:6380',
      WORKER_CONCURRENCY: 8,
      MATCH_WORKER_CONCURRENCY: 1,
      CLOUDINARY_CV_FOLDER: 'bridge/cvs',
      SIGNED_URL_TTL_SECONDS: 300,
    });
  });
});
