import {
  createNotificationTriggers,
  type NotificationLogger,
} from '@bridge/notifications';
import type { NotificationPort } from '@bridge/shared';
import type { ApplicationNotifier } from '@bridge/core/applications';

/**
 * Adapter pemicu notifikasi lamaran (FR-LAM-05, FR-LAM-14, TRD-14):
 * notifikasi in-app + email transaksional non-blocking ke pencari kerja.
 */
export function createTriggeredApplicationNotifier(
  getNotificationPort: () => NotificationPort,
  logger?: NotificationLogger,
): ApplicationNotifier {
  return {
    async applicationSubmitted(input): Promise<void> {
      const triggers = createNotificationTriggers(getNotificationPort(), {
        ...(logger ? { logger } : {}),
      });
      await triggers.applicationSubmitted(input);
    },

    async applicationStatusChanged(input): Promise<void> {
      const triggers = createNotificationTriggers(getNotificationPort(), {
        ...(logger ? { logger } : {}),
      });
      await triggers.applicationStatusChanged(input);
    },
  };
}
