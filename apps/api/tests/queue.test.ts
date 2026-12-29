import { describe, expect, it, vi } from 'vitest';
import {
  AiClientConfigError,
  AiOutputInvalidError,
  AiUnavailableError,
  type TaskQueuePort,
} from '@bridge/shared';
import {
  DEAD_LETTER_QUEUE_NAME,
  InvalidTaskIdError,
  JOB_DEFINITIONS,
  JOB_NAMES,
  QueueValidationError,
  TASK_BACKOFF_INITIAL_MS,
  TASK_MAX_ATTEMPTS,
  TASK_POLICIES,
  TASK_QUEUE_NAME,
  TASK_REMOVE_ON_COMPLETE,
  TASK_REMOVE_ON_FAIL,
  TASK_RETRY_COUNT,
  TaskTimeoutError,
  UnrecoverableError,
  assertSafeTaskId,
  createDeterministicTaskId,
  createLazyTaskQueue,
  executeWithTimeout,
  isJobName,
  isUnrecoverableError,
  mapJobStateToTaskStatus,
  normalizeTaskError,
  resolveTaskId,
  resolveTaskPolicy,
  toBullJobOptions,
} from '@bridge/queue';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('T-ARC-06 packages/queue: tipe 12 job & policy retry/backoff/DLQ', () => {
  it('mendefinisikan tepat 12 jenis tugas sesuai SRS §2.7.5 / TRD-00 §5.1', () => {
    expect(JOB_NAMES).toEqual([
      'parse_cv',
      'build_cv',
      'embed_cv',
      'analyze_job',
      'embed_job',
      'match',
      'draft_cover_letter',
      'analyze_cv',
      'assess_job_risk',
      'classify_claims',
      'send_evidence_request',
      'agent_action',
    ]);
    expect(JOB_NAMES).toHaveLength(12);
    expect(isJobName('parse_cv')).toBe(true);
    expect(isJobName('match')).toBe(true);
    expect(isJobName('tidak_ada')).toBe(false);

    for (const name of JOB_NAMES) {
      expect(JOB_DEFINITIONS[name].name).toBe(name);
      expect(typeof JOB_DEFINITIONS[name].module).toBe('string');
      expect(JOB_DEFINITIONS[name].timeoutMs).toBeGreaterThan(0);
    }
  });

  it('timeout usulan tiap job sesuai TRD-00 §5.1', () => {
    expect(JOB_DEFINITIONS.parse_cv.timeoutMs).toBe(60_000);
    expect(JOB_DEFINITIONS.build_cv.timeoutMs).toBe(120_000);
    expect(JOB_DEFINITIONS.embed_cv.timeoutMs).toBe(30_000);
    expect(JOB_DEFINITIONS.analyze_job.timeoutMs).toBe(60_000);
    expect(JOB_DEFINITIONS.embed_job.timeoutMs).toBe(30_000);
    expect(JOB_DEFINITIONS.match.timeoutMs).toBe(300_000);
    expect(JOB_DEFINITIONS.draft_cover_letter.timeoutMs).toBe(60_000);
    expect(JOB_DEFINITIONS.analyze_cv.timeoutMs).toBe(60_000);
    expect(JOB_DEFINITIONS.assess_job_risk.timeoutMs).toBe(30_000);
    expect(JOB_DEFINITIONS.classify_claims.timeoutMs).toBe(60_000);
    expect(JOB_DEFINITIONS.send_evidence_request.timeoutMs).toBe(30_000);
    expect(JOB_DEFINITIONS.agent_action.timeoutMs).toBe(60_000);
    expect(JOB_DEFINITIONS.assess_job_risk.aiEndpoint).toBeNull();
    expect(JOB_DEFINITIONS.send_evidence_request.aiEndpoint).toBeNull();
  });

  it('nama antrean utama dan DLQ sesuai TRD', () => {
    expect(TASK_QUEUE_NAME).toBe('bridge-tasks');
    expect(DEAD_LETTER_QUEUE_NAME).toBe('bridge-tasks-dlq');
  });

  it('policy default: attempts=4 (1 awal + 3 ulang), backoff 5000ms, removeOnFail=false', () => {
    expect(TASK_MAX_ATTEMPTS).toBe(4);
    expect(TASK_RETRY_COUNT).toBe(3);
    expect(TASK_BACKOFF_INITIAL_MS).toBe(5_000);
    expect(TASK_REMOVE_ON_COMPLETE).toEqual({ age: 86_400, count: 1_000 });
    expect(TASK_REMOVE_ON_FAIL).toBe(false);

    for (const name of JOB_NAMES) {
      expect(TASK_POLICIES[name]).toEqual({
        attempts: 4,
        backoffMs: 5_000,
        timeoutMs: JOB_DEFINITIONS[name].timeoutMs,
      });
    }
  });

  it('toBullJobOptions menghasilkan opsi exponential backoff & retensi yang benar', () => {
    const options = toBullJobOptions('parse_cv');

    expect(options).toEqual({
      attempts: 4,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { age: 86_400, count: 1_000 },
      removeOnFail: false,
    });
    expect('timeoutMs' in options).toBe(false);

    const custom = toBullJobOptions('match', {
      jobId: 'match-abc-123',
      delayMs: 1_500,
      overrides: { match: { attempts: 2, backoffMs: 15 } },
    });

    expect(custom).toEqual({
      attempts: 2,
      backoff: { type: 'exponential', delay: 15 },
      removeOnComplete: { age: 86_400, count: 1_000 },
      removeOnFail: false,
      jobId: 'match-abc-123',
      delay: 1_500,
    });
  });

  it('resolveTaskPolicy menggabungkan override tanpa mengubah policy default', () => {
    expect(resolveTaskPolicy('match', { match: { attempts: 2 } })).toEqual({
      attempts: 2,
      backoffMs: 5_000,
      timeoutMs: 300_000,
    });
    expect(resolveTaskPolicy('match')).toEqual(TASK_POLICIES.match);
  });
});

describe('T-ARC-06 idempotensi jobId deterministik (tanpa ":")', () => {
  it('createDeterministicTaskId stabil, UUID valid, dan bebas karakter ":"', () => {
    const first = createDeterministicTaskId('classify_claims', 'cv-1', 'v2');
    const second = createDeterministicTaskId('classify_claims', 'cv-1', 'v2');

    expect(first).toBe(second);
    expect(first).toMatch(UUID_PATTERN);
    expect(first).not.toContain(':');
    expect(createDeterministicTaskId('classify_claims', 'cv-1', 'v3')).not.toBe(first);
    expect(createDeterministicTaskId('embed_cv', 'cv-1', 'v2')).not.toBe(first);
    expect(() => createDeterministicTaskId('parse_cv')).toThrow(QueueValidationError);
  });

  it('assertSafeTaskId menolak ":" dan karakter tidak aman', () => {
    expect(assertSafeTaskId('parse_cv_123-abc')).toBe('parse_cv_123-abc');
    expect(assertSafeTaskId('11111111-1111-4111-8111-111111111111')).toBe(
      '11111111-1111-4111-8111-111111111111',
    );

    expect(() => assertSafeTaskId('')).toThrow(InvalidTaskIdError);
    expect(() => assertSafeTaskId('a:b')).toThrow(InvalidTaskIdError);
    expect(() => assertSafeTaskId('ada spasi')).toThrow(InvalidTaskIdError);
    expect(() => assertSafeTaskId('a'.repeat(129))).toThrow(InvalidTaskIdError);
  });

  it('resolveTaskId: eksplisit > idempotencyKey deterministik > UUID acak', () => {
    const explicit = resolveTaskId({ name: 'parse_cv', taskId: 'parse_cv_cv1_hash1' });
    expect(explicit).toBe('parse_cv_cv1_hash1');

    expect(() => resolveTaskId({ name: 'parse_cv', taskId: 'bad:id' })).toThrow(InvalidTaskIdError);

    const keyA = resolveTaskId({ name: 'parse_cv', idempotencyKey: 'cv:123:hash' });
    const keyB = resolveTaskId({ name: 'parse_cv', idempotencyKey: 'cv:123:hash' });
    expect(keyA).toBe(keyB);
    expect(keyA).toMatch(UUID_PATTERN);
    expect(keyA).not.toContain(':');

    expect(() => resolveTaskId({ name: 'parse_cv', idempotencyKey: '' })).toThrow(
      QueueValidationError,
    );

    const randomA = resolveTaskId({ name: 'parse_cv' });
    const randomB = resolveTaskId({ name: 'parse_cv' });
    expect(randomA).not.toBe(randomB);
    expect(randomA).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });
});

describe('T-ARC-06 pemetaan state BullMQ, error permanen, timeout, lazy queue', () => {
  it('mapJobStateToTaskStatus memetakan state sesuai TRD-00 §5.3', () => {
    expect(mapJobStateToTaskStatus('waiting')).toBe('pending');
    expect(mapJobStateToTaskStatus('delayed')).toBe('pending');
    expect(mapJobStateToTaskStatus('prioritized')).toBe('pending');
    expect(mapJobStateToTaskStatus('waiting-children')).toBe('pending');
    expect(mapJobStateToTaskStatus('active')).toBe('processing');
    expect(mapJobStateToTaskStatus('completed')).toBe('success');
    expect(mapJobStateToTaskStatus('failed')).toBe('failed');
    expect(mapJobStateToTaskStatus('unknown')).toBeNull();
  });

  it('isUnrecoverableError mengenali UnrecoverableError asli maupun berdasarkan nama', () => {
    expect(isUnrecoverableError(new UnrecoverableError('rusak'))).toBe(true);
    expect(isUnrecoverableError(new Error('biasa'))).toBe(false);

    const byName = new Error('permanen');
    byName.name = 'UnrecoverableError';
    expect(isUnrecoverableError(byName)).toBe(true);
  });

  it('normalizeTaskError memetakan AiClientError permanen ke UnrecoverableError, transient tetap layak retry', () => {
    const outputInvalid = new AiOutputInvalidError('Keluaran tidak sesuai skema', {
      requestId: 'req-ai-invalid',
    });
    const normalizedInvalid = normalizeTaskError(outputInvalid);
    expect(normalizedInvalid).toBeInstanceOf(UnrecoverableError);
    expect(normalizedInvalid).not.toBe(outputInvalid);
    expect(normalizedInvalid).toMatchObject({
      code: 'AI_OUTPUT_INVALID',
      cause: outputInvalid,
    });

    const configError = new AiClientConfigError('SERVICE_TOKEN belum diisi');
    const normalizedConfig = normalizeTaskError(configError);
    expect(normalizedConfig).toBeInstanceOf(UnrecoverableError);
    expect(normalizedConfig).toMatchObject({ code: 'INTERNAL_ERROR', cause: configError });

    const unavailable = new AiUnavailableError('Layanan AI sedang tidak tersedia.', {
      requestId: 'req-ai-down',
    });
    expect(normalizeTaskError(unavailable)).toBe(unavailable);
  });

  it('executeWithTimeout mengembalikan hasil atau melempar TaskTimeoutError + abort sinyal', async () => {
    await expect(executeWithTimeout('t-ok', 100, async () => 'selesai')).resolves.toBe('selesai');

    let observedSignal: AbortSignal | undefined;
    const startedAt = Date.now();
    const failure = executeWithTimeout<string>(
      't-timeout',
      25,
      (signal) => {
        observedSignal = signal;
        return new Promise<string>(() => {
          // sengaja tidak pernah selesai
        });
      },
    );

    await expect(failure).rejects.toBeInstanceOf(TaskTimeoutError);
    await expect(failure).rejects.toMatchObject({
      name: 'TaskTimeoutError',
      code: 'TASK_TIMEOUT',
      timeoutMs: 25,
      taskId: 't-timeout',
    });
    expect(observedSignal?.aborted).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it('createLazyTaskQueue menunda pembuatan adapter sampai pemakaian pertama', async () => {
    let created = 0;
    let closed = 0;
    const fakeQueue: TaskQueuePort = {
      enqueue: vi.fn(async () => ({ taskId: 't-1' })),
      getTask: vi.fn(async () => null),
      close: vi.fn(async () => {
        closed += 1;
      }),
    };

    const lazy = createLazyTaskQueue({
      createProducer: () => {
        created += 1;
        return fakeQueue;
      },
    });

    expect(created).toBe(0);
    await expect(lazy.getTask('t-1')).resolves.toBeNull();
    expect(created).toBe(1);
    await lazy.getTask('t-2');
    expect(created).toBe(1);

    await lazy.close();
    await lazy.close();
    expect(closed).toBe(1);
    await expect(lazy.getTask('t-3')).rejects.toThrow('TaskQueue sudah ditutup');
  });
});
