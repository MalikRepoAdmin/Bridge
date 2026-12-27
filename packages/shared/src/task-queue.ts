/**
 * Port antrean tugas yang netral terhadap implementasi (SRS §2.7.4 #3).
 *
 * Modul di `packages/core/*` hanya boleh bergantung pada antarmuka ini,
 * bukan pada BullMQ/ioredis. Adapter konkretnya ada di `packages/queue`
 * dan disambungkan oleh `apps/*`.
 */

export type TaskStatus = 'pending' | 'processing' | 'success' | 'failed';

export interface TaskOwner {
  userId: string;
  role: string;
}

export interface TaskRecord {
  taskId: string;
  status: TaskStatus;
  owner: TaskOwner;
  result?: unknown;
  error?: string | null;
}

export interface EnqueueTaskInput {
  /** Nama jenis tugas (lihat 12 jenis tugas di packages/queue). */
  name: string;
  payload: unknown;
  userId: string;
  role: string;
  requestId: string;
  /**
   * ID tugas eksplisit (deterministik, tanpa karakter ':'). Bila diisi,
   * nilai ini dipakai sebagai `task_id` sekaligus `jobId` BullMQ.
   */
  taskId?: string;
  /**
   * Kunci idempotensi. Bila `taskId` tidak diisi, `taskId`/`jobId` diturunkan
   * secara deterministik dari nama tugas + kunci ini (aman meski kunci memuat ':').
   */
  idempotencyKey?: string;
  /** Opsi penundaan eksekusi (ms). */
  delayMs?: number;
}

export interface EnqueueTaskResult {
  taskId: string;
}

export interface TaskQueuePort {
  enqueue(input: EnqueueTaskInput): Promise<EnqueueTaskResult>;
  getTask(taskId: string): Promise<TaskRecord | null>;
  /** Menutup koneksi adapter bila dimiliki (opsional untuk implementasi uji). */
  close?(): Promise<void>;
}
