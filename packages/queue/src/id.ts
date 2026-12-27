import { createHash, randomUUID } from 'node:crypto';
import { InvalidTaskIdError, QueueValidationError } from './errors.js';
import type { JobName } from './job-types.js';

/**
 * ID job BullMQ tidak boleh memuat karakter `:` karena dipakai sebagai
 * pemisah key Redis. Pola ini juga menjaga ID tetap pendek dan aman di URL.
 */
export const SAFE_TASK_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function isSafeTaskId(value: string): boolean {
  return SAFE_TASK_ID_PATTERN.test(value);
}

export function assertSafeTaskId(taskId: string): string {
  if (typeof taskId !== 'string' || taskId.length === 0) {
    throw new InvalidTaskIdError('taskId wajib diisi');
  }

  if (taskId.includes(':')) {
    throw new InvalidTaskIdError('taskId tidak boleh mengandung karakter ":"');
  }

  if (!SAFE_TASK_ID_PATTERN.test(taskId)) {
    throw new InvalidTaskIdError(
      'taskId hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung (maksimal 128 karakter)',
    );
  }

  return taskId;
}

/**
 * Menurunkan UUID deterministik dari nama tugas + bagian kunci idempotensi.
 * Hasilnya aman untuk `jobId` BullMQ (tanpa ':') dan valid sebagai UUID.
 */
export function createDeterministicTaskId(name: JobName, ...keyParts: Array<string | number>): string {
  if (keyParts.length === 0) {
    throw new QueueValidationError('Minimal satu bagian kunci idempotensi diperlukan');
  }

  const digest = createHash('sha256')
    .update([name, ...keyParts.map((part) => String(part))].join('\u0000'))
    .digest('hex');

  const version = '5';
  const variant = ((Number.parseInt(digest[16]!, 16) & 0x3) | 0x8).toString(16);

  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    `${version}${digest.slice(13, 16)}`,
    `${variant}${digest.slice(17, 20)}`,
    digest.slice(20, 32),
  ].join('-');
}

export function generateTaskId(): string {
  return randomUUID();
}

export interface ResolveTaskIdInput {
  name: JobName;
  taskId?: string;
  idempotencyKey?: string;
}

/**
 * Menentukan `task_id`/`jobId`:
 * 1. `taskId` eksplisit (harus aman, tanpa ':')
 * 2. deterministik dari `idempotencyKey` (boleh memuat ':' karena di-hash)
 * 3. UUID acak baru
 */
export function resolveTaskId(input: ResolveTaskIdInput): string {
  if (input.taskId !== undefined) {
    return assertSafeTaskId(input.taskId);
  }

  if (input.idempotencyKey !== undefined) {
    if (typeof input.idempotencyKey !== 'string' || input.idempotencyKey.length === 0) {
      throw new QueueValidationError('idempotencyKey tidak boleh kosong');
    }
    return createDeterministicTaskId(input.name, input.idempotencyKey);
  }

  return generateTaskId();
}
