import type { Logger } from 'pino';
import type { WorkerEnv } from '@bridge/config';
import { AlertManager, MetricsRegistry } from '@bridge/shared';
import {
  DEAD_LETTER_QUEUE_NAME,
  TASK_QUEUE_NAME,
  createQueueMetricsCollector,
  createTaskWorker,
  type QueueMetricsCollector,
  type TaskHandlers,
  type TaskWorkerHandle,
  type TaskWorkerMetrics,
  type TaskWorkerOptions,
} from '@bridge/queue';
import {
  createHealthServer,
  type HealthServerHandle,
  type HealthServerListenInfo,
  type WorkerHealthSnapshot,
  type WorkerRuntimeState,
} from './health.js';
import { createTaskLoggerAdapter, createWorkerLogger, errorLogFields } from './logger.js';
import { createWorkerAlertManager } from './observability.js';

type EventedBackend = {
  on?: (event: string, listener: () => void) => void;
  off?: (event: string, listener: () => void) => void;
};

export interface WorkerRuntimeOptions {
  env: WorkerEnv;
  handlers: TaskHandlers;
  logger?: Logger;
  /** Registry metrik; default dibuat dari `APP_NAME`. */
  metricsRegistry?: MetricsRegistry;
  /** Mesin alert kustom (mis. untuk pengujian); default memakai konfigurasi env + log/webhook. */
  alertManager?: AlertManager;
  /** Override port server health (0 = ephemeral, untuk pengujian). */
  healthPort?: number;
  /** Override host server health. */
  healthHost?: string;
  /** Override nama antrean utama (untuk pengujian terisolasi). */
  queueName?: string;
  /** Override nama antrean DLQ. */
  dlqQueueName?: string;
  /** Override interval polling kedalaman antrean (ms). */
  queueMetricsIntervalMs?: number;
  /** Paksa kolektor metrik antrean aktif/nonaktif (default aktif bila memakai worker nyata). */
  enableQueueMetrics?: boolean;
  /** Faktori kustom untuk pengujian unit tanpa Redis. */
  createWorkerHandle?: (options: TaskWorkerOptions) => TaskWorkerHandle;
}

export interface WorkerRuntime {
  readonly logger: Logger;
  readonly state: WorkerRuntimeState;
  readonly metrics: TaskWorkerMetrics;
  readonly metricsRegistry: MetricsRegistry;
  readonly alertManager: AlertManager;
  readonly healthInfo: HealthServerListenInfo | null;
  start(): Promise<HealthServerListenInfo>;
  waitUntilReady(): Promise<void>;
  stop(reason?: string): Promise<void>;
  getHealthSnapshot(): WorkerHealthSnapshot;
}

const ZERO_METRICS: TaskWorkerMetrics = {
  completed: 0,
  failed: 0,
  retried: 0,
  deadLettered: 0,
};

/**
 * Runtime `apps/worker`: menyambungkan worker glue `packages/queue` dengan
 * server health, log terstruktur, dan shutdown graceful (T-ARC-07).
 */
export function createWorkerRuntime(options: WorkerRuntimeOptions): WorkerRuntime {
  const { env, handlers } = options;
  const logger = options.logger ?? createWorkerLogger(env);
  const taskLogger = createTaskLoggerAdapter(logger);
  const metricsRegistry =
    options.metricsRegistry ?? new MetricsRegistry({ service: env.APP_NAME });
  const alertManager =
    options.alertManager ?? createWorkerAlertManager(env, metricsRegistry, logger);
  const queueName = options.queueName ?? TASK_QUEUE_NAME;
  const dlqQueueName = options.dlqQueueName ?? DEAD_LETTER_QUEUE_NAME;
  const requestedHealthPort = options.healthPort ?? env.WORKER_PORT;
  const healthHost = options.healthHost ?? env.WORKER_HOST;
  const workerFactory = options.createWorkerHandle ?? createTaskWorker;

  let state: WorkerRuntimeState = 'idle';
  let handle: TaskWorkerHandle | null = null;
  let healthServer: HealthServerHandle | null = null;
  let healthInfo: HealthServerListenInfo | null = null;
  let queueMetrics: QueueMetricsCollector | null = null;
  let redisReady = false;
  let startPromise: Promise<HealthServerListenInfo> | null = null;
  let stopPromise: Promise<void> | null = null;

  let workerReadyListener: (() => void) | null = null;
  let workerCloseListener: (() => void) | null = null;
  let backendReadyListener: (() => void) | null = null;
  let backendCloseListener: (() => void) | null = null;
  let backend: EventedBackend | null = null;

  function getHealthSnapshot(): WorkerHealthSnapshot {
    return {
      state,
      redisReady,
      shuttingDown: state === 'stopping' || state === 'stopped',
      concurrency: env.WORKER_CONCURRENCY,
      queue: queueName,
    };
  }

  function markReady(): void {
    if (redisReady) return;
    if (state === 'idle' || state === 'stopping' || state === 'stopped') return;
    redisReady = true;

    if (state === 'running') {
      logger.info(
        {
          event: 'worker_ready',
          queue: queueName,
          dlq_queue: dlqQueueName,
          concurrency: env.WORKER_CONCURRENCY,
        },
        'Worker siap memproses tugas',
      );
    }
  }

  function markLost(): void {
    if (!redisReady) return;
    redisReady = false;

    if (state === 'running') {
      logger.warn(
        {
          event: 'worker_connection_lost',
          queue: queueName,
        },
        'Koneksi Redis terputus; worker menunggu reconnect',
      );
    }
  }

  function attachWorkerLifecycle(workerHandle: TaskWorkerHandle): void {
    const worker = workerHandle.worker;

    workerReadyListener = () => markReady();
    workerCloseListener = () => markLost();
    worker.on('ready', workerReadyListener);
    worker.on('ioredis:close', workerCloseListener);

    backend = worker.getBackend() as unknown as EventedBackend;
    backendReadyListener = () => markReady();
    backendCloseListener = () => markLost();
    backend.on?.('ready', backendReadyListener);
    backend.on?.('close', backendCloseListener);

    void worker.waitUntilReady().then(markReady, () => undefined);
  }

  function detachWorkerLifecycle(workerHandle: TaskWorkerHandle): void {
    const worker = workerHandle.worker;

    if (workerReadyListener) worker.off('ready', workerReadyListener);
    if (workerCloseListener) worker.off('ioredis:close', workerCloseListener);
    if (backend) {
      if (backendReadyListener) backend.off?.('ready', backendReadyListener);
      if (backendCloseListener) backend.off?.('close', backendCloseListener);
    }

    workerReadyListener = null;
    workerCloseListener = null;
    backendReadyListener = null;
    backendCloseListener = null;
    backend = null;
  }

  async function doStart(): Promise<HealthServerListenInfo> {
    logger.info(
      {
        event: 'worker_starting',
        node_env: env.NODE_ENV,
        queue: queueName,
        dlq_queue: dlqQueueName,
        concurrency: env.WORKER_CONCURRENCY,
        health_host: healthHost,
        health_port: requestedHealthPort,
        handlers_registered: Object.keys(handlers),
      },
      'Memulai worker',
    );

    const server = createHealthServer({
      serviceName: env.APP_NAME,
      logger,
      getSnapshot: getHealthSnapshot,
      metricsRegistry,
    });
    healthServer = server;

    try {
      healthInfo = await server.start(requestedHealthPort, healthHost);
    } catch (err) {
      healthServer = null;
      state = 'stopped';
      throw err;
    }

    try {
      handle = workerFactory({
        redisUrl: env.REDIS_URL,
        concurrency: env.WORKER_CONCURRENCY,
        queueName,
        dlqQueueName,
        handlers,
        logger: taskLogger,
        serviceName: env.APP_NAME,
        metricsRegistry,
        alertManager,
      });
      attachWorkerLifecycle(handle);

      const shouldCollectQueueMetrics =
        options.enableQueueMetrics ?? options.createWorkerHandle === undefined;
      if (shouldCollectQueueMetrics) {
        queueMetrics = createQueueMetricsCollector({
          redisUrl: env.REDIS_URL,
          queueName,
          dlqQueueName,
          intervalMs: options.queueMetricsIntervalMs ?? env.QUEUE_METRICS_INTERVAL_MS,
          metricsRegistry,
          logger: taskLogger,
        });
        queueMetrics.start();
      }
    } catch (err) {
      if (queueMetrics) {
        await queueMetrics.stop().catch(() => undefined);
        queueMetrics = null;
      }
      if (handle) {
        await handle.close().catch(() => undefined);
        handle = null;
      }
      await server.close().catch(() => undefined);
      healthServer = null;
      healthInfo = null;
      state = 'stopped';
      throw err;
    }

    state = 'running';

    logger.info(
      {
        event: 'worker_started',
        queue: queueName,
        dlq_queue: dlqQueueName,
        concurrency: env.WORKER_CONCURRENCY,
        health_host: healthInfo.host,
        health_port: healthInfo.port,
        handlers_registered: Object.keys(handlers),
      },
      'Worker berhasil dijalankan',
    );

    return healthInfo;
  }

  function start(): Promise<HealthServerListenInfo> {
    if (state === 'stopping' || state === 'stopped') {
      return Promise.reject(new Error('Worker runtime tidak dapat dijalankan ulang'));
    }
    if (startPromise) {
      return startPromise;
    }
    if (state !== 'idle') {
      return Promise.reject(new Error('Worker runtime tidak dapat dijalankan ulang'));
    }

    state = 'starting';
    startPromise = doStart();
    return startPromise;
  }

  async function waitUntilReady(): Promise<void> {
    if (!startPromise) {
      throw new Error('Worker runtime belum dijalankan');
    }

    await startPromise;

    if (state !== 'running' || !handle) {
      throw new Error('Worker runtime tidak dalam keadaan berjalan');
    }

    await handle.worker.waitUntilReady();
    markReady();
  }

  async function doStop(reason: string): Promise<void> {
    const startedStoppingAt = Date.now();
    state = 'stopping';

    logger.info(
      {
        event: 'worker_shutdown_started',
        reason,
        queue: queueName,
        dlq_queue: dlqQueueName,
        concurrency: env.WORKER_CONCURRENCY,
      },
      'Menghentikan worker secara graceful',
    );

    let closeError: unknown;

    if (queueMetrics) {
      try {
        await queueMetrics.stop();
      } catch (err) {
        logger.warn(
          {
            event: 'worker_queue_metrics_close_error',
            queue: queueName,
            ...errorLogFields(err),
          },
          'Gagal menutup kolektor metrik antrean',
        );
      }
      queueMetrics = null;
    }

    if (healthServer) {
      try {
        await healthServer.close();
      } catch (err) {
        logger.warn(
          {
            event: 'worker_health_close_error',
            queue: queueName,
            ...errorLogFields(err),
          },
          'Gagal menutup server health',
        );
      }
      healthServer = null;
    }

    const currentHandle = handle;
    if (currentHandle) {
      try {
        await currentHandle.close();
      } catch (err) {
        closeError = err;
        logger.error(
          {
            event: 'worker_close_error',
            queue: queueName,
            ...errorLogFields(err),
          },
          'Gagal menutup worker secara bersih',
        );
      } finally {
        detachWorkerLifecycle(currentHandle);
        handle = null;
      }
    }

    redisReady = false;
    state = 'stopped';

    await alertManager.flush().catch(() => undefined);

    logger.info(
      {
        event: 'worker_shutdown_completed',
        reason,
        queue: queueName,
        duration_ms: Date.now() - startedStoppingAt,
      },
      'Worker berhenti bersih',
    );

    if (closeError) {
      throw closeError;
    }
  }

  async function stopInternal(reason: string): Promise<void> {
    if (state === 'starting' && startPromise) {
      await startPromise.catch(() => undefined);
    }

    if (state === 'idle') {
      state = 'stopped';
      return;
    }

    if (state === 'stopped') {
      return;
    }

    await doStop(reason);
  }

  function stop(reason = 'manual'): Promise<void> {
    if (stopPromise) {
      return stopPromise;
    }

    stopPromise = stopInternal(reason);
    return stopPromise;
  }

  return {
    logger,
    get state() {
      return state;
    },
    get metrics() {
      return handle?.metrics ?? ZERO_METRICS;
    },
    metricsRegistry,
    alertManager,
    get healthInfo() {
      return healthInfo;
    },
    start,
    waitUntilReady,
    stop,
    getHealthSnapshot,
  };
}
