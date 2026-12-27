import { Queue } from 'bullmq';
import type {
  EnqueueTaskInput,
  EnqueueTaskResult,
  TaskQueuePort,
  TaskRecord,
} from '@bridge/shared';
import { resolveRedisConnection, type RedisConnectionConfig } from './connection.js';
import { QueueValidationError, UnknownJobError } from './errors.js';
import { isSafeTaskId, resolveTaskId } from './id.js';
import {
  isJobName,
  isTaskEnvelope,
  type JobName,
  type JobPayloads,
  type TaskEnvelope,
  type TaskLogger,
} from './job-types.js';
import {
  TASK_QUEUE_NAME,
  toBullJobOptions,
  type TaskPolicyOverrides,
} from './policies.js';
import { mapJobStateToTaskStatus } from './status.js';

export interface TypedEnqueueInput<N extends JobName> {
  name: N;
  payload: JobPayloads[N];
  userId: string;
  role: string;
  requestId: string;
  taskId?: string;
  idempotencyKey?: string;
  delayMs?: number;
}

export interface TaskProducerOptions extends RedisConnectionConfig {
  queueName?: string;
  policies?: TaskPolicyOverrides;
  logger?: TaskLogger;
}

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new QueueValidationError(`${field} wajib diisi`);
  }
}

/**
 * Producer/observer antrean `bridge-tasks` (implementasi port `TaskQueuePort`).
 *
 * - Menulis job dengan `jobId` deterministik (idempoten, tanpa ':').
 * - Membaca status job BullMQ dan memetakannya ke kontrak `TaskStatus`.
 * - Menyimpan `userId`/`role` di envelope untuk verifikasi kepemilikan.
 */
export class TaskProducer implements TaskQueuePort {
  readonly queueName: string;
  readonly queue: Queue<TaskEnvelope, unknown, JobName>;
  private readonly policies?: TaskPolicyOverrides;
  private readonly logger?: TaskLogger;
  private closed = false;

  constructor(options: TaskProducerOptions = {}) {
    this.queueName = options.queueName ?? TASK_QUEUE_NAME;
    this.policies = options.policies;
    this.logger = options.logger;

    this.queue = new Queue<TaskEnvelope, unknown, JobName>(this.queueName, {
      connection: resolveRedisConnection(options),
    });

    this.queue.on('error', (err) => {
      this.logger?.error(
        {
          event: 'queue_error',
          queue: this.queueName,
          error_name: err.name,
          error_message: err.message,
        },
        'queue_error',
      );
    });
  }

  enqueue<N extends JobName>(input: TypedEnqueueInput<N>): Promise<EnqueueTaskResult>;
  enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult>;
  async enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult> {
    if (typeof input.name !== 'string' || !isJobName(input.name)) {
      throw new UnknownJobError(`Jenis tugas tidak dikenal: ${String(input.name)}`);
    }

    const name = input.name;
    assertNonEmptyString(input.userId, 'userId');
    assertNonEmptyString(input.role, 'role');
    assertNonEmptyString(input.requestId, 'requestId');

    if (input.payload === undefined || input.payload === null) {
      throw new QueueValidationError('payload wajib diisi');
    }

    if (
      input.delayMs !== undefined &&
      (!Number.isInteger(input.delayMs) || input.delayMs < 0)
    ) {
      throw new QueueValidationError('delayMs harus berupa bilangan bulat >= 0');
    }

    const taskId = resolveTaskId({
      name,
      taskId: input.taskId,
      idempotencyKey: input.idempotencyKey,
    });

    const envelope: TaskEnvelope = {
      taskId,
      name,
      payload: input.payload,
      userId: input.userId,
      role: input.role,
      requestId: input.requestId,
      createdAt: new Date().toISOString(),
    };

    // Bila jobId sudah ada, BullMQ tidak menambah job baru dan mengembalikan job lama.
    const job = await this.queue.add(
      name,
      envelope,
      toBullJobOptions(name, {
        jobId: taskId,
        delayMs: input.delayMs,
        overrides: this.policies,
      }),
    );

    this.logger?.info(
      {
        timestamp: new Date().toISOString(),
        event: 'task_enqueued',
        task_id: envelope.taskId,
        task_name: name,
        request_id: envelope.requestId,
        user_id: envelope.userId,
        queue: this.queueName,
        job_id: job.id ?? taskId,
      },
      'task_enqueued',
    );

    return { taskId: job.id ?? taskId };
  }

  async getTask(taskId: string): Promise<TaskRecord | null> {
    if (!isSafeTaskId(taskId)) {
      return null;
    }

    // Baca state lebih dulu, lalu ambil job. Dengan urutan ini, saat state sudah
    // `completed`/`failed`, `getJob` pasti membaca `returnvalue`/`failedReason`
    // yang sudah final (menghindari race job aktif → selesai di antara dua call).
    const status = mapJobStateToTaskStatus(await this.queue.getJobState(taskId));
    if (!status) {
      return null;
    }

    const job = await this.queue.getJob(taskId);
    if (!job) {
      return null;
    }

    if (!isTaskEnvelope(job.data)) {
      this.logger?.warn(
        {
          event: 'task_envelope_invalid',
          task_id: job.id ?? taskId,
          queue: this.queueName,
        },
        'task_envelope_invalid',
      );
      return null;
    }

    const record: TaskRecord = {
      taskId: job.id ?? taskId,
      status,
      owner: {
        userId: job.data.userId,
        role: job.data.role,
      },
    };

    if (status === 'success' && job.returnvalue !== undefined) {
      record.result = job.returnvalue;
    }

    record.error = status === 'failed' ? (job.failedReason ?? null) : null;

    return record;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.queue.close();
  }
}

export function createTaskProducer(options: TaskProducerOptions = {}): TaskProducer {
  return new TaskProducer(options);
}
