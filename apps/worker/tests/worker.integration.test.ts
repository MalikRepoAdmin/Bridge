import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  createDeadLetterQueue,
  createTaskProducer,
  type TaskHandlers,
} from '@bridge/queue';
import { createWorkerLogger } from '../src/logger.js';
import { createWorkerRuntime } from '../src/runtime.js';
import { createLogCapture } from './helpers/log-capture.js';
import { makeWorkerEnv } from './helpers/worker-env.js';

const redisUrl = process.env.TEST_REDIS_URL;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  check: () => Promise<T | null | undefined | false>,
  description: string,
  timeoutMs = 8_000,
  intervalMs = 20,
): Promise<T> {
  const startedAt = Date.now();
  let lastError: unknown;

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }

  throw new Error(
    `waitFor timeout: ${description}${lastError ? ` (${String(lastError)})` : ''}`,
  );
}

async function cleanupQueues(
  url: string,
  queueName: string,
  dlqQueueName: string,
  producer?: ReturnType<typeof createTaskProducer>,
): Promise<void> {
  const mainProducer = producer ?? createTaskProducer({ redisUrl: url, queueName });
  await mainProducer.queue.obliterate({ force: true }).catch(() => undefined);
  await mainProducer.close();

  const dlq = createDeadLetterQueue({ redisUrl: url, queueName: dlqQueueName });
  await dlq.queue.obliterate({ force: true }).catch(() => undefined);
  await dlq.close();
}

describe.skipIf(!redisUrl)('T-ARC-07 integrasi runtime worker dengan Redis + BullMQ', () => {
  const url = redisUrl ?? '';
  const suffix = randomUUID().slice(0, 8);
  let counter = 0;

  function nextNames(): { queueName: string; dlqQueueName: string } {
    const id = `${suffix}-${counter++}`;
    return {
      queueName: `bridge-worker-test-${id}`,
      dlqQueueName: `bridge-worker-dlq-test-${id}`,
    };
  }

  it('start → memproses job dengan log JSON task_id/request_id → stop bersih', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const env = makeWorkerEnv({
      APP_NAME: 'bridge-worker-integ',
      LOG_LEVEL: 'info',
      REDIS_URL: url,
      WORKER_CONCURRENCY: '2',
    });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);

    let received: { taskId: string; requestId: string; userId: string } | undefined;
    const handlers: TaskHandlers = {
      parse_cv: async (payload, ctx) => {
        received = {
          taskId: ctx.taskId,
          requestId: ctx.requestId,
          userId: ctx.userId,
        };
        return { parsed: true, cvId: payload.cvId };
      },
    };

    const runtime = createWorkerRuntime({
      env,
      handlers,
      logger,
      healthPort: 0,
      healthHost: '127.0.0.1',
      queueName,
      dlqQueueName,
    });
    const producer = createTaskProducer({ redisUrl: url, queueName });

    try {
      const info = await runtime.start();
      await runtime.waitUntilReady();

      expect((await fetch(`${info.baseUrl}/health`)).status).toBe(200);
      expect((await fetch(`${info.baseUrl}/health/ready`)).status).toBe(200);

      const { taskId } = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-worker-1', fileKey: 'kunci-rahasia-cv' },
        userId: 'user-worker-1',
        role: 'seeker',
        requestId: 'req-worker-1',
        idempotencyKey: 'worker-integ-1',
      });

      const task = await waitFor(async () => {
        const current = await producer.getTask(taskId);
        return current?.status === 'success' ? current : null;
      }, 'task success');

      expect(task).toEqual({
        taskId,
        status: 'success',
        owner: { userId: 'user-worker-1', role: 'seeker' },
        result: { parsed: true, cvId: 'cv-worker-1' },
        error: null,
      });
      expect(received).toEqual({
        taskId,
        requestId: 'req-worker-1',
        userId: 'user-worker-1',
      });

      await waitFor(async () => runtime.metrics.completed === 1, 'metrics completed');
      await sleep(40);

      const lines = capture.lines();
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(typeof line.timestamp).toBe('string');
        expect(Number.isNaN(Date.parse(String(line.timestamp)))).toBe(false);
        expect(typeof line.level).toBe('string');
        expect(line.service).toBe('bridge-worker-integ');
      }

      const completedLog = lines.find((line) => line.event === 'task_completed');
      expect(completedLog).toMatchObject({
        level: 'info',
        service: 'bridge-worker-integ',
        event: 'task_completed',
        task_id: taskId,
        task_name: 'parse_cv',
        request_id: 'req-worker-1',
        user_id: 'user-worker-1',
        status: 'success',
      });
      expect(typeof completedLog?.duration_ms).toBe('number');
      expect(capture.raw()).not.toContain('kunci-rahasia-cv');
      expect(lines.map((line) => line.event)).toContain('worker_started');
      expect(lines.map((line) => line.event)).toContain('worker_ready');

      await runtime.stop('SIGTERM');
      expect(runtime.state).toBe('stopped');
      await sleep(20);

      const afterStop = capture.lines();
      expect(afterStop.find((line) => line.event === 'worker_shutdown_started')).toMatchObject({
        reason: 'SIGTERM',
        queue: queueName,
        service: 'bridge-worker-integ',
      });
      const shutdownCompleted = afterStop.find(
        (line) => line.event === 'worker_shutdown_completed',
      );
      expect(shutdownCompleted).toMatchObject({
        reason: 'SIGTERM',
        queue: queueName,
        service: 'bridge-worker-integ',
      });
      expect(typeof shutdownCompleted?.duration_ms).toBe('number');

      await expect(fetch(`${info.baseUrl}/health`)).rejects.toThrow();
      await runtime.stop('SIGTERM');
    } finally {
      await runtime.stop('cleanup').catch(() => undefined);
      await cleanupQueues(url, queueName, dlqQueueName, producer);
    }
  }, 20_000);

  it('graceful shutdown menunggu job aktif selesai tanpa memutus proses', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const env = makeWorkerEnv({
      APP_NAME: 'bridge-worker-graceful-integ',
      LOG_LEVEL: 'info',
      REDIS_URL: url,
      WORKER_CONCURRENCY: '1',
    });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);

    let markStarted!: () => void;
    const jobStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let releaseJob!: () => void;
    const jobGate = new Promise<void>((resolve) => {
      releaseJob = resolve;
    });
    let handlerFinished = false;

    const handlers: TaskHandlers = {
      analyze_cv: async (payload) => {
        markStarted();
        await jobGate;
        handlerFinished = true;
        return { analyzed: payload.cvId };
      },
    };

    const runtime = createWorkerRuntime({
      env,
      handlers,
      logger,
      healthPort: 0,
      healthHost: '127.0.0.1',
      queueName,
      dlqQueueName,
    });
    const producer = createTaskProducer({ redisUrl: url, queueName });

    try {
      await runtime.start();
      await runtime.waitUntilReady();

      const { taskId } = await producer.enqueue({
        name: 'analyze_cv',
        payload: { cvId: 'cv-graceful-1' },
        userId: 'user-graceful',
        role: 'seeker',
        requestId: 'req-graceful-1',
        idempotencyKey: 'graceful-1',
      });

      await Promise.race([
        jobStarted,
        sleep(5_000).then(() => {
          throw new Error('Job aktif tidak kunjung mulai');
        }),
      ]);

      let stopped = false;
      const stopPromise = runtime.stop('SIGTERM');
      void stopPromise.then(() => {
        stopped = true;
      });

      await sleep(80);
      expect(stopped).toBe(false);
      expect(runtime.state).toBe('stopping');
      expect(handlerFinished).toBe(false);

      releaseJob();
      await stopPromise;

      expect(stopped).toBe(true);
      expect(handlerFinished).toBe(true);
      expect(runtime.state).toBe('stopped');

      const task = await producer.getTask(taskId);
      expect(task).toMatchObject({
        taskId,
        status: 'success',
        result: { analyzed: 'cv-graceful-1' },
        error: null,
      });

      const lines = capture.lines();
      expect(lines.find((line) => line.event === 'worker_shutdown_completed')).toBeDefined();
      expect(lines.find((line) => line.event === 'task_completed')).toMatchObject({
        task_id: taskId,
        request_id: 'req-graceful-1',
        service: 'bridge-worker-graceful-integ',
      });
    } finally {
      releaseJob();
      await runtime.stop('cleanup').catch(() => undefined);
      await cleanupQueues(url, queueName, dlqQueueName, producer);
    }
  }, 20_000);
});
