import { createNotificationTriggers, type NotificationLogger } from '@bridge/notifications';
import type { NotificationPort } from '@bridge/shared';
import type { AdminUserNotifier } from '@bridge/auth';
import type { JobModerationNotifier } from '@bridge/core/jobs';

export function createTriggeredAdminUserNotifier(
  getNotificationService: () => NotificationPort,
  logger: NotificationLogger,
): AdminUserNotifier {
  return {
    async adminUserDisabled(input) {
      const triggers = createNotificationTriggers(getNotificationService(), { logger });
      await triggers.adminUserDisabled(input);
    },
  };
}

export function createTriggeredJobModerationNotifier(
  getNotificationService: () => NotificationPort,
  logger: NotificationLogger,
): JobModerationNotifier {
  return {
    async adminJobClosed(input) {
      const triggers = createNotificationTriggers(getNotificationService(), { logger });
      await triggers.adminJobClosed(input);
    },
  };
}
