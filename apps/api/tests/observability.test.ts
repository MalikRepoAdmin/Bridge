import { Writable } from 'node:stream';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { DestinationStream } from 'pino';
import { loadConfig } from '@bridge/config';
import {
  AlertManager,
  MetricsRegistry,
  createWebhookAlertSink,
  parseAiUsageHeaders,
  sanitizeAiUsageRecord,
  type AlertEvent,
} from '@bridge/shared';
import { createApp, createLogger } from '../src/app.js';
import { requestIdMiddleware } from '../src/http/middleware/request-id.js';
import { httpObservabilityMiddleware } from '../src/http/middleware/http-metrics.js';
import { notFoundHandler } from '../src/http/middleware/not-found.js';
import { errorHandler } from '../src/http/middleware/error-handler.js';

function createLogCapture(): {
  destination: DestinationStream;
  raw(): string;
  lines(): Array<Record<string, unknown>>;
} {
  let buffer = '';
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      buffer += chunk.toString();
      callback();
    },
  }) as unknown as DestinationStream;

  return {
    destination,
    raw: () => buffer,
    lines: () =>
      buffer
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

function makeEnv(overrides: Record<string, string> = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    PORT: '3000',
    CORS_ORIGINS: 'http://localhost:5173',
    LOG_LEVEL: 'silent',
    APP_NAME: 'bridge-api-obs',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
    JWT_SECRET: 'observability-secret-yang-panjangnya-minimal-32',
    ...overrides,
  });
}

describe('T-ARC-11 observabilitas API: metrik, log JSON, dan alert', () => {
  it('MetricsRegistry mengekspor counter/gauge/histogram ke JSON dan Prometheus', () => {
    const registry = new MetricsRegistry({
      service: 'bridge-test',
      defaultBuckets: [0.1, 1],
      now: () => new Date('2026-12-27T00:00:00.000Z'),
    });

    registry.increment('bridge_api_requests_total', { route: '/health', method: 'GET' }, 2);
    registry.increment('bridge_api_requests_total', { method: 'GET', route: '/health' }, 1);
    registry.setGauge('bridge_queue_depth', { queue: 'bridge-tasks' }, 4);
    registry.observe('bridge_api_request_duration_seconds', { route: '/health' }, 0.05);
    registry.observe('bridge_api_request_duration_seconds', { route: '/health' }, 0.25);
    registry.observe('bridge_api_request_duration_seconds', { route: '/health' }, 2);

    expect(registry.getCounter('bridge_api_requests_total', { method: 'GET', route: '/health' })).toBe(3);
    expect(registry.getGauge('bridge_queue_depth', { queue: 'bridge-tasks' })).toBe(4);

    const snapshot = registry.snapshot();
    expect(snapshot).toMatchObject({
      service: 'bridge-test',
      timestamp: '2026-12-27T00:00:00.000Z',
    });
    expect(snapshot.counters).toContainEqual({
      name: 'bridge_api_requests_total',
      labels: { method: 'GET', route: '/health' },
      value: 3,
    });
    expect(snapshot.gauges).toContainEqual({
      name: 'bridge_queue_depth',
      labels: { queue: 'bridge-tasks' },
      value: 4,
    });
    expect(snapshot.histograms).toContainEqual({
      name: 'bridge_api_request_duration_seconds',
      labels: { route: '/health' },
      count: 3,
      sum: 2.3,
      buckets: [
        { le: 0.1, count: 1 },
        { le: 1, count: 2 },
      ],
    });

    const prometheus = registry.toPrometheus();
    expect(prometheus).toContain('# TYPE bridge_api_requests_total counter');
    expect(prometheus).toContain(
      'bridge_api_requests_total{method="GET",route="/health"} 3',
    );
    expect(prometheus).toContain('# TYPE bridge_queue_depth gauge');
    expect(prometheus).toContain('bridge_queue_depth{queue="bridge-tasks"} 4');
    expect(prometheus).toContain('# TYPE bridge_api_request_duration_seconds histogram');
    expect(prometheus).toContain(
      'bridge_api_request_duration_seconds_bucket{le="0.1",route="/health"} 1',
    );
    expect(prometheus).toContain(
      'bridge_api_request_duration_seconds_bucket{le="1",route="/health"} 2',
    );
    expect(prometheus).toContain(
      'bridge_api_request_duration_seconds_bucket{le="+Inf",route="/health"} 3',
    );
    expect(prometheus).toContain(
      'bridge_api_request_duration_seconds_sum{route="/health"} 2.3',
    );
    expect(prometheus).toContain(
      'bridge_api_request_duration_seconds_count{route="/health"} 3',
    );

    registry.reset();
    expect(registry.snapshot().counters).toEqual([]);
  });

  it('parseAiUsageHeaders membaca X-AI-* case-insensitive dan sanitize menolak nilai invalid', () => {
    expect(
      parseAiUsageHeaders({
        'X-AI-Model-Version': 'gpt-4o-mini-2026-01',
        'x-ai-usage-input-tokens': '1200',
        'X-AI-Usage-Output-Tokens': 'invalid',
        'X-AI-Cost-USD': '0.0125',
      }),
    ).toEqual({
      modelVersion: 'gpt-4o-mini-2026-01',
      inputTokens: 1200,
      costUsd: 0.0125,
    });

    const headers = new Headers({
      'X-AI-Model-Version': 'model-v2',
      'X-AI-Usage-Input-Tokens': '42',
      'X-AI-Usage-Output-Tokens': '7',
      'X-AI-Cost-USD': '0.001',
    });
    expect(parseAiUsageHeaders(headers)).toEqual({
      modelVersion: 'model-v2',
      inputTokens: 42,
      outputTokens: 7,
      costUsd: 0.001,
    });
    expect(parseAiUsageHeaders({ 'X-AI-Cost-USD': '-1' })).toEqual({});

    expect(
      sanitizeAiUsageRecord({
        modelVersion: '  model-x  ',
        inputTokens: -5,
        outputTokens: 3.9,
        costUsd: Number.NaN,
        latencyMs: 120,
        success: false,
        errorCode: ' AI_UNAVAILABLE ',
      }),
    ).toEqual({
      modelVersion: 'model-x',
      outputTokens: 3,
      latencyMs: 120,
      success: false,
      errorCode: 'AI_UNAVAILABLE',
    });
  });

  it('AlertManager mengirim alert DLQ, laju galat, dan biaya LLM dengan cooldown serta sink webhook', async () => {
    let now = 1_000_000;
    const received: AlertEvent[] = [];
    const registry = new MetricsRegistry({ service: 'svc' });
    const manager = new AlertManager({
      service: 'svc',
      thresholds: {
        dlqThreshold: 2,
        cooldownMs: 1_000,
        errorRateThreshold: 0.5,
        errorRateMinRequests: 4,
        errorRateWindowMs: 1_000,
        llmCostThresholdUsd: 0.01,
        llmCostWindowMs: 1_000,
      },
      sinks: [{ send: (alert) => void received.push(alert) }],
      metricsRegistry: registry,
      now: () => now,
    });

    // DLQ di bawah ambang tidak memicu alert.
    expect(
      manager.recordDlq({ taskId: 't-1', taskName: 'parse_cv', reason: 'unrecoverable' }, 1),
    ).toBeNull();

    const dlqAlert = manager.recordDlq(
      {
        queue: 'bridge-tasks-dlq',
        taskId: 't-2',
        taskName: 'parse_cv',
        requestId: 'req-2',
        reason: 'max_attempts_exhausted',
        errorCode: 'TASK_FAILED',
      },
      2,
    );
    expect(dlqAlert).toMatchObject({
      type: 'dlq',
      severity: 'critical',
      service: 'svc',
      task_id: 't-2',
      task_name: 'parse_cv',
      request_id: 'req-2',
      error_code: 'TASK_FAILED',
      metric_value: 2,
      threshold: 2,
      labels: {
        queue: 'bridge-tasks-dlq',
        task_name: 'parse_cv',
        reason: 'max_attempts_exhausted',
      },
    });
    expect(JSON.stringify(dlqAlert)).not.toContain('payload');

    // Cooldown menahan alert sejenis.
    expect(
      manager.recordDlq({ taskId: 't-3', taskName: 'parse_cv', reason: 'unrecoverable' }, 3),
    ).toBeNull();
    now += 1_000;
    expect(
      manager.recordDlq({ taskId: 't-4', taskName: 'match', reason: 'unrecoverable' }, 3),
    ).not.toBeNull();

    // Laju galat: butuh minimal 4 request dalam jendela.
    now = 2_000_000;
    expect(manager.recordRequestOutcome({ isError: false })).toBeNull();
    expect(manager.recordRequestOutcome({ isError: false })).toBeNull();
    expect(manager.recordRequestOutcome({ isError: true })).toBeNull();
    const errorAlert = manager.recordRequestOutcome({ isError: true });
    expect(errorAlert).toMatchObject({
      type: 'error_rate',
      metric_value: 0.5,
      threshold: 0.5,
    });
    expect(manager.getErrorRate()).toBe(0.5);
    expect(manager.recordRequestOutcome({ isError: true })).toBeNull(); // cooldown
    now += 1_001;
    expect(manager.getErrorRate()).toBe(0);

    // Akumulasi biaya LLM dalam jendela.
    expect(manager.getErrorRate()).toBe(0);
    now = 3_000_000;
    expect(manager.recordLlmCost({ costUsd: 0.006, taskName: 'match' })).toBeNull();
    const costAlert = manager.recordLlmCost({
      costUsd: 0.006,
      taskId: 'task-ai',
      taskName: 'match',
      requestId: 'req-ai',
      modelVersion: 'model-v1',
    });
    expect(costAlert).toMatchObject({
      type: 'llm_cost',
      metric_value: 0.012,
      threshold: 0.01,
      task_id: 'task-ai',
      task_name: 'match',
      labels: { task_name: 'match', model_version: 'model-v1' },
    });
    expect(manager.getLlmCostWindowUsd()).toBe(0.012);

    await manager.flush();
    expect(received.map((alert) => alert.type)).toEqual([
      'dlq',
      'dlq',
      'error_rate',
      'llm_cost',
    ]);
    expect(
      registry.getCounter('bridge_alerts_total', {
        alert_type: 'dlq',
        severity: 'critical',
      }),
    ).toBe(2);

    // Webhook sink mengirim JSON AlertEvent dan melaporkan kegagalan HTTP.
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const webhookManager = new AlertManager({
      service: 'svc-webhook',
      thresholds: { cooldownMs: 0, dlqThreshold: 1 },
      sinks: [
        createWebhookAlertSink({
          url: 'https://alerts.example.test/hook',
          fetchImpl: async (url, init) => {
            calls.push({ url: String(url), init });
            return new Response(null, { status: 204 });
          },
        }),
      ],
    });
    webhookManager.recordDlq({ taskId: 't-webhook', taskName: 'parse_cv', reason: 'unrecoverable' });
    await webhookManager.flush();

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://alerts.example.test/hook');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(new Headers(calls[0]?.init?.headers).get('x-bridge-alert-type')).toBe('dlq');
    const body = JSON.parse(String(calls[0]?.init?.body)) as AlertEvent;
    expect(body).toMatchObject({
      type: 'dlq',
      service: 'svc-webhook',
      task_id: 't-webhook',
      task_name: 'parse_cv',
    });

    const sinkErrors: unknown[] = [];
    const failingWebhook = new AlertManager({
      service: 'svc-fail',
      thresholds: { cooldownMs: 0, dlqThreshold: 1 },
      sinks: [
        createWebhookAlertSink({
          url: 'https://alerts.example.test/fail',
          fetchImpl: async () => new Response('gagal', { status: 500 }),
        }),
      ],
      onSinkError: (error) => void sinkErrors.push(error),
    });
    failingWebhook.recordDlq({ taskId: 't-fail', taskName: 'parse_cv', reason: 'unrecoverable' });
    await failingWebhook.flush();
    expect(sinkErrors).toHaveLength(1);
  });

  it('GET /metrics API menampilkan latensi/request, /health tetap OK, dan log JSON memuat field kanonik', async () => {
    const env = makeEnv({ LOG_LEVEL: 'info', APP_NAME: 'bridge-api-obs' });
    const capture = createLogCapture();
    const logger = createLogger(env, capture.destination);
    const registry = new MetricsRegistry({ service: env.APP_NAME });
    const alertEvents: AlertEvent[] = [];
    const alerts = new AlertManager({
      service: env.APP_NAME,
      thresholds: { cooldownMs: 60_000 },
      sinks: [{ send: (alert) => void alertEvents.push(alert) }],
      metricsRegistry: registry,
    });

    const app = createApp(env, {
      logger,
      metricsRegistry: registry,
      alertManager: alerts,
    });

    const health = await request(app).get('/health').set('X-Request-ID', 'req-obs-health');
    expect(health.status).toBe(200);
    expect(health.headers['x-request-id']).toBe('req-obs-health');

    const missing = await request(app).get('/tidak-ada').set('X-Request-ID', 'req-obs-404');
    expect(missing.status).toBe(404);

    const prom = await request(app)
      .get('/metrics')
      .set('X-Request-ID', 'req-obs-metrics');
    expect(prom.status).toBe(200);
    expect(prom.headers['x-request-id']).toBe('req-obs-metrics');
    expect(prom.headers['content-type']).toContain('text/plain');
    expect(prom.text).toContain('bridge_api_requests_total');
    expect(prom.text).toContain('bridge_api_request_duration_seconds');
    expect(prom.text).toContain('route="/health"');
    expect(prom.text).not.toContain('route="/metrics"');

    const jsonRes = await request(app)
      .get('/metrics?format=json')
      .set('X-Request-ID', 'req-obs-json');
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    const snapshot = jsonRes.body as {
      service: string;
      counters: Array<{ name: string; labels: Record<string, string>; value: number }>;
      gauges: Array<{ name: string; labels: Record<string, string>; value: number }>;
      histograms: Array<{ name: string; labels: Record<string, string>; count: number }>;
    };
    expect(snapshot.service).toBe(env.APP_NAME);
    expect(snapshot.counters).toContainEqual({
      name: 'bridge_api_requests_total',
      labels: { method: 'GET', route: '/health', status_code: '200' },
      value: 1,
    });
    expect(snapshot.counters).toContainEqual({
      name: 'bridge_api_requests_total',
      labels: { method: 'GET', route: 'unmatched', status_code: '404' },
      value: 1,
    });
    expect(snapshot.counters.some((sample) => sample.labels.route === '/metrics')).toBe(false);
    expect(
      snapshot.histograms.some(
        (sample) =>
          sample.name === 'bridge_api_request_duration_seconds' &&
          sample.labels.route === '/health' &&
          sample.count >= 1,
      ),
    ).toBe(true);
    expect(snapshot.gauges).toContainEqual({
      name: 'bridge_api_error_rate',
      labels: {},
      value: 0,
    });

    // Tidak ada 5xx sehingga alert laju galat belum terpicu.
    await alerts.flush();
    expect(alertEvents).toEqual([]);

    const lines = capture.lines();
    const healthLog = lines.find((line) => line.request_id === 'req-obs-health');
    expect(healthLog).toMatchObject({
      level: 'info',
      service: env.APP_NAME,
      request_id: 'req-obs-health',
      status: 'success',
      req: { method: 'GET', path: '/health' },
      res: { status_code: 200 },
    });
    expect(typeof healthLog?.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(String(healthLog?.timestamp)))).toBe(false);
    expect(typeof healthLog?.duration_ms).toBe('number');

    const notFoundLog = lines.find((line) => line.request_id === 'req-obs-404');
    expect(notFoundLog).toMatchObject({
      level: 'warn',
      service: env.APP_NAME,
      request_id: 'req-obs-404',
      status: 'failed',
      error_code: 'NOT_FOUND',
      req: { method: 'GET', path: '/tidak-ada' },
      res: { status_code: 404 },
    });
    expect(typeof notFoundLog?.duration_ms).toBe('number');
  });

  it('middleware metrik API memicu alert laju galat saat 5xx melewati ambang', async () => {
    const env = makeEnv({ LOG_LEVEL: 'silent', APP_NAME: 'bridge-api-err' });
    const logger = createLogger(env);
    const registry = new MetricsRegistry({ service: env.APP_NAME });
    const alertEvents: AlertEvent[] = [];
    const alerts = new AlertManager({
      service: env.APP_NAME,
      thresholds: {
        errorRateThreshold: 0.5,
        errorRateMinRequests: 4,
        errorRateWindowMs: 60_000,
        cooldownMs: 60_000,
      },
      sinks: [{ send: (alert) => void alertEvents.push(alert) }],
      metricsRegistry: registry,
    });

    const mini = express();
    mini.disable('x-powered-by');
    mini.use(requestIdMiddleware);
    mini.use(httpObservabilityMiddleware({ registry, alerts }));
    mini.get('/ok', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    mini.get('/boom', () => {
      throw new Error('kerusakan internal');
    });
    mini.use(notFoundHandler);
    mini.use(errorHandler);

    expect((await request(mini).get('/ok')).status).toBe(200);
    expect((await request(mini).get('/ok')).status).toBe(200);
    expect((await request(mini).get('/boom')).status).toBe(500);
    expect((await request(mini).get('/boom')).status).toBe(500);

    await alerts.flush();

    expect(alertEvents).toHaveLength(1);
    expect(alertEvents[0]).toMatchObject({
      type: 'error_rate',
      severity: 'warning',
      service: env.APP_NAME,
      metric_value: 0.5,
      threshold: 0.5,
      labels: { errors: '2', total_requests: '4' },
    });
    expect(registry.getCounter('bridge_api_errors_total', { method: 'GET', route: '/boom', status_code: 500 })).toBe(2);
    expect(registry.getGauge('bridge_api_error_rate', {})).toBe(0.5);
    expect(
      registry.getHistogram('bridge_api_request_duration_seconds', { method: 'GET', route: '/boom' })
        ?.count,
    ).toBe(2);
  });
});
