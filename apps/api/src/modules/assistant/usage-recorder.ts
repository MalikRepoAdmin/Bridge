import type { Logger } from 'pino';
import {
  aiUsageLogFields,
  type AlertManager,
  type MetricsRegistry,
} from '@bridge/shared';
import type { ApiAiUsageEvent } from '@bridge/core/assistant';

export interface ApiAiUsageRecorderOptions {
  logger: Logger;
  alertManager: AlertManager;
  metricsRegistry?: MetricsRegistry;
  serviceName: string;
}

/**
 * Mencatat token/biaya panggilan AI sinkron API dari header `X-AI-*`
 * (T-ORC-09, NFR-OBS-02/03) tanpa isi CV/pesan pengguna, memperbarui metrik,
 * dan memicu alert ambang biaya LLM.
 */
export function createApiAiUsageRecorder(
  options: ApiAiUsageRecorderOptions,
): (event: ApiAiUsageEvent) => void {
  return (event) => {
    const status = event.success ? 'success' : 'failed';
    const labels = { task_name: event.taskName };

    options.metricsRegistry?.increment('bridge_ai_calls_total', {
      ...labels,
      status,
    });

    if (event.durationMs !== undefined) {
      options.metricsRegistry?.observe(
        'bridge_ai_call_duration_seconds',
        labels,
        event.durationMs / 1000,
      );
    }
    if (event.inputTokens !== undefined && event.inputTokens > 0) {
      options.metricsRegistry?.increment(
        'bridge_ai_tokens_total',
        { ...labels, direction: 'input' },
        event.inputTokens,
      );
    }
    if (event.outputTokens !== undefined && event.outputTokens > 0) {
      options.metricsRegistry?.increment(
        'bridge_ai_tokens_total',
        { ...labels, direction: 'output' },
        event.outputTokens,
      );
    }
    if (event.costUsd !== undefined && event.costUsd > 0) {
      options.metricsRegistry?.increment(
        'bridge_ai_cost_usd_total',
        labels,
        event.costUsd,
      );
      options.alertManager.recordLlmCost({
        costUsd: event.costUsd,
        taskName: event.taskName,
        ...(event.requestId ? { requestId: event.requestId } : {}),
        ...(event.modelVersion ? { modelVersion: event.modelVersion } : {}),
      });
    }

    options.logger.info(
      {
        timestamp: new Date().toISOString(),
        event: 'ai_usage_recorded',
        service: options.serviceName,
        task_name: event.taskName,
        ...(event.requestId ? { request_id: event.requestId } : {}),
        user_id: event.userId,
        status,
        ...(event.errorCode ? { error_code: event.errorCode } : {}),
        ...(event.durationMs !== undefined ? { duration_ms: event.durationMs } : {}),
        ...aiUsageLogFields({
          ...(event.modelVersion ? { modelVersion: event.modelVersion } : {}),
          ...(event.inputTokens !== undefined ? { inputTokens: event.inputTokens } : {}),
          ...(event.outputTokens !== undefined ? { outputTokens: event.outputTokens } : {}),
          ...(event.costUsd !== undefined ? { costUsd: event.costUsd } : {}),
        }),
      },
      'ai_usage_recorded',
    );
  };
}
