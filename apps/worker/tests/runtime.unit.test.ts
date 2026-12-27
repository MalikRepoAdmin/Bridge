import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { TaskWorkerHandle, TaskWorkerOptions } from '@bridge/queue';
import { createWorkerLogger } from '../src/logger.js';
import { createWorkerRuntime } from '../src/runtime.js';
import { createLogCapture } from './helpers/log-capture.js';
import { makeWorkerEnv } from './helpers/worker-env.js';

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function createFakeWorkerHandle(closeGate?: Promise<void>) {
  const workerEvents = new EventEmitter();
  const backendEvents = new EventEmitter();
  let readyResolve!: () => void;
  const readyPromise = new Promise<void>((resolve) => {
    readyResolve = resolve;
  });
  const metrics = { completed: 0, failed: 0, retried: 0, deadLettered: 0 };
  let closeCalls = 0;
  let closeFinished = false;

  const worker = Object.assign(workerEvents, {
    getBackend: () => backendEvents,
    waitUntilReady: () => readyPromise,
  });

  const handle = {
    worker,
    dlq: {},
    metrics,
    waitUntilReady: () => readyPromise,
    close: async () => {
      closeCalls += 1;
      if (closeGate) await closeGate;
      closeFinished = true;
    },
  } as unknown as TaskWorkerHandle;

  return {
    handle,
    worker,
    backend: backendEvents,
    metrics,
    resolveReady: readyResolve,
    getCloseCalls: () => closeCalls,
    isCloseFinished: () => closeFinished,
  };
}

describe('T-ARC-07 runtime worker (unit, tanpa Redis)', () => {
  it('start → ready → health 200 → stop bersih dan log lifecycle lengkap', async () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-worker-unit', LOG_LEVEL: 'info' });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);

    const fake = createFakeWorkerHandle();
    let factoryOptions: TaskWorkerOptions | undefined;

    const runtime = createWorkerRuntime({
      env,
      handlers: {},
      logger,
      healthPort: 0,
      healthHost: '127.0.0.1',
      queueName: 'unit-queue',
      dlqQueueName: 'unit-dlq',
      createWorkerHandle: (options) => {
        factoryOptions = options;
        return fake.handle;
      },
    });

    expect(runtime.state).toBe('idle');

    const info = await runtime.start();
    expect(runtime.state).toBe('running');
    expect(info.port).toBeGreaterThan(0);
    expect(runtime.healthInfo?.port).toBe(info.port);
    expect(factoryOptions).toMatchObject({
      redisUrl: env.REDIS_URL,
      concurrency: env.WORKER_CONCURRENCY,
      queueName: 'unit-queue',
      dlqQueueName: 'unit-dlq',
      serviceName: 'bridge-worker-unit',
    });

    const live = await fetch(`${info.baseUrl}/health`);
    expect(live.status).toBe(200);

    const notReadyYet = await fetch(`${info.baseUrl}/health/ready`);
    expect(notReadyYet.status).toBe(503);

    fake.backend.emit('ready');
    fake.resolveReady();
    await runtime.waitUntilReady();
    expect(runtime.getHealthSnapshot().redisReady).toBe(true);

    const ready = await fetch(`${info.baseUrl}/health/ready`);
    expect(ready.status).toBe(200);

    fake.backend.emit('close');
    expect(runtime.getHealthSnapshot().redisReady).toBe(false);
    expect((await fetch(`${info.baseUrl}/health/ready`)).status).toBe(503);

    fake.backend.emit('ready');
    expect(runtime.getHealthSnapshot().redisReady).toBe(true);
    expect((await fetch(`${info.baseUrl}/health/ready`)).status).toBe(200);

    await runtime.stop('SIGTERM');
    expect(runtime.state).toBe('stopped');
    expect(fake.getCloseCalls()).toBe(1);
    await expect(fetch(`${info.baseUrl}/health`)).rejects.toThrow();

    await runtime.stop('SIGTERM');
    expect(fake.getCloseCalls()).toBe(1);
    await expect(runtime.start()).rejects.toThrow('tidak dapat dijalankan ulang');

    const events = capture.lines().map((line) => line.event);
    expect(events).toContain('worker_starting');
    expect(events).toContain('worker_started');
    expect(events).toContain('worker_ready');
    expect(events).toContain('worker_connection_lost');
    expect(events).toContain('worker_shutdown_started');
    expect(events).toContain('worker_shutdown_completed');

    for (const line of capture.lines()) {
      expect(line.service).toBe('bridge-worker-unit');
      expect(typeof line.level).toBe('string');
      expect(typeof line.timestamp).toBe('string');
    }

    const completed = capture.lines().find((line) => line.event === 'worker_shutdown_completed');
    expect(completed).toMatchObject({ reason: 'SIGTERM', queue: 'unit-queue' });
    expect(typeof completed?.duration_ms).toBe('number');
  });

  it('stop menunggu penutupan worker selesai (graceful) dan idempoten', async () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-worker-graceful', LOG_LEVEL: 'silent' });
    let releaseClose!: () => void;
    const closeGate = new Promise<void>((resolve) => {
      releaseClose = resolve;
    });
    const fake = createFakeWorkerHandle(closeGate);

    const runtime = createWorkerRuntime({
      env,
      handlers: {},
      healthPort: 0,
      healthHost: '127.0.0.1',
      createWorkerHandle: () => fake.handle,
    });

    const info = await runtime.start();
    fake.resolveReady();
    await runtime.waitUntilReady();

    const stopPromise = runtime.stop('SIGTERM');
    const duplicateStop = runtime.stop('SIGINT');

    await sleep(30);
    expect(runtime.state).toBe('stopping');
    expect(fake.isCloseFinished()).toBe(false);

    releaseClose();
    await Promise.all([stopPromise, duplicateStop]);
    expect(runtime.state).toBe('stopped');
    expect(fake.isCloseFinished()).toBe(true);
    expect(fake.getCloseCalls()).toBe(1);

    await expect(fetch(`${info.baseUrl}/health`)).rejects.toThrow();
  });

  it('stop sebelum start menandai runtime stopped tanpa error', async () => {
    const env = makeWorkerEnv({ LOG_LEVEL: 'silent' });
    const runtime = createWorkerRuntime({
      env,
      handlers: {},
      healthPort: 0,
      createWorkerHandle: () => createFakeWorkerHandle().handle,
    });

    await runtime.stop('manual');
    expect(runtime.state).toBe('stopped');
    await runtime.stop('manual');
  });

  it('kegagalan membuat worker membersihkan server health dan menandai runtime stopped', async () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-worker-fail', LOG_LEVEL: 'info' });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);

    const runtime = createWorkerRuntime({
      env,
      handlers: {},
      logger,
      healthPort: 0,
      healthHost: '127.0.0.1',
      createWorkerHandle: () => {
        throw new Error('factory gagal');
      },
    });

    await expect(runtime.start()).rejects.toThrow('factory gagal');
    expect(runtime.state).toBe('stopped');
    expect(runtime.healthInfo).toBeNull();

    // Server health sudah ditutup; port dapat dipakai lagi dan stop tetap aman.
    await runtime.stop('startup_failed');
    const events = capture.lines().map((line) => line.event);
    expect(events).toContain('worker_starting');
    expect(events).not.toContain('worker_started');
  });
});
