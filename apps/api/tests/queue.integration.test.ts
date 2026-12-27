import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { AppError } from '@bridge/shared';
import { loadConfig } from '@bridge/config';
import {
  UnrecoverableError,
  createDeadLetterQueue,
  createTaskProducer,
  createTaskWorker,
  type TaskHandlers,
  type TaskLogger,
  type TaskPolicyOverrides,
  type TaskWorkerHandle,
} from '@bridge/queue';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE } from '../src/modules/auth/cookies.js';
import {
  InMemoryAuthRepository,
  TEST_PASSWORD,
  createTestAuthService,
  seedTestUser,
} from './helpers/in-memory-auth.js';

const redisUrl = process.env.TEST_REDIS_URL;

const silentLogger: TaskLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function createSpyLogger(): {
  logger: TaskLogger;
  calls: Array<{ level: 'info' | 'warn' | 'error'; data: Record<string, unknown>; message?: string }>;
} {
  const calls: Array<{
    level: 'info' | 'warn' | 'error';
    data: Record<string, unknown>;
    message?: string;
  }> = [];

  return {
    calls,
    logger: {
      info: (data, message) => {
        calls.push({ level: 'info', data, message });
      },
      warn: (data, message) => {
        calls.push({ level: 'warn', data, message });
      },
      error: (data, message) => {
        calls.push({ level: 'error', data, message });
      },
    },
  };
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
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(
    `waitFor timeout: ${description}${lastError ? ` (${String(lastError)})` : ''}`,
  );
}

describe.skipIf(!redisUrl)('T-ARC-06 integrasi Redis + BullMQ (idempoten, retry → DLQ, GET /tasks)', () => {
  const url = redisUrl ?? '';
  const baseSuffix = randomUUID().slice(0, 8);
  let counter = 0;

  function nextNames(): { queueName: string; dlqQueueName: string } {
    const id = `${baseSuffix}-${counter++}`;
    return {
      queueName: `bridge-tasks-test-${id}`,
      dlqQueueName: `bridge-tasks-dlq-test-${id}`,
    };
  }

  async function dispose(
    producer: ReturnType<typeof createTaskProducer>,
    handle: TaskWorkerHandle | undefined,
    dlqQueueName: string,
  ): Promise<void> {
    if (handle) {
      await handle.close();
    }

    await producer.queue.obliterate({ force: true }).catch(() => undefined);
    await producer.close();

    const dlq = createDeadLetterQueue({ redisUrl: url, queueName: dlqQueueName });
    await dlq.queue.obliterate({ force: true }).catch(() => undefined);
    await dlq.close();
  }

  it('enqueue berulang dengan taskId / idempotencyKey sama hanya menambah satu job', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const producer = createTaskProducer({ redisUrl: url, queueName });

    try {
      const explicitId = 'task-idem-explicit-1';
      const first = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-1' },
        userId: 'user-1',
        role: 'seeker',
        requestId: 'req-idem-1',
        taskId: explicitId,
      });
      const second = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-1' },
        userId: 'user-1',
        role: 'seeker',
        requestId: 'req-idem-1',
        taskId: explicitId,
      });

      expect(first.taskId).toBe(explicitId);
      expect(second.taskId).toBe(explicitId);
      expect(await producer.queue.getWaitingCount()).toBe(1);

      const job = await producer.queue.getJob(explicitId);
      expect(job?.data).toMatchObject({
        taskId: explicitId,
        name: 'parse_cv',
        userId: 'user-1',
        role: 'seeker',
        requestId: 'req-idem-1',
        payload: { cvId: 'cv-1' },
      });
      expect(job?.opts.attempts).toBe(4);
      expect(job?.opts.backoff).toEqual({ type: 'exponential', delay: 5_000 });
      expect(job?.opts.removeOnFail).toBe(false);

      const pending = await producer.getTask(explicitId);
      expect(pending).toEqual({
        taskId: explicitId,
        status: 'pending',
        owner: { userId: 'user-1', role: 'seeker' },
        error: null,
      });

      const keyFirst = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-2' },
        userId: 'user-2',
        role: 'seeker',
        requestId: 'req-idem-2',
        idempotencyKey: 'cv:2:hash-abc',
      });
      const keySecond = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-2' },
        userId: 'user-2',
        role: 'seeker',
        requestId: 'req-idem-2',
        idempotencyKey: 'cv:2:hash-abc',
      });

      expect(keyFirst.taskId).toBe(keySecond.taskId);
      expect(keyFirst.taskId).not.toContain(':');
      expect(await producer.queue.getWaitingCount()).toBe(2);

      await expect(
        producer.enqueue({
          name: 'tidak_ada',
          payload: {},
          userId: 'user-1',
          role: 'seeker',
          requestId: 'req-idem-3',
        }),
      ).rejects.toMatchObject({ name: 'UnknownJobError' });

      await expect(
        producer.enqueue({
          name: 'parse_cv',
          payload: { cvId: 'cv-1' },
          userId: 'user-1',
          role: 'seeker',
          requestId: 'req-idem-3',
          taskId: 'punya:colon',
        }),
      ).rejects.toMatchObject({ name: 'InvalidTaskIdError' });
    } finally {
      await dispose(producer, undefined, dlqQueueName);
    }
  }, 15_000);

  it('worker sukses: handler menerima envelope dan getTask mengembalikan success + result', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const overrides: TaskPolicyOverrides = {
      parse_cv: { attempts: 4, backoffMs: 10, timeoutMs: 1_000 },
    };
    const producer = createTaskProducer({ redisUrl: url, queueName, policies: overrides });
    let handle: TaskWorkerHandle | undefined;

    try {
      let received:
        | {
            payload: { cvId: string };
            taskId: string;
            name: string;
            userId: string;
            role: string;
            requestId: string;
            attempt: number;
            maxAttempts: number;
            hasSignal: boolean;
          }
        | undefined;

      const handlers: TaskHandlers = {
        parse_cv: async (payload, ctx) => {
          received = {
            payload,
            taskId: ctx.taskId,
            name: ctx.name,
            userId: ctx.userId,
            role: ctx.role,
            requestId: ctx.requestId,
            attempt: ctx.attempt,
            maxAttempts: ctx.maxAttempts,
            hasSignal: ctx.signal instanceof AbortSignal,
          };
          return { parsed: true, cvId: payload.cvId };
        },
      };

      handle = createTaskWorker({
        redisUrl: url,
        queueName,
        dlqQueueName,
        concurrency: 1,
        policies: overrides,
        handlers,
        logger: silentLogger,
      });

      const { taskId } = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-success-1' },
        userId: 'user-success',
        role: 'seeker',
        requestId: 'req-success-1',
        idempotencyKey: 'success-1',
      });

      const finished = await waitFor(async () => {
        const task = await producer.getTask(taskId);
        return task?.status === 'success' ? task : null;
      }, 'task success');

      expect(finished).toEqual({
        taskId,
        status: 'success',
        owner: { userId: 'user-success', role: 'seeker' },
        result: { parsed: true, cvId: 'cv-success-1' },
        error: null,
      });

      expect(received).toEqual({
        payload: { cvId: 'cv-success-1' },
        taskId,
        name: 'parse_cv',
        userId: 'user-success',
        role: 'seeker',
        requestId: 'req-success-1',
        attempt: 1,
        maxAttempts: 4,
        hasSignal: true,
      });

      await waitFor(async () => handle?.metrics.completed === 1, 'metrics completed');
      expect(handle.metrics).toEqual({
        completed: 1,
        failed: 0,
        retried: 0,
        deadLettered: 0,
      });
    } finally {
      await dispose(producer, handle, dlqQueueName);
    }
  }, 15_000);

  it('retry 3x (total 4 percobaan) lalu disalin ke DLQ dengan log terstruktur', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const overrides: TaskPolicyOverrides = {
      parse_cv: { attempts: 4, backoffMs: 25, timeoutMs: 1_000 },
    };
    const producer = createTaskProducer({ redisUrl: url, queueName, policies: overrides });
    let handle: TaskWorkerHandle | undefined;

    try {
      const { logger, calls } = createSpyLogger();
      const attemptNumbers: number[] = [];
      const deadLetters: unknown[] = [];

      handle = createTaskWorker({
        redisUrl: url,
        queueName,
        dlqQueueName,
        concurrency: 1,
        policies: overrides,
        logger,
        handlers: {
          parse_cv: async (_payload, ctx) => {
            attemptNumbers.push(ctx.attempt);
            throw new Error('AI provider down');
          },
        },
        onDeadLetter: (record) => {
          deadLetters.push(record);
        },
      });

      const { taskId } = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-retry-1' },
        userId: 'user-retry',
        role: 'seeker',
        requestId: 'req-retry-1',
        idempotencyKey: 'retry-1',
      });

      const dlqRecord = await waitFor(async () => handle?.dlq.get(taskId), 'DLQ entry');
      expect(attemptNumbers).toEqual([1, 2, 3, 4]);

      const mainJob = await producer.queue.getJob(taskId);
      expect(mainJob).toBeDefined();
      expect(await mainJob!.getState()).toBe('failed');
      expect(mainJob!.attemptsMade).toBe(4);

      const task = await producer.getTask(taskId);
      expect(task).toMatchObject({
        taskId,
        status: 'failed',
        owner: { userId: 'user-retry', role: 'seeker' },
        error: 'AI provider down',
      });

      expect(dlqRecord).toMatchObject({
        taskId,
        name: 'parse_cv',
        userId: 'user-retry',
        role: 'seeker',
        requestId: 'req-retry-1',
        payload: { cvId: 'cv-retry-1' },
        failure: {
          reason: 'max_attempts_exhausted',
          attemptsMade: 4,
          maxAttempts: 4,
          errorName: 'Error',
          errorCode: 'TASK_FAILED',
          errorMessage: 'AI provider down',
        },
      });
      expect(typeof dlqRecord?.createdAt).toBe('string');
      expect(typeof dlqRecord?.failure.failedAt).toBe('string');

      await waitFor(async () => handle?.metrics.deadLettered === 1, 'metrics deadLettered');
      await waitFor(async () => deadLetters.length === 1, 'onDeadLetter hook');
      expect(handle.metrics).toEqual({
        completed: 0,
        failed: 4,
        retried: 3,
        deadLettered: 1,
      });

      const dlqLog = calls.find((entry) => entry.data.event === 'task_moved_to_dlq');
      expect(dlqLog).toBeDefined();
      expect(dlqLog?.data).toMatchObject({
        task_id: taskId,
        task_name: 'parse_cv',
        request_id: 'req-retry-1',
        user_id: 'user-retry',
        attempts_made: 4,
        max_attempts: 4,
        reason: 'max_attempts_exhausted',
        queue: dlqQueueName,
      });
      expect(JSON.stringify(calls)).not.toContain('cv-retry-1');
    } finally {
      await dispose(producer, handle, dlqQueueName);
    }
  }, 20_000);

  it('UnrecoverableError tidak di-retry tetapi tetap masuk DLQ', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const overrides: TaskPolicyOverrides = {
      parse_cv: { attempts: 4, backoffMs: 25, timeoutMs: 1_000 },
    };
    const producer = createTaskProducer({ redisUrl: url, queueName, policies: overrides });
    let handle: TaskWorkerHandle | undefined;

    try {
      let attempts = 0;

      handle = createTaskWorker({
        redisUrl: url,
        queueName,
        dlqQueueName,
        concurrency: 1,
        policies: overrides,
        logger: silentLogger,
        handlers: {
          parse_cv: async () => {
            attempts += 1;
            throw new UnrecoverableError('Berkas rusak');
          },
        },
      });

      const { taskId } = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-broken-1' },
        userId: 'user-broken',
        role: 'seeker',
        requestId: 'req-broken-1',
        taskId: 'task-unrecoverable-1',
      });

      const dlqRecord = await waitFor(async () => handle?.dlq.get(taskId), 'DLQ unrecoverable');
      expect(attempts).toBe(1);
      expect(dlqRecord?.failure).toMatchObject({
        reason: 'unrecoverable',
        attemptsMade: 1,
        maxAttempts: 4,
        errorName: 'UnrecoverableError',
        errorCode: 'UNRECOVERABLE',
        errorMessage: 'Berkas rusak',
      });

      const mainJob = await producer.queue.getJob(taskId);
      expect(await mainJob!.getState()).toBe('failed');
      expect(mainJob!.attemptsMade).toBe(1);

      const task = await producer.getTask(taskId);
      expect(task).toMatchObject({ status: 'failed', error: 'Berkas rusak' });

      await waitFor(async () => handle?.metrics.deadLettered === 1, 'metrics deadLettered');
      expect(handle.metrics).toEqual({
        completed: 0,
        failed: 1,
        retried: 0,
        deadLettered: 1,
      });
    } finally {
      await dispose(producer, handle, dlqQueueName);
    }
  }, 15_000);

  it('AppError 4xx dinormalisasi menjadi error permanen tanpa retry', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const overrides: TaskPolicyOverrides = {
      parse_cv: { attempts: 4, backoffMs: 25, timeoutMs: 1_000 },
    };
    const producer = createTaskProducer({ redisUrl: url, queueName, policies: overrides });
    let handle: TaskWorkerHandle | undefined;

    try {
      let attempts = 0;

      handle = createTaskWorker({
        redisUrl: url,
        queueName,
        dlqQueueName,
        concurrency: 1,
        policies: overrides,
        logger: silentLogger,
        handlers: {
          parse_cv: async () => {
            attempts += 1;
            throw AppError.validation('cvId tidak valid', [
              { field: 'body.cvId', code: 'invalid_format', message: 'cvId tidak valid' },
            ]);
          },
        },
      });

      const { taskId } = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: '' },
        userId: 'user-validation',
        role: 'seeker',
        requestId: 'req-validation-1',
      });

      const dlqRecord = await waitFor(async () => handle?.dlq.get(taskId), 'DLQ AppError');
      expect(attempts).toBe(1);
      expect(dlqRecord?.failure).toMatchObject({
        reason: 'unrecoverable',
        attemptsMade: 1,
        maxAttempts: 4,
        errorName: 'UnrecoverableError',
        errorCode: 'VALIDATION_ERROR',
        errorMessage: 'cvId tidak valid',
      });
    } finally {
      await dispose(producer, handle, dlqQueueName);
    }
  }, 15_000);

  it('job tanpa handler terdaftar gagal permanen dan masuk DLQ', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const producer = createTaskProducer({ redisUrl: url, queueName });
    let handle: TaskWorkerHandle | undefined;

    try {
      handle = createTaskWorker({
        redisUrl: url,
        queueName,
        dlqQueueName,
        concurrency: 1,
        logger: silentLogger,
        handlers: {},
      });

      const { taskId } = await producer.enqueue({
        name: 'analyze_cv',
        payload: { cvId: 'cv-no-handler' },
        userId: 'user-no-handler',
        role: 'seeker',
        requestId: 'req-no-handler-1',
      });

      const dlqRecord = await waitFor(async () => handle?.dlq.get(taskId), 'DLQ unregistered');
      expect(dlqRecord?.failure).toMatchObject({
        reason: 'unrecoverable',
        attemptsMade: 1,
        maxAttempts: 4,
        errorName: 'UnrecoverableError',
      });
      expect(dlqRecord?.failure.errorMessage).toContain('belum terdaftar');
    } finally {
      await dispose(producer, handle, dlqQueueName);
    }
  }, 15_000);

  it('timeout per percobaan melempar TaskTimeoutError, meng-abort sinyal, dan di-retry sampai DLQ', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const overrides: TaskPolicyOverrides = {
      analyze_cv: { attempts: 2, backoffMs: 20, timeoutMs: 30 },
    };
    const producer = createTaskProducer({ redisUrl: url, queueName, policies: overrides });
    let handle: TaskWorkerHandle | undefined;

    try {
      let attempts = 0;
      let abortedSignals = 0;

      handle = createTaskWorker({
        redisUrl: url,
        queueName,
        dlqQueueName,
        concurrency: 1,
        policies: overrides,
        logger: silentLogger,
        handlers: {
          analyze_cv: async (_payload, ctx) => {
            attempts += 1;
            ctx.signal.addEventListener('abort', () => {
              abortedSignals += 1;
            });
            return new Promise<void>(() => {
              // tidak pernah selesai; harus diputus oleh timeout worker
            });
          },
        },
      });

      const { taskId } = await producer.enqueue({
        name: 'analyze_cv',
        payload: { cvId: 'cv-slow-1' },
        userId: 'user-slow',
        role: 'seeker',
        requestId: 'req-slow-1',
      });

      const dlqRecord = await waitFor(async () => handle?.dlq.get(taskId), 'DLQ timeout');
      expect(attempts).toBe(2);
      expect(abortedSignals).toBe(2);
      expect(dlqRecord?.failure).toMatchObject({
        reason: 'max_attempts_exhausted',
        attemptsMade: 2,
        maxAttempts: 2,
        errorName: 'TaskTimeoutError',
        errorCode: 'TASK_TIMEOUT',
      });
      expect(dlqRecord?.failure.errorMessage).toContain('30 ms');
    } finally {
      await dispose(producer, handle, dlqQueueName);
    }
  }, 15_000);

  it('end-to-end GET /api/v1/tasks/{id}: pemilik/admin boleh, pengguna lain 403', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const producer = createTaskProducer({ redisUrl: url, queueName });

    try {
      const repo = new InMemoryAuthRepository();
      const owner = await seedTestUser(repo, `owner.${baseSuffix}@example.com`, 'seeker');
      const other = await seedTestUser(repo, `other.${baseSuffix}@example.com`, 'seeker');
      const admin = await seedTestUser(repo, `admin.${baseSuffix}@example.com`, 'admin');
      const authService = createTestAuthService(repo);

      const env = loadConfig({
        NODE_ENV: 'test',
        PORT: '3000',
        CORS_ORIGINS: 'http://localhost:5173',
        LOG_LEVEL: 'silent',
        APP_NAME: 'bridge-api',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
        JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
        REDIS_URL: url,
      });
      const app = createApp(env, { authService, taskQueue: producer });

      const { taskId } = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-http-1' },
        userId: owner.id,
        role: owner.role,
        requestId: 'req-http-1',
        idempotencyKey: 'http-1',
      });

      const ownerSession = await authService.login({
        email: owner.email,
        password: TEST_PASSWORD,
      });
      const otherSession = await authService.login({
        email: other.email,
        password: TEST_PASSWORD,
      });
      const adminSession = await authService.login({
        email: admin.email,
        password: TEST_PASSWORD,
      });

      const ownerRes = await request(app)
        .get(`/api/v1/tasks/${taskId}`)
        .set('Cookie', `${ACCESS_COOKIE}=${ownerSession.accessToken}`);

      expect(ownerRes.status).toBe(200);
      expect(ownerRes.body).toEqual({
        task_id: taskId,
        status: 'pending',
        owner: { user_id: owner.id, role: 'seeker' },
        error: null,
      });

      const otherRes = await request(app)
        .get(`/api/v1/tasks/${taskId}`)
        .set('Cookie', `${ACCESS_COOKIE}=${otherSession.accessToken}`);
      expect(otherRes.status).toBe(403);
      expect(otherRes.body.error.code).toBe('FORBIDDEN');

      const adminRes = await request(app)
        .get(`/api/v1/tasks/${taskId}`)
        .set('Cookie', `${ACCESS_COOKIE}=${adminSession.accessToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.task_id).toBe(taskId);
      expect(adminRes.body.owner.user_id).toBe(owner.id);

      const anonymousRes = await request(app).get(`/api/v1/tasks/${taskId}`);
      expect(anonymousRes.status).toBe(401);

      const missingRes = await request(app)
        .get('/api/v1/tasks/99999999-9999-4999-8999-999999999999')
        .set('Cookie', `${ACCESS_COOKIE}=${ownerSession.accessToken}`);
      expect(missingRes.status).toBe(404);
      expect(missingRes.body.error.code).toBe('NOT_FOUND');
    } finally {
      await dispose(producer, undefined, dlqQueueName);
    }
  }, 15_000);
});
