import { randomUUID } from 'node:crypto';
import { Queue, UnrecoverableError, Worker } from 'bullmq';
import {
  isRetryableEmailError,
  type EmailDeliveryJobPayload,
  type EmailDeliveryOutbox,
} from '@bridge/shared';
import { resolveRedisConnection, type RedisConnectionConfig } from './connection.js';
import type { TaskLogger } from './job-types.js';

export const EMAIL_DELIVERY_QUEUE_NAME = 'bridge-email';
export const EMAIL_DELIVERY_JOB_NAME = 'deliver_email';
/** 1 percobaan awal + 3 percobaan ulang singkat (TRD-14 §4). */
export const EMAIL_DELIVERY_DEFAULT_ATTEMPTS = 4;
export const EMAIL_DELIVERY_DEFAULT_BACKOFF_MS = 500;
export const EMAIL_DELIVERY_REMOVE_ON_COMPLETE = { age: 86_400, count: 1_000 } as const;
export const EMAIL_DELIVERY_REMOVE_ON_FAIL = false as const;

export interface EmailDeliveryProducerOptions extends RedisConnectionConfig {
  queueName?: string;
  attempts?: number;
  backoffMs?: number;
  logger?: TaskLogger;
}

/**
 * Producer antrean email asinkron `bridge-email` (TRD-14 §4).
 * Terpisah dari 12 jenis tugas `bridge-tasks` (SRS §2.7.5) agar kebijakan tugas AI
 * dan pengiriman email tidak saling mempengaruhi.
 */
export class EmailDeliveryProducer implements EmailDeliveryOutbox {
  readonly queueName: string;
  readonly queue: Queue<EmailDeliveryJobPayload, unknown, string>;
  private readonly attempts: number;
  private readonly backoffMs: number;
  private readonly logger?: TaskLogger;
  private closed = false;

  constructor(options: EmailDeliveryProducerOptions = {}) {
    this.queueName = options.queueName ?? EMAIL_DELIVERY_QUEUE_NAME;
    this.attempts = options.attempts ?? EMAIL_DELIVERY_DEFAULT_ATTEMPTS;
    this.backoffMs = options.backoffMs ?? EMAIL_DELIVERY_DEFAULT_BACKOFF_MS;
    this.logger = options.logger;

    this.queue = new Queue<EmailDeliveryJobPayload, unknown, string>(this.queueName, {
      connection: resolveRedisConnection(options),
    });

    this.queue.on('error', (err) => {
      this.logger?.error(
        {
          event: 'email_queue_error',
          queue: this.queueName,
          error_name: err.name,
        },
        'email_queue_error',
      );
    });
  }

  async enqueue(payload: EmailDeliveryJobPayload): Promise<{ jobId: string }> {
    if (this.closed) {
      throw new Error('Email outbox sudah ditutup');
    }
    if (!payload || typeof payload !== 'object' || typeof payload.message?.to !== 'string') {
      throw new Error('Payload pengiriman email tidak valid');
    }

    const job = await this.queue.add(EMAIL_DELIVERY_JOB_NAME, payload, {
      jobId: randomUUID(),
      attempts: Math.max(1, this.attempts),
      backoff: { type: 'exponential', delay: Math.max(1, this.backoffMs) },
      removeOnComplete: { ...EMAIL_DELIVERY_REMOVE_ON_COMPLETE },
      removeOnFail: EMAIL_DELIVERY_REMOVE_ON_FAIL,
    });

    this.logger?.info(
      {
        timestamp: new Date().toISOString(),
        event: 'email_job_enqueued',
        job_id: job.id ?? null,
        notification_id: payload.notificationId ?? payload.id,
        request_id: payload.requestId ?? 'unknown',
        user_id: payload.userId,
        type: payload.type,
        channel: 'email',
        status: 'pending',
        queue: this.queueName,
      },
      'email_job_enqueued',
    );

    return { jobId: job.id ?? '' };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.queue.close();
  }
}

export function createEmailDeliveryProducer(
  options: EmailDeliveryProducerOptions = {},
): EmailDeliveryProducer {
  return new EmailDeliveryProducer(options);
}

export interface LazyEmailDeliveryOutboxOptions extends EmailDeliveryProducerOptions {
  /** Faktori kustom untuk pengujian; default membuat `EmailDeliveryProducer`. */
  createProducer?: () => EmailDeliveryProducer;
}

/**
 * Pembungkus `EmailDeliveryOutbox` yang baru membuat koneksi Redis/BullMQ saat
 * pertama kali dipakai, agar bootstrap aplikasi dan test tanpa Redis tidak membuka koneksi.
 */
export class LazyEmailDeliveryOutbox implements EmailDeliveryOutbox {
  private readonly factory: () => EmailDeliveryProducer;
  private instance: EmailDeliveryProducer | null = null;
  private closed = false;

  constructor(options: LazyEmailDeliveryOutboxOptions = {}) {
    const { createProducer, ...producerOptions } = options;
    this.factory = createProducer ?? (() => new EmailDeliveryProducer(producerOptions));
  }

  private getInstance(): EmailDeliveryProducer {
    if (this.closed) {
      throw new Error('Email outbox sudah ditutup');
    }
    if (!this.instance) {
      this.instance = this.factory();
    }
    return this.instance;
  }

  async enqueue(payload: EmailDeliveryJobPayload): Promise<{ jobId: string }> {
    return this.getInstance().enqueue(payload);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.instance) {
      await this.instance.close();
    }
  }
}

export function createLazyEmailDeliveryOutbox(
  options: LazyEmailDeliveryOutboxOptions = {},
): LazyEmailDeliveryOutbox {
  return new LazyEmailDeliveryOutbox(options);
}

export interface EmailDeliveryWorkerContext {
  jobId?: string;
  attempt: number;
  maxAttempts: number;
}

export interface EmailDeliveryWorkerOptions extends RedisConnectionConfig {
  queueName?: string;
  concurrency?: number;
  deliver: (
    payload: EmailDeliveryJobPayload,
    context: EmailDeliveryWorkerContext,
  ) => Promise<unknown>;
  logger?: TaskLogger;
}

export interface EmailDeliveryWorkerHandle {
  worker: Worker<EmailDeliveryJobPayload, unknown, string>;
  waitUntilReady(): Promise<void>;
  close(): Promise<void>;
}

function extractErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) return code;
  }
  if (err instanceof Error && err.name === 'UnrecoverableError') return 'UNRECOVERABLE';
  return 'EMAIL_DELIVERY_FAILED';
}

/**
 * Worker BullMQ untuk antrean `bridge-email` (TRD-14 §4):
 * - retry singkat dengan exponential backoff untuk galat sementara (5xx/429/network/timeout);
 * - galat permanen (4xx validasi/konfigurasi) dibungkus `UnrecoverableError` agar tidak diulang;
 * - log terstruktur tanpa payload email/token/PII (NFR-SEC-11).
 */
export function createEmailDeliveryWorker(
  options: EmailDeliveryWorkerOptions,
): EmailDeliveryWorkerHandle {
  const queueName = options.queueName ?? EMAIL_DELIVERY_QUEUE_NAME;
  const logger = options.logger;

  const worker = new Worker<EmailDeliveryJobPayload, unknown, string>(
    queueName,
    async (job) => {
      const maxAttempts = job.opts.attempts ?? 1;
      const context: EmailDeliveryWorkerContext = {
        jobId: job.id,
        attempt: job.attemptsMade + 1,
        maxAttempts,
      };

      try {
        return await options.deliver(job.data, context);
      } catch (err) {
        if (!isRetryableEmailError(err)) {
          if (err instanceof UnrecoverableError) {
            throw err;
          }
          const message =
            err instanceof Error && err.message.trim().length > 0
              ? err.message
              : 'Pengiriman email gagal permanen';
          const unrecoverable = new UnrecoverableError(message) as UnrecoverableError & {
            code?: string;
            cause?: unknown;
          };
          if (err && typeof err === 'object' && 'code' in err) {
            const code = (err as { code?: unknown }).code;
            if (typeof code === 'string') {
              unrecoverable.code = code;
            }
          }
          unrecoverable.cause = err;
          throw unrecoverable;
        }
        throw err instanceof Error ? err : new Error('Pengiriman email gagal');
      }
    },
    {
      connection: resolveRedisConnection(options),
      concurrency: options.concurrency ?? 1,
    },
  );

  worker.on('completed', (job) => {
    const durationMs =
      job.processedOn !== undefined ? (job.finishedOn ?? Date.now()) - job.processedOn : undefined;
    logger?.info(
      {
        timestamp: new Date().toISOString(),
        event: 'email_job_completed',
        job_id: job.id,
        notification_id: job.data.notificationId ?? job.data.id,
        request_id: job.data.requestId ?? 'unknown',
        user_id: job.data.userId,
        type: job.data.type,
        channel: 'email',
        status: 'sent',
        duration_ms: durationMs,
      },
      'email_job_completed',
    );
  });

  worker.on('failed', (job, err) => {
    const attemptsMade = job?.attemptsMade ?? 0;
    const maxAttempts = job?.opts.attempts ?? 1;
    const finalFailure =
      err instanceof UnrecoverableError || err.name === 'UnrecoverableError' || attemptsMade >= maxAttempts;
    const durationMs =
      job?.processedOn !== undefined ? (job.finishedOn ?? Date.now()) - job.processedOn : undefined;

    logger?.[finalFailure ? 'error' : 'warn'](
      {
        timestamp: new Date().toISOString(),
        event: 'email_job_failed',
        job_id: job?.id,
        notification_id: job ? (job.data.notificationId ?? job.data.id) : undefined,
        request_id: job?.data.requestId ?? 'unknown',
        user_id: job?.data.userId,
        type: job?.data.type,
        channel: 'email',
        status: finalFailure ? 'failed' : 'retrying',
        attempts_made: attemptsMade,
        max_attempts: maxAttempts,
        error_code: extractErrorCode(err),
        error_name: err.name,
        duration_ms: durationMs,
      },
      'email_job_failed',
    );
  });

  worker.on('error', (err) => {
    logger?.error(
      {
        timestamp: new Date().toISOString(),
        event: 'email_job_error',
        queue: queueName,
        error_name: err.name,
      },
      'email_job_error',
    );
  });

  return {
    worker,
    waitUntilReady: () => worker.waitUntilReady(),
    close: async () => {
      await worker.close();
    },
  };
}
