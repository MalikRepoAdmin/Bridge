import { loadWorkerConfig, type WorkerEnv } from '@bridge/config';

export function makeWorkerEnv(overrides: Record<string, string> = {}): WorkerEnv {
  return loadWorkerConfig({
    NODE_ENV: 'test',
    WORKER_PORT: '3001',
    WORKER_HOST: '127.0.0.1',
    LOG_LEVEL: 'info',
    APP_NAME: 'bridge-worker-test',
    REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379',
    WORKER_CONCURRENCY: '2',
    MATCH_WORKER_CONCURRENCY: '1',
    ...overrides,
  });
}
