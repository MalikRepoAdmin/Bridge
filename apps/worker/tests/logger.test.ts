import { describe, expect, it } from 'vitest';
import { AppError } from '@bridge/shared';
import {
  createTaskLoggerAdapter,
  createWorkerLogger,
  errorLogFields,
} from '../src/logger.js';
import { createLogCapture } from './helpers/log-capture.js';
import { makeWorkerEnv } from './helpers/worker-env.js';

describe('T-ARC-07 log JSON terstruktur', () => {
  it('menulis JSON dengan timestamp ISO, level label, service, field tugas, dan redaksi', () => {
    const env = makeWorkerEnv({ APP_NAME: 'bridge-worker-test', LOG_LEVEL: 'debug' });
    const capture = createLogCapture();
    const logger = createWorkerLogger(env, capture.destination);
    const taskLogger = createTaskLoggerAdapter(logger);

    taskLogger.info(
      {
        event: 'task_completed',
        service: 'service-duplikat-dari-queue',
        timestamp: 'timestamp-duplikat-dari-queue',
        task_id: 'task-1',
        task_name: 'parse_cv',
        request_id: 'req-1',
        user_id: 'user-1',
        duration_ms: 123,
        status: 'success',
        token: 'rahasia-token',
        nested: { password: 'rahasia-password' },
      },
      'task_completed',
    );

    const lines = capture.lines();
    expect(lines).toHaveLength(1);

    const entry = lines[0]!;
    expect(entry.level).toBe('info');
    expect(entry.service).toBe('bridge-worker-test');
    expect(typeof entry.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(String(entry.timestamp)))).toBe(false);
    expect(entry).toMatchObject({
      event: 'task_completed',
      task_id: 'task-1',
      task_name: 'parse_cv',
      request_id: 'req-1',
      user_id: 'user-1',
      duration_ms: 123,
      status: 'success',
      token: '[REDACTED]',
      nested: { password: '[REDACTED]' },
    });

    const raw = capture.raw();
    expect(raw.match(/"timestamp":/g)).toHaveLength(1);
    expect(raw.match(/"service":/g)).toHaveLength(1);
    expect(raw).not.toContain('duplikat');
    expect(raw).not.toContain('rahasia-token');
    expect(raw).not.toContain('rahasia-password');
  });

  it('mendukung level debug/warn/error dengan field kanonik konsisten', () => {
    const env = makeWorkerEnv({ LOG_LEVEL: 'debug' });
    const capture = createLogCapture();
    const taskLogger = createTaskLoggerAdapter(createWorkerLogger(env, capture.destination));

    taskLogger.debug?.({ event: 'debug_event', request_id: 'req-d' }, 'debug_event');
    taskLogger.warn({ event: 'warn_event', task_id: 'task-w', request_id: 'req-w' }, 'warn_event');
    taskLogger.error({ event: 'error_event', task_id: 'task-e', request_id: 'req-e', error_code: 'TASK_FAILED' }, 'error_event');

    const lines = capture.lines();
    expect(lines.map((line) => line.level)).toEqual(['debug', 'warn', 'error']);
    expect(lines.map((line) => line.event)).toEqual(['debug_event', 'warn_event', 'error_event']);
    for (const line of lines) {
      expect(line.service).toBe('bridge-worker-test');
      expect(typeof line.timestamp).toBe('string');
    }
  });

  it('errorLogFields memetakan AppError, Error berkode, dan nilai non-Error', () => {
    expect(errorLogFields(AppError.validation('Input salah'))).toEqual({
      error_name: 'AppError',
      error_message: 'Input salah',
      error_code: 'VALIDATION_ERROR',
    });

    const coded = Object.assign(new Error('Timeout'), { code: 'TASK_TIMEOUT' });
    expect(errorLogFields(coded)).toEqual({
      error_name: 'Error',
      error_message: 'Timeout',
      error_code: 'TASK_TIMEOUT',
    });

    expect(errorLogFields(new Error('Boom'))).toEqual({
      error_name: 'Error',
      error_message: 'Boom',
      error_code: 'INTERNAL_ERROR',
    });

    expect(errorLogFields('string error')).toEqual({
      error_name: 'UnknownError',
      error_message: 'string error',
      error_code: 'INTERNAL_ERROR',
    });
  });
});
