import { describe, expect, it, vi } from 'vitest';
import type { EmailProvider, NotificationRepository } from '@bridge/notifications';
import {
  EMAIL_DELIVERY_QUEUE_NAME,
  type EmailDeliveryWorkerHandle,
  type EmailDeliveryWorkerOptions,
} from '@bridge/queue';
import { createEmailWorkerRuntime } from '../src/email-runtime.js';
import { createWorkerLogger } from '../src/logger.js';
import { createLogCapture } from './helpers/log-capture.js';
import { makeWorkerEnv } from './helpers/worker-env.js';

function createFakeHandle(): { handle: EmailDeliveryWorkerHandle; closeCalls: () => number } {
  let closed = 0;
  const handle = {
    worker: {},
    waitUntilReady: async () => undefined,
    close: async () => {
      closed += 1;
    },
  } as unknown as EmailDeliveryWorkerHandle;
  return { handle, closeCalls: () => closed };
}

describe('T-NOT-02 runtime email worker apps/worker (unit, tanpa Redis)', () => {
  it('start membuat worker antrean bridge-email, meneruskan deliver, dan stop menutup handle secara idempoten', async () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-email-worker-unit' });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);
    const fake = createFakeHandle();
    let factoryOptions: EmailDeliveryWorkerOptions | undefined;
    const createWorker = vi.fn((options: EmailDeliveryWorkerOptions) => {
      factoryOptions = options;
      return fake.handle;
    });
    const provider: EmailProvider = {
      async sendEmail() {
        return { providerMessageId: null };
      },
    };
    const repository = {
      createPendingEmail: vi.fn(async () => {
        throw new Error('tidak dipanggil');
      }),
      markSent: vi.fn(async () => undefined),
      markFailed: vi.fn(async () => undefined),
    } satisfies NotificationRepository;

    const runtime = createEmailWorkerRuntime({
      env,
      logger,
      provider,
      repository,
      createWorker,
    });

    expect(runtime.queueName).toBe(EMAIL_DELIVERY_QUEUE_NAME);
    expect(createWorker).not.toHaveBeenCalled();

    runtime.start();
    runtime.start();
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(factoryOptions).toMatchObject({
      redisUrl: env.REDIS_URL,
      queueName: 'bridge-email',
      concurrency: 2,
    });
    expect(typeof factoryOptions?.deliver).toBe('function');

    await runtime.stop('SIGTERM');
    expect(fake.closeCalls()).toBe(1);
    await runtime.stop('SIGTERM');
    expect(fake.closeCalls()).toBe(1);

    const events = capture.lines().map((line) => line.event);
    expect(events).toContain('email_worker_started');
    expect(events).toContain('email_worker_stopped');
    expect(
      capture.lines().find((line) => line.event === 'email_worker_started'),
    ).toMatchObject({
      queue: 'bridge-email',
      concurrency: 2,
      database_enabled: true,
    });
    expect(
      capture.lines().find((line) => line.event === 'email_worker_stopped'),
    ).toMatchObject({
      queue: 'bridge-email',
      reason: 'SIGTERM',
    });
  });

  it('tanpa DATABASE_URL dan repository, worker tetap berjalan dengan database_enabled=false', async () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-email-worker-nodb', DATABASE_URL: '' });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);
    const fake = createFakeHandle();
    let factoryOptions: EmailDeliveryWorkerOptions | undefined;

    const runtime = createEmailWorkerRuntime({
      env,
      logger,
      provider: {
        async sendEmail() {
          return { providerMessageId: null };
        },
      },
      createWorker: (options) => {
        factoryOptions = options;
        return fake.handle;
      },
    });

    runtime.start();
    expect(factoryOptions?.queueName).toBe('bridge-email');
    await runtime.stop();

    expect(
      capture.lines().find((line) => line.event === 'email_worker_started'),
    ).toMatchObject({ database_enabled: false });
  });
});
