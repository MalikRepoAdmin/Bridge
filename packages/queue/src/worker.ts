import { UnrecoverableError, Worker } from 'bullmq';
import { AppError } from '@bridge/shared';
import { resolveRedisConnection, type RedisConnectionConfig } from './connection.js';
import { DeadLetterQueue, type DeadLetterData } from './dlq.js';
import { TaskTimeoutError } from './errors.js';
import {
  isTaskEnvelope,
  type JobName,
  type TaskContext,
  type TaskEnvelope,
  type TaskHandlers,
  type TaskLogger,
} from './job-types.js';
import {
  DEAD_LETTER_QUEUE_NAME,
  resolveTaskPolicy,
  TASK_QUEUE_NAME,
  type TaskPolicyOverrides,
} from './policies.js';

type RuntimeTaskHandler = (payload: unknown, context: TaskContext) => unknown | Promise<unknown>;

export function isUnrecoverableError(err: unknown): boolean {
  return (
    err instanceof UnrecoverableError ||
    (err instanceof Error && err.name === 'UnrecoverableError')
  );
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim().length > 0) {
    return err;
  }
  return fallback;
}

function extractErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return code;
    }
  }

  if (err instanceof TaskTimeoutError) {
    return err.code;
  }

  if (isUnrecoverableError(err)) {
    return 'UNRECOVERABLE';
  }

  if (err instanceof Error && err.name) {
    return 'TASK_FAILED';
  }

  return 'TASK_FAILED';
}

/**
 * Error 4xx non-retryable dari `core/*` (validasi, akses ditolak, file rusak, dsb.)
 * diubah menjadi `UnrecoverableError` agar BullMQ tidak mengulanginya.
 * 408/429 tetap dianggap sementara dan di-retry.
 */
function normalizeTaskError(err: unknown): Error {
  if (err instanceof Error) {
    if (isUnrecoverableError(err)) {
      return err;
    }

    if (
      err instanceof AppError &&
      err.status >= 400 &&
      err.status < 500 &&
      err.status !== 408 &&
      err.status !== 429
    ) {
      const unrecoverable = new UnrecoverableError(err.message) as UnrecoverableError & {
        code?: string;
        cause?: unknown;
      };
      unrecoverable.code = err.code;
      unrecoverable.cause = err;
      return unrecoverable;
    }

    return err;
  }

  return new Error(formatErrorMessage(err, 'Kesalahan tidak dikenal saat menjalankan tugas'));
}

/**
 * Menjalankan fungsi handler dengan batas waktu per percobaan dan AbortSignal
 * yang bisa dipakai handler (mis. untuk membatalkan panggilan HTTP ke backend-ai).
 */
export async function executeWithTimeout<T>(
  taskId: string,
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
  externalSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const onExternalAbort = (): void => controller.abort(externalSignal?.reason);

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        const timeoutError = new TaskTimeoutError(timeoutMs, taskId);
        controller.abort(timeoutError);
        reject(timeoutError);
      }, timeoutMs);

      Promise.resolve()
        .then(() => fn(controller.signal))
        .then(resolve, reject);
    });
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export interface TaskWorkerMetrics {
  completed: number;
  /** Total percobaan yang gagal (termasuk yang akan di-retry). */
  failed: number;
  retried: number;
  deadLettered: number;
}

export interface TaskWorkerOptions extends RedisConnectionConfig {
  handlers: TaskHandlers;
  queueName?: string;
  dlqQueueName?: string;
  concurrency?: number;
  policies?: TaskPolicyOverrides;
  logger?: TaskLogger;
  serviceName?: string;
  /** DLQ yang disuntikkan; bila kosong worker membuat dan memiliki DLQ sendiri. */
  dlq?: DeadLetterQueue;
  /** Hook metrik/alert saat tugas masuk DLQ. */
  onDeadLetter?: (record: DeadLetterData) => void | Promise<void>;
}

export interface TaskWorkerHandle {
  readonly worker: Worker<TaskEnvelope, unknown, JobName>;
  readonly dlq: DeadLetterQueue;
  readonly metrics: TaskWorkerMetrics;
  waitUntilReady(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Worker glue untuk antrean `bridge-tasks`:
 * - memvalidasi envelope dan lookup handler per jenis tugas,
 * - menegakkan timeout per job sesuai policy,
 * - mengubah error permanen/4xx menjadi `UnrecoverableError`,
 * - menyalin job yang gagal permanen / habis retry ke `bridge-tasks-dlq`,
 * - menulis log JSON terstruktur (tanpa payload/PII).
 */
export function createTaskWorker(options: TaskWorkerOptions): TaskWorkerHandle {
  const queueName = options.queueName ?? TASK_QUEUE_NAME;
  const logger = options.logger;
  const serviceName = options.serviceName ?? 'bridge-worker';
  const concurrency = options.concurrency ?? 1;

  const dlq =
    options.dlq ??
    new DeadLetterQueue({
      redisUrl: options.redisUrl,
      connection: options.connection,
      queueName: options.dlqQueueName ?? DEAD_LETTER_QUEUE_NAME,
      logger,
    });
  const ownsDlq = options.dlq === undefined;

  const metrics: TaskWorkerMetrics = {
    completed: 0,
    failed: 0,
    retried: 0,
    deadLettered: 0,
  };

  const pendingDeadLetterWrites = new Set<Promise<void>>();

  const worker = new Worker<TaskEnvelope, unknown, JobName>(
    queueName,
    async (job, _token, signalFromBull) => {
      const envelope = job.data;

      if (!isTaskEnvelope(envelope)) {
        throw new UnrecoverableError('Envelope tugas tidak valid');
      }

      if (job.id !== undefined && envelope.taskId !== job.id) {
        throw new UnrecoverableError('taskId pada envelope tidak sesuai dengan jobId');
      }

      if (job.name !== envelope.name) {
        throw new UnrecoverableError('Nama tugas pada envelope tidak sesuai dengan job.name');
      }

      const name = envelope.name;
      const handler = options.handlers[name] as RuntimeTaskHandler | undefined;

      if (!handler) {
        throw new UnrecoverableError(`Handler untuk jenis tugas "${name}" belum terdaftar`);
      }

      const policy = resolveTaskPolicy(name, options.policies);
      const maxAttempts = job.opts.attempts ?? policy.attempts;

      try {
        return await executeWithTimeout(
          envelope.taskId,
          policy.timeoutMs,
          (signal) => {
            const context: TaskContext = {
              taskId: envelope.taskId,
              name,
              userId: envelope.userId,
              role: envelope.role,
              requestId: envelope.requestId,
              attempt: job.attemptsMade + 1,
              maxAttempts,
              signal,
            };

            return Promise.resolve(handler(envelope.payload, context));
          },
          signalFromBull,
        );
      } catch (err) {
        throw normalizeTaskError(err);
      }
    },
    {
      connection: resolveRedisConnection(options),
      concurrency,
    },
  );

  worker.on('completed', (job) => {
    metrics.completed += 1;
    const envelope = isTaskEnvelope(job.data) ? job.data : undefined;
    const durationMs =
      job.processedOn !== undefined ? (job.finishedOn ?? Date.now()) - job.processedOn : undefined;

    logger?.info(
      {
        timestamp: new Date().toISOString(),
        event: 'task_completed',
        service: serviceName,
        task_id: job.id,
        task_name: job.name,
        request_id: envelope?.requestId,
        user_id: envelope?.userId,
        status: 'success',
        duration_ms: durationMs,
      },
      'task_completed',
    );
  });

  worker.on('failed', (job, err, prev) => {
    metrics.failed += 1;

    if (!job) {
      logger?.error(
        {
          timestamp: new Date().toISOString(),
          event: 'task_failed',
          service: serviceName,
          previous_state: prev,
          error_code: extractErrorCode(err),
          error_name: err.name,
          error_message: formatErrorMessage(err, 'Tugas gagal'),
        },
        'task_failed',
      );
      return;
    }

    const envelope = isTaskEnvelope(job.data) ? job.data : undefined;
    const attemptsMade = job.attemptsMade;
    const maxAttempts = job.opts.attempts ?? 1;
    const unrecoverable = isUnrecoverableError(err);
    const finalFailure =
      unrecoverable || attemptsMade >= maxAttempts || job.finishedOn !== undefined;
    const errorCode = extractErrorCode(err);
    const errorMessage = formatErrorMessage(err, 'Tugas gagal');
    const durationMs =
      job.processedOn !== undefined ? (job.finishedOn ?? Date.now()) - job.processedOn : undefined;

    const logContext = {
      timestamp: new Date().toISOString(),
      service: serviceName,
      task_id: job.id ?? envelope?.taskId,
      task_name: envelope?.name ?? job.name,
      request_id: envelope?.requestId,
      user_id: envelope?.userId,
      attempts_made: attemptsMade,
      max_attempts: maxAttempts,
      duration_ms: durationMs,
      error_code: errorCode,
      error_name: err.name,
    };

    if (!finalFailure) {
      metrics.retried += 1;
      logger?.warn(
        {
          ...logContext,
          event: 'task_retry_scheduled',
          next_delay_ms: job.delay,
          error_message: errorMessage,
        },
        'task_retry_scheduled',
      );
      return;
    }

    const failedAt = new Date().toISOString();
    const dlqData: DeadLetterData = {
      taskId: job.id ?? envelope?.taskId ?? 'unknown',
      name: envelope?.name ?? job.name,
      userId: envelope?.userId ?? 'unknown',
      role: envelope?.role ?? 'unknown',
      requestId: envelope?.requestId ?? 'unknown',
      createdAt: envelope?.createdAt ?? failedAt,
      payload: envelope?.payload,
      failure: {
        failedAt,
        reason: unrecoverable ? 'unrecoverable' : 'max_attempts_exhausted',
        attemptsMade,
        maxAttempts,
        errorName: err.name,
        errorCode,
        errorMessage: errorMessage.slice(0, 1000),
      },
    };

    logger?.error(
      {
        ...logContext,
        event: 'task_failed_permanent',
        reason: dlqData.failure.reason,
        error_message: dlqData.failure.errorMessage,
      },
      'task_failed_permanent',
    );

    const writePromise = (async () => {
      try {
        await dlq.add(dlqData);
        metrics.deadLettered += 1;

        logger?.error(
          {
            ...logContext,
            event: 'task_moved_to_dlq',
            queue: dlq.queueName,
            reason: dlqData.failure.reason,
          },
          'task_moved_to_dlq',
        );

        if (options.onDeadLetter) {
          try {
            await options.onDeadLetter(dlqData);
          } catch (hookErr) {
            logger?.error(
              {
                timestamp: new Date().toISOString(),
                event: 'task_dlq_hook_failed',
                service: serviceName,
                task_id: dlqData.taskId,
                request_id: dlqData.requestId,
                error_name: hookErr instanceof Error ? hookErr.name : 'Error',
                error_message: formatErrorMessage(hookErr, 'Hook DLQ gagal'),
              },
              'task_dlq_hook_failed',
            );
          }
        }
      } catch (dlqErr) {
        logger?.error(
          {
            timestamp: new Date().toISOString(),
            event: 'task_dlq_copy_failed',
            service: serviceName,
            task_id: dlqData.taskId,
            request_id: dlqData.requestId,
            error_name: dlqErr instanceof Error ? dlqErr.name : 'Error',
            error_message: formatErrorMessage(dlqErr, 'Gagal menyalin tugas ke DLQ'),
          },
          'task_dlq_copy_failed',
        );
      }
    })();

    pendingDeadLetterWrites.add(writePromise);
    void writePromise.finally(() => {
      pendingDeadLetterWrites.delete(writePromise);
    });
  });

  worker.on('error', (err) => {
    logger?.error(
      {
        timestamp: new Date().toISOString(),
        event: 'worker_error',
        service: serviceName,
        queue: queueName,
        error_name: err.name,
        error_message: err.message,
      },
      'worker_error',
    );
  });

  let closePromise: Promise<void> | null = null;

  async function close(): Promise<void> {
    if (closePromise) {
      return closePromise;
    }

    closePromise = (async () => {
      try {
        await worker.close();
        await Promise.allSettled([...pendingDeadLetterWrites]);
      } finally {
        if (ownsDlq) {
          await dlq.close();
        }
      }
    })();

    return closePromise;
  }

  return {
    worker,
    dlq,
    metrics,
    waitUntilReady: async () => {
      await worker.waitUntilReady();
    },
    close,
  };
}
