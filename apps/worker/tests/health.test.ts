import { describe, expect, it } from 'vitest';
import { MetricsRegistry } from '@bridge/shared';
import {
  createHealthServer,
  type WorkerHealthSnapshot,
} from '../src/health.js';
import { createWorkerLogger } from '../src/logger.js';
import { createLogCapture } from './helpers/log-capture.js';
import { makeWorkerEnv } from './helpers/worker-env.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('T-ARC-07 health server worker (liveness/readiness)', () => {
  it('melayani /health, /health/ready, request-id, dan galat 404 JSON', async () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-worker-health', LOG_LEVEL: 'debug' });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);

    let snapshot: WorkerHealthSnapshot = {
      state: 'running',
      redisReady: true,
      shuttingDown: false,
      concurrency: 5,
      queue: 'bridge-tasks',
    };

    const metricsRegistry = new MetricsRegistry({ service: env.APP_NAME });
    metricsRegistry.setGauge('bridge_queue_depth', { queue: 'bridge-tasks' }, 3);
    metricsRegistry.increment('bridge_task_executions_total', {
      task_name: 'parse_cv',
      status: 'success',
    });

    const health = createHealthServer({
      serviceName: env.APP_NAME,
      logger,
      getSnapshot: () => snapshot,
      metricsRegistry,
      startedAt: Date.now() - 5_000,
    });

    const info = await health.start(0, '127.0.0.1');

    try {
      expect(info.port).toBeGreaterThan(0);
      expect(info.baseUrl).toBe(`http://127.0.0.1:${info.port}`);

      const live = await fetch(`${info.baseUrl}/health`, {
        headers: { 'X-Request-ID': 'req-health-1' },
      });
      expect(live.status).toBe(200);
      expect(live.headers.get('x-request-id')).toBe('req-health-1');
      expect(live.headers.get('cache-control')).toBe('no-store');
      const liveBody = (await live.json()) as Record<string, unknown>;
      expect(liveBody).toMatchObject({
        status: 'ok',
        service: 'bridge-worker-health',
        role: 'worker',
        state: 'running',
        request_id: 'req-health-1',
      });
      expect(typeof liveBody.timestamp).toBe('string');
      expect(Number(liveBody.uptime_seconds)).toBeGreaterThanOrEqual(4);

      const ready = await fetch(`${info.baseUrl}/health/ready`, {
        headers: { 'X-Request-ID': 'req-ready-1' },
      });
      expect(ready.status).toBe(200);
      const readyBody = (await ready.json()) as Record<string, unknown>;
      expect(readyBody).toMatchObject({
        status: 'ok',
        service: 'bridge-worker-health',
        role: 'worker',
        state: 'running',
        request_id: 'req-ready-1',
        checks: { redis: 'ok' },
      });

      snapshot = { ...snapshot, redisReady: false };
      const notReady = await fetch(`${info.baseUrl}/health/ready`);
      expect(notReady.status).toBe(503);
      expect(await notReady.json()).toMatchObject({
        status: 'unavailable',
        checks: { redis: 'unavailable' },
      });

      snapshot = { ...snapshot, redisReady: true, shuttingDown: true, state: 'stopping' };
      const stopping = await fetch(`${info.baseUrl}/health/ready`);
      expect(stopping.status).toBe(503);
      expect(await stopping.json()).toMatchObject({ state: 'stopping', status: 'unavailable' });

      const liveWhileStopping = await fetch(`${info.baseUrl}/health`);
      expect(liveWhileStopping.status).toBe(200);

      const missing = await fetch(`${info.baseUrl}/tidak-ada`, {
        headers: { 'X-Request-ID': 'req-404' },
      });
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'Sumber daya tidak ditemukan',
          details: [],
          request_id: 'req-404',
        },
      });

      const unsafeId = await fetch(`${info.baseUrl}/health`, {
        headers: { 'X-Request-ID': 'bad id <script>' },
      });
      expect(unsafeId.status).toBe(200);
      const generatedId = unsafeId.headers.get('x-request-id');
      expect(generatedId).toMatch(UUID_PATTERN);
      expect(((await unsafeId.json()) as { request_id: string }).request_id).toBe(generatedId);

      const prometheus = await fetch(`${info.baseUrl}/metrics`, {
        headers: { 'X-Request-ID': 'req-metrics-1' },
      });
      expect(prometheus.status).toBe(200);
      expect(prometheus.headers.get('content-type')).toContain('text/plain');
      expect(prometheus.headers.get('x-request-id')).toBe('req-metrics-1');
      const prometheusText = await prometheus.text();
      expect(prometheusText).toContain('# TYPE bridge_queue_depth gauge');
      expect(prometheusText).toContain('bridge_queue_depth{queue="bridge-tasks"} 3');
      expect(prometheusText).toContain(
        'bridge_task_executions_total{status="success",task_name="parse_cv"} 1',
      );

      const metricsJson = await fetch(`${info.baseUrl}/metrics?format=json`, {
        headers: { 'X-Request-ID': 'req-metrics-json' },
      });
      expect(metricsJson.status).toBe(200);
      expect(metricsJson.headers.get('content-type')).toContain('application/json');
      expect(await metricsJson.json()).toMatchObject({
        service: 'bridge-worker-health',
        gauges: [
          { name: 'bridge_queue_depth', labels: { queue: 'bridge-tasks' }, value: 3 },
        ],
        counters: [
          {
            name: 'bridge_task_executions_total',
            labels: { status: 'success', task_name: 'parse_cv' },
            value: 1,
          },
        ],
      });

      const healthLogs = capture.lines().filter((line) => line.event === 'worker_health_request');
      expect(healthLogs.length).toBeGreaterThanOrEqual(6);
      for (const line of healthLogs) {
        expect(line.service).toBe('bridge-worker-health');
        expect(typeof line.timestamp).toBe('string');
        expect(line.level).toBe('debug');
        expect(typeof line.duration_ms).toBe('number');
        expect(typeof line.request_id).toBe('string');
      }

      const metricsLogs = capture.lines().filter((line) => line.event === 'worker_metrics_request');
      expect(metricsLogs).toHaveLength(2);
      expect(metricsLogs[0]).toMatchObject({
        service: 'bridge-worker-health',
        method: 'GET',
        path: '/metrics',
        status_code: 200,
        request_id: 'req-metrics-1',
      });
    } finally {
      await health.close();
    }

    await expect(fetch(`${info.baseUrl}/health`)).rejects.toThrow();
    await health.close();
  });
});
