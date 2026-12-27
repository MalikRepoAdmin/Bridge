import { Queue } from 'bullmq';
import { resolveRedisConnection, type RedisConnectionConfig } from './connection.js';
import type { TaskLogger } from './job-types.js';
import { DEAD_LETTER_QUEUE_NAME } from './policies.js';

export type DeadLetterReason = 'max_attempts_exhausted' | 'unrecoverable';

export interface DeadLetterFailure {
  failedAt: string;
  reason: DeadLetterReason;
  attemptsMade: number;
  maxAttempts: number;
  errorName: string;
  errorCode: string;
  errorMessage: string;
}

/**
 * Data yang disalin ke antrean `bridge-tasks-dlq` setelah job gagal permanen
 * atau melewati batas retry. Envelope asli dipertahankan agar bisa ditinjau/diputar ulang.
 */
export interface DeadLetterData {
  taskId: string;
  name: string;
  userId: string;
  role: string;
  requestId: string;
  createdAt: string;
  payload: unknown;
  failure: DeadLetterFailure;
}

export interface DeadLetterQueueOptions extends RedisConnectionConfig {
  queueName?: string;
  logger?: TaskLogger;
}

export class DeadLetterQueue {
  readonly queueName: string;
  readonly queue: Queue<DeadLetterData, unknown, string>;
  private readonly logger?: TaskLogger;
  private closed = false;

  constructor(options: DeadLetterQueueOptions = {}) {
    this.queueName = options.queueName ?? DEAD_LETTER_QUEUE_NAME;
    this.logger = options.logger;
    this.queue = new Queue<DeadLetterData, unknown, string>(this.queueName, {
      connection: resolveRedisConnection(options),
    });

    this.queue.on('error', (err) => {
      this.logger?.error(
        {
          event: 'dlq_error',
          queue: this.queueName,
          error_name: err.name,
          error_message: err.message,
        },
        'dlq_error',
      );
    });
  }

  /**
   * Menyalin job gagal ke DLQ. `jobId` memakai `taskId` asli sehingga
   * penyalinan berulang untuk tugas yang sama bersifat idempoten.
   */
  async add(data: DeadLetterData): Promise<string> {
    const jobId = data.taskId;
    await this.queue.add(data.name || 'unknown', data, {
      jobId,
      attempts: 1,
      removeOnComplete: false,
      removeOnFail: false,
    });
    return jobId;
  }

  async get(taskId: string): Promise<DeadLetterData | null> {
    const job = await this.queue.getJob(taskId);
    return job ? job.data : null;
  }

  async count(): Promise<number> {
    const counts = await this.queue.getJobCounts();
    return Object.values(counts).reduce((total, value) => total + value, 0);
  }

  /** Kedalaman DLQ yang belum diproses (waiting/delayed/prioritized/active). */
  async depth(): Promise<number> {
    const counts = await this.queue.getJobCounts();
    const pendingStates = new Set(['waiting', 'delayed', 'prioritized', 'waiting-children', 'active']);
    return Object.entries(counts).reduce(
      (total, [state, value]) => (pendingStates.has(state) ? total + value : total),
      0,
    );
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.queue.close();
  }
}

export function createDeadLetterQueue(options: DeadLetterQueueOptions = {}): DeadLetterQueue {
  return new DeadLetterQueue(options);
}
