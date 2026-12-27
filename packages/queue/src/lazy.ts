import type {
  EnqueueTaskInput,
  EnqueueTaskResult,
  TaskQueuePort,
  TaskRecord,
} from '@bridge/shared';
import { TaskProducer, type TaskProducerOptions } from './producer.js';

export interface LazyTaskQueueOptions extends TaskProducerOptions {
  /** Faktori kustom untuk pengujian; default membuat `TaskProducer`. */
  createProducer?: () => TaskQueuePort;
}

/**
 * Pembungkus `TaskQueuePort` yang baru membuat koneksi Redis/BullMQ saat
 * pertama kali dipakai. Dipakai `apps/api` agar bootstrap/health/test tidak
 * membuka koneksi Redis bila endpoint tugas belum dipanggil.
 */
export class LazyTaskQueue implements TaskQueuePort {
  private readonly factory: () => TaskQueuePort;
  private instance: TaskQueuePort | null = null;
  private closed = false;

  constructor(options: LazyTaskQueueOptions = {}) {
    const { createProducer, ...producerOptions } = options;
    this.factory = createProducer ?? (() => new TaskProducer(producerOptions));
  }

  private getInstance(): TaskQueuePort {
    if (this.closed) {
      throw new Error('TaskQueue sudah ditutup');
    }

    if (!this.instance) {
      this.instance = this.factory();
    }

    return this.instance;
  }

  async enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult> {
    return this.getInstance().enqueue(input);
  }

  async getTask(taskId: string): Promise<TaskRecord | null> {
    return this.getInstance().getTask(taskId);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    if (this.instance?.close) {
      await this.instance.close();
    }
  }
}

export function createLazyTaskQueue(options: LazyTaskQueueOptions = {}): LazyTaskQueue {
  return new LazyTaskQueue(options);
}
