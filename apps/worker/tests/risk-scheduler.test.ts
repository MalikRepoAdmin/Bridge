import { describe, expect, it } from 'vitest';
import {
  computeNextDailyRun,
  createDailyRiskScheduler,
} from '../src/risk-scheduler.js';
import type { TaskQueuePort } from '@bridge/shared';
import { FakeTaskQueue, silentLogger } from './helpers/worker-handler-fixtures.js';

describe('scheduler harian assess_job_risk (T-GJR-03)', () => {
  it('menghitung jadwal 02:00 waktu lokal berikutnya', () => {
    const before = new Date(2026, 11, 30, 1, 30, 0, 0);
    expect(computeNextDailyRun(before, 2)).toEqual(new Date(2026, 11, 30, 2, 0, 0, 0));
    const at = new Date(2026, 11, 30, 2, 0, 0, 0);
    expect(computeNextDailyRun(at, 2)).toEqual(new Date(2026, 11, 31, 2, 0, 0, 0));
  });

  it('meng-enqueue assess_job_risk trigger scheduled untuk semua lowongan open dengan idempotency key per tanggal', async () => {
    const queue = new FakeTaskQueue();
    const scheduler = createDailyRiskScheduler({
      listOpenJobs: async () => [
        { id: 'job-1', status: 'open' },
        { id: 'job-2', status: 'open' },
        { id: 'job-3', status: 'closed' },
      ],
      taskQueue: queue,
      now: () => new Date('2026-12-30T02:00:00.000Z'),
      logger: silentLogger,
      requestIdPrefix: 'risk-schedule',
    });

    const result = await scheduler.runOnce();

    expect(result).toMatchObject({
      date: '2026-12-30',
      open_jobs: 2,
      enqueued: 2,
      failed: 0,
    });
    expect(result.task_ids).toEqual(['fake-task-1', 'fake-task-2']);
    expect(queue.enqueued).toHaveLength(2);
    expect(queue.enqueued[0]).toMatchObject({
      name: 'assess_job_risk',
      payload: { jobId: 'job-1', trigger: 'scheduled' },
      userId: 'system',
      role: 'system',
      requestId: 'risk-schedule:2026-12-30',
      idempotencyKey: 'assess_job_risk:job-1:scheduled:2026-12-30',
    });
    expect(queue.enqueued[1]).toMatchObject({
      payload: { jobId: 'job-2', trigger: 'scheduled' },
      idempotencyKey: 'assess_job_risk:job-2:scheduled:2026-12-30',
    });
  });

  it('satu kegagalan enqueue tidak menghentikan lowongan lain', async () => {
    let calls = 0;
    const queue: Pick<TaskQueuePort, 'enqueue'> = {
      async enqueue(input) {
        calls += 1;
        if ((input.payload as { jobId?: string }).jobId === 'job-2') {
          throw new Error('redis sementara gagal');
        }
        return { taskId: `task-${calls}` };
      },
    };
    const scheduler = createDailyRiskScheduler({
      listOpenJobs: async () => [
        { id: 'job-1', status: 'open' },
        { id: 'job-2', status: 'open' },
        { id: 'job-3', status: 'open' },
      ],
      taskQueue: queue,
      now: () => new Date('2026-12-30T02:00:00.000Z'),
      logger: silentLogger,
    });

    const result = await scheduler.runOnce();
    expect(result).toMatchObject({ open_jobs: 3, enqueued: 2, failed: 1 });
    expect(calls).toBe(3);
  });

  it('start/stop mengatur timer harian dengan aman (timer unref)', () => {
    const scheduler = createDailyRiskScheduler({
      listOpenJobs: async () => [],
      taskQueue: new FakeTaskQueue(),
      now: () => new Date(2026, 11, 30, 1, 0, 0, 0),
      logger: silentLogger,
    });
    expect(scheduler.nextRunAt()).toEqual(new Date(2026, 11, 30, 2, 0, 0, 0));

    scheduler.start();
    expect(scheduler.isRunning()).toBe(true);
    scheduler.stop();
    expect(scheduler.isRunning()).toBe(false);
  });
});
