import type { Logger } from 'pino';
import type { AppEnv } from '@bridge/config';
import {
  AlertManager,
  createWebhookAlertSink,
  type AlertSink,
  type AlertThresholds,
  type MetricsRegistry,
} from '@bridge/shared';

function alertSinkErrorFields(error: unknown): {
  error_name: string;
  error_message: string;
  error_code: string;
} {
  if (error instanceof Error) {
    const code = (error as Error & { code?: unknown }).code;
    return {
      error_name: error.name,
      error_message: error.message,
      error_code: typeof code === 'string' ? code : 'ALERT_SINK_FAILED',
    };
  }
  return {
    error_name: 'UnknownError',
    error_message: String(error),
    error_code: 'ALERT_SINK_FAILED',
  };
}

export function createApiAlertManager(
  env: AppEnv,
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
          ...alertSinkErrorFields(error),
        },
        'alert_sink_failed',
      );
    },
  });
}
