import type { JobsOptions } from 'bullmq';
import { JOB_DEFINITIONS, JOB_NAMES, type JobName } from './job-types.js';

export const TASK_QUEUE_NAME = 'bridge-tasks';
export const DEAD_LETTER_QUEUE_NAME = 'bridge-tasks-dlq';

/** 1 percobaan awal + 3 percobaan ulang (NFR-AND-02). */
export const TASK_MAX_ATTEMPTS = 4;
export const TASK_RETRY_COUNT = TASK_MAX_ATTEMPTS - 1;

/** Backoff eksponensial mulai 5 dtk → 5/10/20 dtk (TRD-00 §5.2). */
export const TASK_BACKOFF_INITIAL_MS = 5_000;

/** Simpan job selesai 24 jam dan maksimum 1000 job (TRD-00 §5.3). */
export const TASK_REMOVE_ON_COMPLETE = { age: 86_400, count: 1_000 } as const;

/** Job gagal tidak boleh dihapus otomatis agar status & DLQ bisa diaudit. */
export const TASK_REMOVE_ON_FAIL = false as const;

export interface TaskPolicy {
  /** Total percobaan termasuk percobaan pertama. */
  attempts: number;
  /** Jeda awal backoff eksponensial (ms). */
  backoffMs: number;
  /** Batas waktu eksekusi handler per percobaan (ms). */
  timeoutMs: number;
}

export type TaskPolicyOverrides = Partial<Record<JobName, Partial<TaskPolicy>>>;

function buildDefaultPolicies(): Record<JobName, TaskPolicy> {
  const policies = {} as Record<JobName, TaskPolicy>;

  for (const name of JOB_NAMES) {
    policies[name] = Object.freeze({
      attempts: TASK_MAX_ATTEMPTS,
      backoffMs: TASK_BACKOFF_INITIAL_MS,
      timeoutMs: JOB_DEFINITIONS[name].timeoutMs,
    });
  }

  return policies;
}

export const TASK_POLICIES: Readonly<Record<JobName, TaskPolicy>> = Object.freeze(buildDefaultPolicies());

export function resolveTaskPolicy(name: JobName, overrides?: TaskPolicyOverrides): TaskPolicy {
  return {
    ...TASK_POLICIES[name],
    ...overrides?.[name],
  };
}

export interface ToBullJobOptions {
  jobId?: string;
  delayMs?: number;
  overrides?: TaskPolicyOverrides;
}

/**
 * Mengubah kebijakan `packages/queue` menjadi opsi job BullMQ.
 * `timeoutMs` tidak diteruskan ke BullMQ; ditegakkan oleh worker glue.
 */
export function toBullJobOptions(name: JobName, options: ToBullJobOptions = {}): JobsOptions {
  const policy = resolveTaskPolicy(name, options.overrides);

  const result: JobsOptions = {
    attempts: policy.attempts,
    backoff: { type: 'exponential', delay: policy.backoffMs },
    removeOnComplete: { ...TASK_REMOVE_ON_COMPLETE },
    removeOnFail: TASK_REMOVE_ON_FAIL,
  };

  if (options.jobId !== undefined) {
    result.jobId = options.jobId;
  }

  if (options.delayMs !== undefined) {
    result.delay = options.delayMs;
  }

  return result;
}
