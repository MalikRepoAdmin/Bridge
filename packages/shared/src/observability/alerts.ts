import type { MetricsRegistry } from './metrics.js';

export type AlertType = 'dlq' | 'error_rate' | 'llm_cost';
export type AlertSeverity = 'warning' | 'critical';

export interface AlertEvent {
  type: AlertType;
  severity: AlertSeverity;
  service: string;
  timestamp: string;
  title: string;
  message: string;
  metric_value: number;
  threshold: number;
  labels?: Record<string, string>;
  task_id?: string;
  task_name?: string;
  request_id?: string;
  error_code?: string;
}

export interface AlertSink {
  send(alert: AlertEvent): void | Promise<void>;
}

export interface AlertThresholds {
  /** Kedalaman DLQ minimal sebelum alert dikirim. */
  dlqThreshold: number;
  /** Proporsi galat server (5xx) minimal dalam jendela pengamatan (0..1). */
  errorRateThreshold: number;
  /** Jumlah request minimal dalam jendela sebelum laju galat dievaluasi. */
  errorRateMinRequests: number;
  /** Jendela pengamatan laju galat API (ms). */
  errorRateWindowMs: number;
  /** Akumulasi biaya LLM dalam jendela yang memicu alert (USD). */
  llmCostThresholdUsd: number;
  /** Jendela akumulasi biaya LLM (ms). */
  llmCostWindowMs: number;
  /** Jeda minimal antar alert sejenis (ms); 0 = tanpa cooldown. */
  cooldownMs: number;
}

export const DEFAULT_ALERT_THRESHOLDS: Readonly<AlertThresholds> = Object.freeze({
  dlqThreshold: 1,
  errorRateThreshold: 0.05,
  errorRateMinRequests: 20,
  errorRateWindowMs: 60_000,
  llmCostThresholdUsd: 5,
  llmCostWindowMs: 3_600_000,
  cooldownMs: 300_000,
});

export interface AlertManagerOptions {
  service: string;
  thresholds?: Partial<AlertThresholds>;
  sinks?: AlertSink[];
  metricsRegistry?: MetricsRegistry;
  onSinkError?: (error: unknown, alert: AlertEvent) => void;
  now?: () => number;
}

export interface DlqAlertInput {
  queue?: string;
  taskId?: string;
  taskName?: string;
  requestId?: string;
  reason?: string;
  errorCode?: string;
}

export interface RequestOutcomeInput {
  isError: boolean;
  /** Waktu kejadian (ms epoch); default memakai jam AlertManager. */
  timestampMs?: number;
}

export interface LlmCostAlertInput {
  costUsd: number;
  taskId?: string;
  taskName?: string;
  requestId?: string;
  modelVersion?: string;
}

interface TimedFlag {
  at: number;
  flag: boolean;
}

interface TimedCost {
  at: number;
  costUsd: number;
}

export function resolveAlertThresholds(
  overrides: Partial<AlertThresholds> = {},
): AlertThresholds {
  const merged = { ...DEFAULT_ALERT_THRESHOLDS, ...overrides };
  return {
    dlqThreshold: Math.max(1, Math.trunc(merged.dlqThreshold)),
    errorRateThreshold: Math.min(1, Math.max(0, merged.errorRateThreshold)),
    errorRateMinRequests: Math.max(1, Math.trunc(merged.errorRateMinRequests)),
    errorRateWindowMs: Math.max(1, Math.trunc(merged.errorRateWindowMs)),
    llmCostThresholdUsd: Math.max(0, merged.llmCostThresholdUsd),
    llmCostWindowMs: Math.max(1, Math.trunc(merged.llmCostWindowMs)),
    cooldownMs: Math.max(0, Math.trunc(merged.cooldownMs)),
  };
}

function roundMetric(value: number): number {
  return Number(value.toPrecision(12));
}

/**
 * Mesin alert sederhana untuk DLQ, laju galat API, dan biaya LLM
 * (NFR-OBS-03, TRD-16 §10). Alert dikirim ke seluruh sink (log/webhook) dengan
 * cooldown per jenis agar tidak membanjiri kanal tim.
 */
export class AlertManager {
  readonly service: string;
  readonly thresholds: AlertThresholds;

  private readonly sinks: AlertSink[];
  private readonly metricsRegistry?: MetricsRegistry;
  private readonly onSinkError?: (error: unknown, alert: AlertEvent) => void;
  private readonly now: () => number;

  private readonly requestOutcomes: TimedFlag[] = [];
  private readonly llmCosts: TimedCost[] = [];
  private readonly lastTriggeredAt = new Map<string, number>();
  private readonly pendingDispatches = new Set<Promise<void>>();

  constructor(options: AlertManagerOptions) {
    this.service = options.service;
    this.thresholds = resolveAlertThresholds(options.thresholds);
    this.sinks = options.sinks ? [...options.sinks] : [];
    this.metricsRegistry = options.metricsRegistry;
    this.onSinkError = options.onSinkError;
    this.now = options.now ?? (() => Date.now());
  }

  private dispatch(alert: AlertEvent): void {
    for (const sink of this.sinks) {
      let dispatchPromise: Promise<void>;
      dispatchPromise = Promise.resolve()
        .then(() => sink.send(alert))
        .catch((error: unknown) => {
          this.onSinkError?.(error, alert);
        })
        .finally(() => {
          this.pendingDispatches.delete(dispatchPromise);
        });
      this.pendingDispatches.add(dispatchPromise);
    }
  }

  private emit(event: Omit<AlertEvent, 'service' | 'timestamp'>, dedupKey: string): AlertEvent | null {
    const nowMs = this.now();
    const last = this.lastTriggeredAt.get(dedupKey);

    if (
      last !== undefined &&
      this.thresholds.cooldownMs > 0 &&
      nowMs - last < this.thresholds.cooldownMs
    ) {
      return null;
    }

    const alert: AlertEvent = {
      ...event,
      service: this.service,
      timestamp: new Date(nowMs).toISOString(),
    };

    this.lastTriggeredAt.set(dedupKey, nowMs);
    this.metricsRegistry?.increment('bridge_alerts_total', {
      alert_type: alert.type,
      severity: alert.severity,
    });
    this.dispatch(alert);
    return alert;
  }

  /** Evaluasi kedalaman DLQ; default depth=1 untuk satu tugas yang baru masuk DLQ. */
  recordDlq(input: DlqAlertInput, depth = 1): AlertEvent | null {
    if (!Number.isFinite(depth) || depth < this.thresholds.dlqThreshold) {
      return null;
    }

    const taskName = input.taskName ?? 'unknown';
    const reason = input.reason ?? 'unknown';

    return this.emit(
      {
        type: 'dlq',
        severity: 'critical',
        title: 'Tugas gagal masuk DLQ',
        message: `Tugas ${taskName} masuk DLQ (${reason}) pada kedalaman ${depth} (ambang ${this.thresholds.dlqThreshold}).`,
        metric_value: depth,
        threshold: this.thresholds.dlqThreshold,
        labels: {
          queue: input.queue ?? 'bridge-tasks-dlq',
          task_name: taskName,
          reason,
        },
        ...(input.taskId ? { task_id: input.taskId } : {}),
        ...(input.taskName ? { task_name: input.taskName } : {}),
        ...(input.requestId ? { request_id: input.requestId } : {}),
        ...(input.errorCode ? { error_code: input.errorCode } : {}),
      },
      'dlq',
    );
  }

  private pruneRequestOutcomes(nowMs: number): void {
    const cutoff = nowMs - this.thresholds.errorRateWindowMs;
    while (this.requestOutcomes.length > 0 && this.requestOutcomes[0]!.at < cutoff) {
      this.requestOutcomes.shift();
    }
  }

  /** Catat hasil request API (5xx = galat) dan evaluasi laju galat jendela berjalan. */
  recordRequestOutcome(input: RequestOutcomeInput): AlertEvent | null {
    const at = input.timestampMs ?? this.now();
    this.requestOutcomes.push({ at, flag: input.isError });
    this.pruneRequestOutcomes(at);

    const total = this.requestOutcomes.length;
    const errors = this.requestOutcomes.filter((entry) => entry.flag).length;

    if (total < this.thresholds.errorRateMinRequests) {
      return null;
    }

    const rate = errors / total;
    if (rate < this.thresholds.errorRateThreshold) {
      return null;
    }

    return this.emit(
      {
        type: 'error_rate',
        severity: 'warning',
        title: 'Laju galat API melewati ambang',
        message: `Laju galat API ${(rate * 100).toFixed(2)}% (${errors}/${total}) melewati ambang ${(this.thresholds.errorRateThreshold * 100).toFixed(2)}%.`,
        metric_value: roundMetric(rate),
        threshold: this.thresholds.errorRateThreshold,
        labels: {
          errors: String(errors),
          total_requests: String(total),
          window_ms: String(this.thresholds.errorRateWindowMs),
        },
      },
      'error_rate',
    );
  }

  getErrorRate(): number {
    this.pruneRequestOutcomes(this.now());
    const total = this.requestOutcomes.length;
    if (total === 0) return 0;
    const errors = this.requestOutcomes.filter((entry) => entry.flag).length;
    return roundMetric(errors / total);
  }

  private pruneLlmCosts(nowMs: number): void {
    const cutoff = nowMs - this.thresholds.llmCostWindowMs;
    while (this.llmCosts.length > 0 && this.llmCosts[0]!.at < cutoff) {
      this.llmCosts.shift();
    }
  }

  /** Catat biaya LLM satu panggilan/tugas dan evaluasi akumulasi jendela berjalan. */
  recordLlmCost(input: LlmCostAlertInput): AlertEvent | null {
    if (!Number.isFinite(input.costUsd) || input.costUsd <= 0) {
      return null;
    }

    const nowMs = this.now();
    this.llmCosts.push({ at: nowMs, costUsd: input.costUsd });
    this.pruneLlmCosts(nowMs);

    const totalCost = this.llmCosts.reduce((total, entry) => total + entry.costUsd, 0);
    if (totalCost < this.thresholds.llmCostThresholdUsd) {
      return null;
    }

    return this.emit(
      {
        type: 'llm_cost',
        severity: 'warning',
        title: 'Biaya LLM melewati ambang',
        message: `Akumulasi biaya LLM $${totalCost.toFixed(4)} dalam ${this.thresholds.llmCostWindowMs} ms melewati ambang $${this.thresholds.llmCostThresholdUsd}.`,
        metric_value: roundMetric(totalCost),
        threshold: this.thresholds.llmCostThresholdUsd,
        labels: {
          window_ms: String(this.thresholds.llmCostWindowMs),
          task_name: input.taskName ?? 'unknown',
          ...(input.modelVersion ? { model_version: input.modelVersion } : {}),
        },
        ...(input.taskId ? { task_id: input.taskId } : {}),
        ...(input.taskName ? { task_name: input.taskName } : {}),
        ...(input.requestId ? { request_id: input.requestId } : {}),
      },
      'llm_cost',
    );
  }

  getLlmCostWindowUsd(): number {
    this.pruneLlmCosts(this.now());
    return roundMetric(this.llmCosts.reduce((total, entry) => total + entry.costUsd, 0));
  }

  /** Menunggu semua pengiriman alert yang sedang berjalan selesai (untuk test/shutdown). */
  async flush(): Promise<void> {
    while (this.pendingDispatches.size > 0) {
      await Promise.allSettled([...this.pendingDispatches]);
    }
  }
}

export interface WebhookAlertSinkOptions {
  url: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
}

/**
 * Sink alert ke kanal tim via HTTP webhook (mis. Slack/Discord/ops webhook).
 * Tidak dipakai bila `ALERT_WEBHOOK_URL` kosong. Body berupa JSON `AlertEvent`.
 */
export function createWebhookAlertSink(options: WebhookAlertSinkOptions): AlertSink {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 5_000;

  return {
    async send(alert: AlertEvent): Promise<void> {
      if (typeof fetchFn !== 'function') {
        throw new Error('fetch tidak tersedia untuk webhook alert');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchFn(options.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Bridge-Alert-Type': alert.type,
            'X-Bridge-Alert-Severity': alert.severity,
            ...options.headers,
          },
          body: JSON.stringify(alert),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error(`Webhook alert merespons HTTP ${response.status}`);
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
