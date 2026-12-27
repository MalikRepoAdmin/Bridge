import { Queue } from 'bullmq';
import type { MetricsRegistry } from '@bridge/shared';
import { resolveRedisConnection, type RedisConnectionConfig } from './connection.js';
import { DeadLetterQueue } from './dlq.js';
import type { TaskLogger } from './job-types.js';
import { DEAD_LETTER_QUEUE_NAME, TASK_QUEUE_NAME } from './policies.js';

export interface QueueDepthSnapshot {
  timestamp: string;
  queueName: string;
  dlqQueueName: string;
  /** Jumlah job menunggu/ditunda/prioritas + aktif di antrean utama. */
  queueDepth: number;
  /** Jumlah job yang belum diproses di DLQ (waiting/delayed/prioritized/active). */
  dlqDepth: number;
  queueCounts: Record<string, number>;
  dlqCounts: Record<string, number>;
}

export interface QueueMetricsCollectorOptions extends RedisConnectionConfig {
  metricsRegistry: MetricsRegistry;
  queueName?: string;
  dlqQueueName?: string;
  intervalMs?: number;
  logger?: TaskLogger;
}

export interface QueueMetricsCollector {
  readonly queueName: string;
  readonly dlqQueueName: string;
  collectOnce(): Promise<QueueDepthSnapshot>;
  getLastSnapshot(): QueueDepthSnapshot | null;
  start(): void;
  stop(): Promise<void>;
}

const PENDING_STATES = new Set(['waiting', 'delayed', 'prioritized', 'waiting-children', 'active']);

function sumDepth(counts: Record<string, number>): number {
  return Object.entries(counts).reduce(
    (total, [state, count]) => (PENDING_STATES.has(state) ? total + count : total),
    0,
  );
}

/**
 * Kolektor gauge kedalaman antrean utama dan DLQ untuk `/metrics`
 * (NFR-OBS-02). Polling berjalan di latar belakang dan tahan terhadap error
 * Redis sementara agar tidak menjatuhkan worker.
 */
export function createQueueMetricsCollector(
  options: QueueMetricsCollectorOptions,
): QueueMetricsCollector {
  const queueName = options.queueName ?? TASK_QUEUE_NAME;
  const dlqQueueName = options.dlqQueueName ?? DEAD_LETTER_QUEUE_NAME;
  const intervalMs = Math.max(50, options.intervalMs ?? 5_000);
  const registry = options.metricsRegistry;
  const logger = options.logger;

  const queue = new Queue(queueName, {
    connection: resolveRedisConnection(options),
  });
  const dlq = new DeadLetterQueue({
    redisUrl: options.redisUrl,
    connection: options.connection,
    queueName: dlqQueueName,
    logger,
  });

  queue.on('error', (err) => {
    logger?.warn(
      {
        event: 'queue_metrics_connection_error',
        queue: queueName,
        error_name: err.name,
        error_message: err.message,
      },
      'queue_metrics_connection_error',
    );
  });

  let lastSnapshot: QueueDepthSnapshot | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  function applyCounts(
    prefix: 'bridge_queue_jobs' | 'bridge_dlq_jobs',
    queueLabel: string,
    counts: Record<string, number>,
  ): void {
    for (const [state, count] of Object.entries(counts)) {
      registry.setGauge(prefix, { queue: queueLabel, state }, count);
    }
  }

  async function collectOnce(): Promise<QueueDepthSnapshot> {
    const [queueCounts, dlqCounts] = await Promise.all([
      queue.getJobCounts(),
      dlq.queue.getJobCounts(),
    ]);

    const queueDepth = sumDepth(queueCounts);
    const dlqDepth = sumDepth(dlqCounts);

    applyCounts('bridge_queue_jobs', queueName, queueCounts);
    applyCounts('bridge_dlq_jobs', dlqQueueName, dlqCounts);
    registry.setGauge('bridge_queue_depth', { queue: queueName }, queueDepth);
    registry.setGauge('bridge_dlq_depth', { queue: dlqQueueName }, dlqDepth);

    const snapshot: QueueDepthSnapshot = {
      timestamp: new Date().toISOString(),
      queueName,
      dlqQueueName,
      queueDepth,
      dlqDepth,
      queueCounts: { ...queueCounts },
      dlqCounts: { ...dlqCounts },
    };
    lastSnapshot = snapshot;
    return snapshot;
  }

  function start(): void {
    if (interval || stopped) return;

    void collectOnce().catch((err: unknown) => {
      logger?.warn(
        {
          event: 'queue_metrics_collect_failed',
          queue: queueName,
          dlq_queue: dlqQueueName,
          error_name: err instanceof Error ? err.name : 'Error',
          error_message: err instanceof Error ? err.message : String(err),
        },
        'queue_metrics_collect_failed',
      );
    });

    interval = setInterval(() => {
      void collectOnce().catch((err: unknown) => {
        logger?.warn(
          {
            event: 'queue_metrics_collect_failed',
            queue: queueName,
            dlq_queue: dlqQueueName,
            error_name: err instanceof Error ? err.name : 'Error',
            error_message: err instanceof Error ? err.message : String(err),
          },
          'queue_metrics_collect_failed',
        );
      });
    }, intervalMs);
    interval.unref?.();
  }

  async function stop(): Promise<void> {
    if (stopped) return;
    stopped = true;

    if (interval) {
      clearInterval(interval);
      interval = null;
    }

    await Promise.allSettled([queue.close(), dlq.close()]);
  }

  return {
    queueName,
    dlqQueueName,
    collectOnce,
    getLastSnapshot: () => lastSnapshot,
    start,
    stop,
  };
}
