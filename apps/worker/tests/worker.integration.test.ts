import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AlertManager, MetricsRegistry, type AlertEvent } from '@bridge/shared';
import {
  UnrecoverableError,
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

  it('menampilkan metrik kedalaman antrean, durasi tugas, laju gagal, dan mengirim alert DLQ', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const env = makeWorkerEnv({
      APP_NAME: 'bridge-worker-observability-integ',
      LOG_LEVEL: 'info',
      REDIS_URL: url,
      WORKER_CONCURRENCY: '2',
      QUEUE_METRICS_INTERVAL_MS: '50',
      ALERT_DLQ_THRESHOLD: '1',
    });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);
    const metricsRegistry = new MetricsRegistry({ service: env.APP_NAME });
    const alertEvents: AlertEvent[] = [];
    const alertManager = new AlertManager({
      service: env.APP_NAME,
      thresholds: { dlqThreshold: 1, cooldownMs: 0 },
      sinks: [{ send: (alert) => void alertEvents.push(alert) }],
      metricsRegistry,
    });

    const handlers: TaskHandlers = {
      parse_cv: async () => {
        throw new UnrecoverableError('Berkas CV rusak');
      },
      match: async () => ({ matched: true }),
      analyze_cv: async () => ({ analyzed: true }),
    };

    const runtime = createWorkerRuntime({
      env,
      handlers,
      logger,
      healthPort: 0,
      healthHost: '127.0.0.1',
      queueName,
      dlqQueueName,
      metricsRegistry,
      alertManager,
    });
    const producer = createTaskProducer({ redisUrl: url, queueName });
    const deadLetter = createDeadLetterQueue({ redisUrl: url, queueName: dlqQueueName });

    try {
      const info = await runtime.start();
      await runtime.waitUntilReady();

      // Job tertunda membuat kedalaman antrean > 0 saat gauge dipoll.
      await producer.enqueue({
        name: 'analyze_cv',
        payload: { cvId: 'cv-delayed-1' },
        userId: 'user-queue-depth',
        role: 'seeker',
        requestId: 'req-queue-depth',
        idempotencyKey: 'delayed-queue-depth-1',
        delayMs: 30_000,
      });

      await waitFor(
        async () => (metricsRegistry.getGauge('bridge_queue_depth', { queue: queueName }) ?? 0) >= 1,
        'gauge queue depth',
      );

      const failedTask = await producer.enqueue({
        name: 'parse_cv',
        payload: { cvId: 'cv-dlq-1' },
        userId: 'user-dlq',
        role: 'seeker',
        requestId: 'req-dlq-1',
        idempotencyKey: 'dlq-alert-1',
      });
      const okTask = await producer.enqueue({
        name: 'match',
        payload: { jobId: 'job-1', trigger: 'job_published' },
        userId: 'user-match',
        role: 'seeker',
        requestId: 'req-match-1',
        idempotencyKey: 'match-ok-1',
      });

      await waitFor(async () => deadLetter.get(failedTask.taskId), 'DLQ entry');
      await waitFor(async () => {
        const task = await producer.getTask(okTask.taskId);
        return task?.status === 'success' ? task : null;
      }, 'match task success');
      await waitFor(async () => alertEvents.length >= 1, 'DLQ alert');
      await waitFor(
        async () => (metricsRegistry.getGauge('bridge_dlq_depth', { queue: dlqQueueName }) ?? 0) >= 1,
        'DLQ depth gauge',
      );
      await alertManager.flush();

      expect(alertEvents[0]).toMatchObject({
        type: 'dlq',
        severity: 'critical',
        service: env.APP_NAME,
        task_id: failedTask.taskId,
        task_name: 'parse_cv',
        request_id: 'req-dlq-1',
        error_code: 'UNRECOVERABLE',
        metric_value: 1,
        threshold: 1,
        labels: {
          queue: dlqQueueName,
          task_name: 'parse_cv',
          reason: 'unrecoverable',
        },
      });

      const jsonRes = await fetch(`${info.baseUrl}/metrics?format=json`);
      expect(jsonRes.status).toBe(200);
      const snapshot = (await jsonRes.json()) as {
        counters: Array<{ name: string; labels: Record<string, string>; value: number }>;
        gauges: Array<{ name: string; labels: Record<string, string>; value: number }>;
        histograms: Array<{
          name: string;
          labels: Record<string, string>;
          count: number;
          sum: number;
        }>;
      };

      expect(snapshot.counters).toContainEqual({
        name: 'bridge_task_executions_total',
        labels: { task_name: 'parse_cv', status: 'failed' },
        value: 1,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_task_executions_total',
        labels: { task_name: 'match', status: 'success' },
        value: 1,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_task_failures_total',
        labels: { task_name: 'parse_cv', reason: 'unrecoverable' },
        value: 1,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_dlq_jobs_added_total',
        labels: {
          queue: dlqQueueName,
          task_name: 'parse_cv',
          reason: 'unrecoverable',
        },
        value: 1,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_alerts_total',
        labels: { alert_type: 'dlq', severity: 'critical' },
        value: 1,
      });
      expect(snapshot.gauges).toContainEqual({
        name: 'bridge_task_failure_rate',
        labels: { task_name: 'parse_cv' },
        value: 1,
      });
      expect(snapshot.gauges).toContainEqual({
        name: 'bridge_task_failure_rate',
        labels: { task_name: 'match' },
        value: 0,
      });
      expect(snapshot.gauges).toContainEqual({
        name: 'bridge_dlq_depth',
        labels: { queue: dlqQueueName },
        value: 1,
      });
      expect(
        snapshot.gauges.some(
          (sample) =>
            sample.name === 'bridge_queue_depth' &&
            sample.labels.queue === queueName &&
            sample.value >= 1,
        ),
      ).toBe(true);
      expect(
        snapshot.histograms.find(
          (sample) =>
            sample.name === 'bridge_task_duration_seconds' &&
            sample.labels.task_name === 'parse_cv',
        )?.count,
      ).toBe(1);

      const prometheusRes = await fetch(`${info.baseUrl}/metrics`);
      expect(prometheusRes.status).toBe(200);
      const prometheusText = await prometheusRes.text();
      expect(prometheusText).toContain('# TYPE bridge_queue_depth gauge');
      expect(prometheusText).toContain('# TYPE bridge_task_duration_seconds histogram');
      expect(prometheusText).toContain(
        'bridge_task_failure_rate{task_name="parse_cv"} 1',
      );

      const lines = capture.lines();
      expect(lines.find((line) => line.event === 'task_moved_to_dlq')).toMatchObject({
        service: env.APP_NAME,
        task_id: failedTask.taskId,
        task_name: 'parse_cv',
        request_id: 'req-dlq-1',
        user_id: 'user-dlq',
        queue: dlqQueueName,
        reason: 'unrecoverable',
        error_code: 'UNRECOVERABLE',
      });
    } finally {
      await runtime.stop('cleanup').catch(() => undefined);
      await deadLetter.close();
      await cleanupQueues(url, queueName, dlqQueueName, producer);
    }
  }, 20_000);

  it('mencatat token/biaya LLM per tugas dan memicu alert ambang biaya', async () => {
    const { queueName, dlqQueueName } = nextNames();
    const env = makeWorkerEnv({
      APP_NAME: 'bridge-worker-ai-cost-integ',
      LOG_LEVEL: 'info',
      REDIS_URL: url,
      WORKER_CONCURRENCY: '2',
      ALERT_LLM_COST_THRESHOLD_USD: '0.01',
      ALERT_LLM_COST_WINDOW_SECONDS: '60',
    });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);
    const metricsRegistry = new MetricsRegistry({ service: env.APP_NAME });
    const alertEvents: AlertEvent[] = [];
    const alertManager = new AlertManager({
      service: env.APP_NAME,
      thresholds: {
        llmCostThresholdUsd: 0.01,
        llmCostWindowMs: 60_000,
        cooldownMs: 60_000,
      },
      sinks: [{ send: (alert) => void alertEvents.push(alert) }],
      metricsRegistry,
    });

    const handlers: TaskHandlers = {
      analyze_cv: async (payload, ctx) => {
        ctx.recordAiUsage({
          modelVersion: 'model-uji-1',
          inputTokens: 1_200,
          outputTokens: 300,
          costUsd: 0.02,
          latencyMs: 150,
          success: true,
        });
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
      metricsRegistry,
      alertManager,
    });
    const producer = createTaskProducer({ redisUrl: url, queueName });

    try {
      const info = await runtime.start();
      await runtime.waitUntilReady();

      const { taskId } = await producer.enqueue({
        name: 'analyze_cv',
        payload: { cvId: 'cv-ai-payload-rahasia' },
        userId: 'user-ai',
        role: 'seeker',
        requestId: 'req-ai-1',
        idempotencyKey: 'ai-cost-1',
      });

      const task = await waitFor(async () => {
        const current = await producer.getTask(taskId);
        return current?.status === 'success' ? current : null;
      }, 'task success');
      expect(task.result).toEqual({ analyzed: 'cv-ai-payload-rahasia' });

      await waitFor(async () => alertEvents.length >= 1, 'LLM cost alert');
      await alertManager.flush();

      expect(alertEvents[0]).toMatchObject({
        type: 'llm_cost',
        severity: 'warning',
        service: env.APP_NAME,
        task_id: taskId,
        task_name: 'analyze_cv',
        request_id: 'req-ai-1',
        metric_value: 0.02,
        threshold: 0.01,
        labels: { task_name: 'analyze_cv', model_version: 'model-uji-1' },
      });

      const jsonRes = await fetch(`${info.baseUrl}/metrics?format=json`);
      const snapshot = (await jsonRes.json()) as {
        counters: Array<{ name: string; labels: Record<string, string>; value: number }>;
        gauges: Array<{ name: string; labels: Record<string, string>; value: number }>;
        histograms: Array<{
          name: string;
          labels: Record<string, string>;
          count: number;
          sum: number;
        }>;
      };

      expect(snapshot.counters).toContainEqual({
        name: 'bridge_ai_tokens_total',
        labels: { task_name: 'analyze_cv', direction: 'input' },
        value: 1_200,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_ai_tokens_total',
        labels: { task_name: 'analyze_cv', direction: 'output' },
        value: 300,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_ai_cost_usd_total',
        labels: { task_name: 'analyze_cv' },
        value: 0.02,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_ai_calls_total',
        labels: { task_name: 'analyze_cv', status: 'success' },
        value: 1,
      });
      expect(snapshot.counters).toContainEqual({
        name: 'bridge_alerts_total',
        labels: { alert_type: 'llm_cost', severity: 'warning' },
        value: 1,
      });
      const aiDuration = snapshot.histograms.find(
        (sample) =>
          sample.name === 'bridge_ai_call_duration_seconds' &&
          sample.labels.task_name === 'analyze_cv',
      );
      expect(aiDuration).toMatchObject({ count: 1 });
      expect(aiDuration?.sum).toBeCloseTo(0.15, 5);

      const lines = capture.lines();
      expect(lines.find((line) => line.event === 'ai_usage_recorded')).toMatchObject({
        service: env.APP_NAME,
        task_id: taskId,
        task_name: 'analyze_cv',
        request_id: 'req-ai-1',
        user_id: 'user-ai',
        status: 'success',
        model_version: 'model-uji-1',
        input_tokens: 1_200,
        output_tokens: 300,
        cost_usd: 0.02,
        duration_ms: 150,
      });
      expect(lines.find((line) => line.event === 'task_completed')).toMatchObject({
        task_id: taskId,
        task_name: 'analyze_cv',
        request_id: 'req-ai-1',
        status: 'success',
        model_version: 'model-uji-1',
        input_tokens: 1_200,
        output_tokens: 300,
        cost_usd: 0.02,
      });
      expect(capture.raw()).not.toContain('cv-ai-payload-rahasia');
    } finally {
      await runtime.stop('cleanup').catch(() => undefined);
      await cleanupQueues(url, queueName, dlqQueueName, producer);
    }
  }, 20_000);
});
