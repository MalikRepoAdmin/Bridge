export class QueueValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueueValidationError';
  }
}

export class InvalidTaskIdError extends QueueValidationError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTaskIdError';
  }
}

export class UnknownJobError extends QueueValidationError {
  constructor(message: string) {
    super(message);
    this.name = 'UnknownJobError';
  }
}

export class TaskTimeoutError extends Error {
  readonly code = 'TASK_TIMEOUT';
  readonly timeoutMs: number;
  readonly taskId?: string;

  constructor(timeoutMs: number, taskId?: string) {
    super(
      taskId
        ? `Tugas ${taskId} melebihi batas waktu ${timeoutMs} ms`
        : `Tugas melebihi batas waktu ${timeoutMs} ms`,
    );
    this.name = 'TaskTimeoutError';
    this.timeoutMs = timeoutMs;
    this.taskId = taskId;
  }
}
