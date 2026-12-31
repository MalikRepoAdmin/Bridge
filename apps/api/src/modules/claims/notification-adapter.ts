import {
  createNotificationTriggers,
  type NotificationLogger,
} from '@bridge/notifications';
import type { NotificationPort } from '@bridge/shared';
import type { ClaimEvidenceNotifier } from '@bridge/core/claims';

/**
 * Adapter notifikasi Claim Guard (FR-CLM-04, TRD-14 §2): notifikasi in-app
 * untuk pencari kerja setelah permintaan bukti disetujui. Email ke referensi
 * dikirim async oleh worker `send_evidence_request`.
 */
export function createTriggeredClaimNotifier(
  getNotificationPort: () => NotificationPort,
  logger?: NotificationLogger,
): ClaimEvidenceNotifier {
  return {
    async claimEvidenceRequested(input): Promise<void> {
      const triggers = createNotificationTriggers(getNotificationPort(), {
        ...(logger ? { logger } : {}),
      });
      await triggers.claimEvidenceRequested(input);
    },
  };
}
