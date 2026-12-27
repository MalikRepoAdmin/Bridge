export type StorageOperation =
  | 'config'
  | 'key'
  | 'upload'
  | 'sign'
  | 'delete'
  | 'download'
  | 'scan';

export interface StorageErrorOptions {
  code?: string;
  cause?: unknown;
}

export class StorageError extends Error {
  readonly code: string;
  readonly operation: StorageOperation;

  constructor(operation: StorageOperation, message: string, options: StorageErrorOptions = {}) {
    super(message);
    this.name = 'StorageError';
    this.operation = operation;
    this.code = options.code ?? 'STORAGE_ERROR';
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export class InvalidStorageKeyError extends StorageError {
  constructor(message = 'Storage key tidak valid') {
    super('key', message, { code: 'INVALID_STORAGE_KEY' });
    this.name = 'InvalidStorageKeyError';
  }
}
