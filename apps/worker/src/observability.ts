import type { Logger } from 'pino';
import type { WorkerEnv } from '@bridge/config';
import {
  AlertManager,
  createWebhookAlertSink,
  type AlertSink,
  type AlertThresholds,
  type MetricsRegistry,
} from '@bridge/shared';
import { errorLogFields } from './logger.js';

export function createWorkerAlertManager(
  env: WorkerEnv,
  metricsRegistry: MetricsRegistry,
  logger: Logger,
  extraSinks: AlertSink[] = [],
): AlertManager {
  const thresholds: Partial<AlertThresholds> = {
    dlqThreshold: env.ALERT_DLQ_THRESHOLD,
    errorRateThreshold: env.ALERT_ERROR_RATE_THRESHOLD,
    errorRateMinRequests: env.ALERT_ERROR_RATE_MIN_REQUESTS,
    errorRateWindowMs: env.ALERT_ERROR_RATE_WINDOW_SECONDS * 1000,
    llmCostThresholdUsd: env.ALERT_LLM_COST_THRESHOLD_USD,
    llmCostWindowMs: env.ALERT_LLM_COST_WINDOW_SECONDS * 1000,
    cooldownMs: env.ALERT_COOLDOWN_SECONDS * 1000,
  };

  const sinks: AlertSink[] = [
    {
      send(alert) {
        logger.warn(
          {
            event: 'alert_triggered',
            alert_type: alert.type,
            severity: alert.severity,
            title: alert.title,
            message: alert.message,
            metric_value: alert.metric_value,
            threshold: alert.threshold,
            ...(alert.labels ? { labels: alert.labels } : {}),
            ...(alert.task_id ? { task_id: alert.task_id } : {}),
            ...(alert.task_name ? { task_name: alert.task_name } : {}),
            ...(alert.request_id ? { request_id: alert.request_id } : {}),
            ...(alert.error_code ? { error_code: alert.error_code } : {}),
          },
          'alert_triggered',
        );
      },
    },
    ...extraSinks,
  ];

  if (env.ALERT_WEBHOOK_URL) {
    sinks.push(createWebhookAlertSink({ url: env.ALERT_WEBHOOK_URL }));
  }

  return new AlertManager({
    service: env.APP_NAME,
    thresholds,
    sinks,
    metricsRegistry,
    onSinkError(error, alert) {
      logger.error(
        {
          event: 'alert_sink_failed',
          alert_type: alert.type,
          ...errorLogFields(error),
        },
        'alert_sink_failed',
      );
    },
  });
}
