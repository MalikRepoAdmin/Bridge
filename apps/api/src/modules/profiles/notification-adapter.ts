import {
  createNotificationTriggers,
  type NotificationLogger,
} from '@bridge/notifications';
import type { NotificationPort } from '@bridge/shared';
import type {
  CompanyVerificationNotification,
  CompanyVerificationNotifier,
} from '@bridge/core/profiles';

/**
 * Adapter pemicu notifikasi verifikasi perusahaan (FR-PRF-11, TRD-14 §2):
 * menyimpan notifikasi in-app dan mengirim email Brevo non-blocking ke pemilik
 * perusahaan. `NotificationPort` disuntikkan malas agar hanya dipakai saat keputusan dibuat.
 */
export function createTriggeredCompanyVerificationNotifier(
  getNotificationPort: () => NotificationPort,
  logger?: NotificationLogger,
): CompanyVerificationNotifier {
  return {
    async companyVerificationDecided(
      input: CompanyVerificationNotification,
    ): Promise<void> {
      const triggers = createNotificationTriggers(getNotificationPort(), {
        ...(logger ? { logger } : {}),
      });
      await triggers.companyVerificationDecided(input);
    },
  };
}
