import type { JobState } from 'bullmq';
import type { TaskStatus } from '@bridge/shared';

const STATE_TO_STATUS: Readonly<Record<JobState, TaskStatus>> = {
  waiting: 'pending',
  delayed: 'pending',
  prioritized: 'pending',
  'waiting-children': 'pending',
  active: 'processing',
  completed: 'success',
  failed: 'failed',
};

/**
 * Pemetaan state BullMQ ke status kontrak OpenAPI (TRD-00 §5.3):
 * waiting/delayed → pending, active → processing, completed → success, failed → failed.
 */
export function mapJobStateToTaskStatus(state: JobState | 'unknown'): TaskStatus | null {
  if (state === 'unknown') {
    return null;
  }

  return STATE_TO_STATUS[state] ?? null;
}
