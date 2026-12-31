import type { Logger } from 'pino';
import type { TaskQueuePort } from '@bridge/shared';

export const DEFAULT_RISK_SCHEDULE_HOUR = 2;

export interface DailyRiskSchedulerDeps {
  listOpenJobs: () => Promise<Array<{ id: string; status: string }>>;
  taskQueue: Pick<TaskQueuePort, 'enqueue'>;
  now?: () => Date;
  logger?: Pick<Logger, 'info' | 'warn' | 'error'>;
  scheduleHour?: number;
  requestIdPrefix?: string;
}

export interface DailyRiskScheduleResult {
  date: string;
  open_jobs: number;
  enqueued: number;
  failed: number;
  task_ids: string[];
}

export interface DailyRiskScheduler {
  /** Jalankan batch enqueue assessment terjadwal untuk semua lowongan open. */
  runOnce(at?: Date): Promise<DailyRiskScheduleResult>;
  /** Jadwalkan timer berikutnya (02:00 waktu server). */
  scheduleNext(): void;
  start(): void;
  stop(): void;
  isRunning(): boolean;
  nextRunAt(from?: Date): Date;
}

/**
 * Menghitung waktu eksekusi harian berikutnya pada jam lokal server.
 */
export function computeNextDailyRun(
  from: Date,
  hour: number = DEFAULT_RISK_SCHEDULE_HOUR,
): Date {
  const clampedHour = Math.min(23, Math.max(0, Math.trunc(hour)));
  const next = new Date(from.getTime());
  next.setHours(clampedHour, 0, 0, 0);
  if (next.getTime() <= from.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

/**
 * Scheduler harian `assess_job_risk` (T-GJR-03, TRD-10 §4.2): setiap hari
 * (default 02:00) enqueue job untuk semua lowongan `open` dengan
 * `trigger: 'scheduled'` dan idempotencyKey per tanggal.
 */
export function createDailyRiskScheduler(
  deps: DailyRiskSchedulerDeps,
): DailyRiskScheduler {
  const now = deps.now ?? (() => new Date());
  const hour = deps.scheduleHour ?? DEFAULT_RISK_SCHEDULE_HOUR;
  const requestIdPrefix = deps.requestIdPrefix ?? 'risk-schedule';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;

  async function runOnce(at: Date = now()): Promise<DailyRiskScheduleResult> {
    const date = at.toISOString().slice(0, 10);
    let jobs: Array<{ id: string; status: string }> = [];
    try {
      jobs = await deps.listOpenJobs();
    } catch (error) {
      deps.logger?.error(
        {
          event: 'daily_risk_assessment_list_failed',
          date,
          error_message: error instanceof Error ? error.message : String(error),
        },
        'Gagal memuat lowongan untuk assessment risiko terjadwal',
      );
      throw error;
    }

    const openJobs = jobs.filter((job) => job.status === 'open');
    let enqueued = 0;
    let failed = 0;
    const task_ids: string[] = [];

    for (const job of openJobs) {
      try {
        const result = await deps.taskQueue.enqueue({
          name: 'assess_job_risk',
          payload: { jobId: job.id, trigger: 'scheduled' },
          userId: 'system',
          role: 'system',
          requestId: `${requestIdPrefix}:${date}`,
          idempotencyKey: `assess_job_risk:${job.id}:scheduled:${date}`,
        });
        enqueued += 1;
        task_ids.push(result.taskId);
      } catch (error) {
        failed += 1;
        deps.logger?.warn(
          {
            event: 'daily_risk_assessment_enqueue_failed',
            date,
            job_id: job.id,
            error_message: error instanceof Error ? error.message : String(error),
          },
          'Gagal menjadwalkan assessment risiko harian untuk lowongan',
        );
      }
    }

    deps.logger?.info(
      {
        event: 'daily_risk_assessment_batch',
        date,
        open_jobs: openJobs.length,
        enqueued,
        failed,
      },
      'Batch assessment risiko harian diproses',
    );

    return {
      date,
      open_jobs: openJobs.length,
      enqueued,
      failed,
      task_ids,
    };
  }

  function nextRunAt(from: Date = now()): Date {
    return computeNextDailyRun(from, hour);
  }

  function scheduleNext(): void {
    if (!running) return;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const from = now();
    const next = nextRunAt(from);
    const delay = Math.max(0, next.getTime() - from.getTime());
    deps.logger?.info(
      {
        event: 'daily_risk_assessment_scheduled',
        next_run_at: next.toISOString(),
        delay_ms: delay,
      },
      'Assessment risiko harian dijadwalkan',
    );
    timer = setTimeout(() => {
      timer = null;
      void runOnce()
        .catch(() => undefined)
        .finally(() => {
          scheduleNext();
        });
    }, delay);
    // Jangan menahan proses worker tetap hidup hanya karena timer cron.
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      (timer as { unref?: () => void }).unref?.();
    }
  }

  return {
    runOnce,
    scheduleNext,
    start() {
      if (running) return;
      running = true;
      scheduleNext();
    },
    stop() {
      running = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    isRunning() {
      return running;
    },
    nextRunAt,
  };
}
