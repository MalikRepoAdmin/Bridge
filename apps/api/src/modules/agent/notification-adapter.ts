import {
  createNotificationTriggers,
  type NotificationLogger,
} from '@bridge/notifications';
import type { NotificationPort } from '@bridge/shared';
import type { AgentActionNotifier } from '@bridge/core/agent';

/**
 * Adapter notifikasi HITL (FR-AGT-04, TRD-14 §2): notifikasi in-app ke pemilik
 * tindakan saat aksi agen sensitive menunggu persetujuan.
 */
export function createTriggeredAgentNotifier(
  getNotificationPort: () => NotificationPort,
  logger?: NotificationLogger,
): AgentActionNotifier {
  return {
    async actionPendingApproval(input): Promise<void> {
      const triggers = createNotificationTriggers(getNotificationPort(), {
        ...(logger ? { logger } : {}),
      });
      await triggers.agentActionPendingApproval(input);
    },
  };
}
