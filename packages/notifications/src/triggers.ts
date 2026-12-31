import {
  IN_APP_NOTIFICATION_TYPES,
  buildAccountDeletionConfirmedInAppNotification,
  buildAdminJobClosedInAppNotification,
  buildAdminUserDisabledInAppNotification,
  buildAgentActionPendingApprovalInAppNotification,
  buildApplicationStatusChangedInAppNotification,
  buildApplicationSubmittedInAppNotification,
  buildClaimEvidenceRequestedInAppNotification,
  buildCompanyVerificationDecidedInAppNotification,
  type AccountDeletionConfirmedNotificationInput,
  type AdminJobClosedNotificationInput,
  type AdminUserDisabledNotificationInput,
  type AgentActionPendingApprovalNotificationInput,
  type ApplicationStatusChangedNotificationInput,
  type ApplicationSubmittedNotificationInput,
  type ClaimEvidenceRequestedNotificationInput,
  type CompanyVerificationNotificationInput,
  type EmailTemplate,
  type NotificationPort,
  type NotifyInAppInput,
  type NotifyInAppResult,
  type SendEmailResult,
} from '@bridge/shared';
import { sanitizeNotificationErrorMessage } from './errors.js';
import type { NotificationLogger } from './types.js';

export interface TriggerEmailOptions {
  recipientEmail?: string;
  recipientName?: string;
  idempotencyKey?: string;
}

export interface ApplicationSubmittedTriggerInput
  extends ApplicationSubmittedNotificationInput,
    TriggerEmailOptions {
  applicationUrl?: string;
}

export interface ApplicationStatusChangedTriggerInput
  extends ApplicationStatusChangedNotificationInput,
    TriggerEmailOptions {
  applicationUrl?: string;
}

export interface CompanyVerificationTriggerInput
  extends CompanyVerificationNotificationInput,
    TriggerEmailOptions {
  dashboardUrl?: string;
}

export interface ClaimEvidenceRequestedTriggerInput
  extends ClaimEvidenceRequestedNotificationInput {}

export interface AccountDeletionConfirmedTriggerInput
  extends AccountDeletionConfirmedNotificationInput,
    TriggerEmailOptions {}

export interface AgentActionPendingApprovalTriggerInput
  extends AgentActionPendingApprovalNotificationInput {}

export interface AdminUserDisabledTriggerInput extends AdminUserDisabledNotificationInput {}

export interface AdminJobClosedTriggerInput extends AdminJobClosedNotificationInput {}


export interface NotificationTriggerResult {
  inApp: NotifyInAppResult | null;
  email: SendEmailResult | null;
  errors: string[];
}

export interface NotificationTriggers {
  /** FR-LAM-05: konfirmasi lamaran terkirim / ditolak (in-app + opsional email Brevo). */
  applicationSubmitted(input: ApplicationSubmittedTriggerInput): Promise<NotificationTriggerResult>;
  /** FR-LAM-14: pembaruan status lamaran oleh HR (in-app + opsional email Brevo). */
  applicationStatusChanged(
    input: ApplicationStatusChangedTriggerInput,
  ): Promise<NotificationTriggerResult>;
  /** FR-PRF-11: keputusan verifikasi perusahaan (in-app + opsional email Brevo). */
  companyVerificationDecided(
    input: CompanyVerificationTriggerInput,
  ): Promise<NotificationTriggerResult>;
  /** FR-CLM-04: notifikasi in-app pencari kerja setelah permintaan bukti disetujui. */
  claimEvidenceRequested(
    input: ClaimEvidenceRequestedTriggerInput,
  ): Promise<NotificationTriggerResult>;
  /** FR-AUT-15: konfirmasi penghapusan akun (in-app + opsional email Brevo). */
  accountDeletionConfirmed(
    input: AccountDeletionConfirmedTriggerInput,
  ): Promise<NotificationTriggerResult>;
  /** FR-AGT-04: aksi agen sensitive menunggu persetujuan pemilik tindakan (in-app). */
  agentActionPendingApproval(
    input: AgentActionPendingApprovalTriggerInput,
  ): Promise<NotificationTriggerResult>;
  /** FR-ADM-01: akun dinonaktifkan oleh admin (in-app). */
  adminUserDisabled(
    input: AdminUserDisabledTriggerInput,
  ): Promise<NotificationTriggerResult>;
  /** FR-ADM-02: lowongan ditutup oleh admin untuk perusahaan/pelamar (in-app). */
  adminJobClosed(
    input: AdminJobClosedTriggerInput,
  ): Promise<NotificationTriggerResult>;
}

export interface CreateNotificationTriggersOptions {
  logger?: NotificationLogger;
}

interface EmailDispatchSpec {
  to: string;
  toName?: string;
  template: EmailTemplate;
  params: Record<string, unknown>;
  entityId: string;
  idempotencyKey: string;
}

interface TriggerExecution {
  trigger: string;
  userId: string;
  requestId?: string;
  buildInApp: () => NotifyInAppInput;
  email?: EmailDispatchSpec;
}

/**
 * Integrasi pemicu notifikasi TRD-14 §2 (T-NOT-03): menyimpan notifikasi in-app
 * melalui `NotificationPort.notifyInApp` dan (bila email penerima tersedia)
 * mengirim email transaksional Brevo. Kegagalan notifikasi tidak melempar ke
 * pemanggil agar aksi bisnis utama tetap berjalan (TRD-14 §1, §4).
 */
export function createNotificationTriggers(
  notifications: NotificationPort,
  options: CreateNotificationTriggersOptions = {},
): NotificationTriggers {
  function writeLog(
    level: 'info' | 'warn' | 'error',
    data: Record<string, unknown>,
    message: string,
  ): void {
    try {
      options.logger?.[level]?.(data, message);
    } catch {
      // Logging tidak boleh mengganggu alur pemicu.
    }
  }

  async function execute(params: TriggerExecution): Promise<NotificationTriggerResult> {
    const result: NotificationTriggerResult = { inApp: null, email: null, errors: [] };
    const requestId = params.requestId ?? 'unknown';

    try {
      const inAppInput = params.buildInApp();
      result.inApp = await notifications.notifyInApp(inAppInput);
    } catch (error) {
      const safeError = sanitizeNotificationErrorMessage(error);
      result.errors.push(`in_app: ${safeError.message}`);
      writeLog(
        'error',
        {
          event: 'notification_trigger_failed',
          trigger: params.trigger,
          request_id: requestId,
          user_id: params.userId,
          type: params.trigger,
          channel: 'in_app',
          status: 'failed',
          error_code: safeError.code,
          error_message: safeError.message,
        },
        'notification_trigger_failed',
      );
    }

    if (params.email) {
      try {
        result.email = await notifications.sendEmail({
          to: params.email.to,
          ...(params.email.toName ? { toName: params.email.toName } : {}),
          template: params.email.template,
          params: params.email.params,
          userId: params.userId,
          type: params.trigger,
          entityId: params.email.entityId,
          idempotencyKey: params.email.idempotencyKey,
          ...(params.requestId ? { requestId: params.requestId } : {}),
        });
      } catch (error) {
        const safeError = sanitizeNotificationErrorMessage(error);
        result.errors.push(`email: ${safeError.message}`);
        writeLog(
          'error',
          {
            event: 'notification_trigger_failed',
            trigger: params.trigger,
            request_id: requestId,
            user_id: params.userId,
            type: params.trigger,
            channel: 'email',
            status: 'failed',
            error_code: safeError.code,
            error_message: safeError.message,
          },
          'notification_trigger_failed',
        );
      }
    }

    return result;
  }

  return {
    async applicationSubmitted(
      input: ApplicationSubmittedTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.APPLICATION_SUBMITTED;
      const email = input.recipientEmail
        ? {
            to: input.recipientEmail,
            ...(input.recipientName ?? input.seekerName
              ? { toName: input.recipientName ?? input.seekerName }
              : {}),
            template: 'application_submitted' as const,
            params: {
              jobTitle: input.jobTitle,
              ...(input.seekerName ? { seekerName: input.seekerName } : {}),
              ...(input.companyName ? { companyName: input.companyName } : {}),
              ...(input.status ? { status: input.status } : {}),
              ...(input.reason ? { reason: input.reason } : {}),
              ...(input.applicationUrl ? { applicationUrl: input.applicationUrl } : {}),
            },
            entityId: input.applicationId,
            idempotencyKey:
              input.idempotencyKey ?? `${type}:${input.applicationId}:${input.recipientEmail}`,
          }
        : undefined;

      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildApplicationSubmittedInAppNotification(input),
        email,
      });
    },

    async applicationStatusChanged(
      input: ApplicationStatusChangedTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.APPLICATION_STATUS_CHANGED;
      const email = input.recipientEmail
        ? {
            to: input.recipientEmail,
            ...(input.recipientName ?? input.seekerName
              ? { toName: input.recipientName ?? input.seekerName }
              : {}),
            template: 'application_status_changed' as const,
            params: {
              jobTitle: input.jobTitle,
              newStatus: input.newStatus,
              ...(input.seekerName ? { seekerName: input.seekerName } : {}),
              ...(input.companyName ? { companyName: input.companyName } : {}),
              ...(input.previousStatus ? { previousStatus: input.previousStatus } : {}),
              ...(input.note ? { note: input.note } : {}),
              ...(input.applicationUrl ? { applicationUrl: input.applicationUrl } : {}),
            },
            entityId: input.applicationId,
            idempotencyKey:
              input.idempotencyKey ?? `${type}:${input.applicationId}:${input.recipientEmail}`,
          }
        : undefined;

      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildApplicationStatusChangedInAppNotification(input),
        email,
      });
    },

    async companyVerificationDecided(
      input: CompanyVerificationTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.COMPANY_VERIFICATION_DECIDED;
      const email = input.recipientEmail
        ? {
            to: input.recipientEmail,
            ...(input.recipientName ? { toName: input.recipientName } : {}),
            template: 'company_verification' as const,
            params: {
              companyName: input.companyName,
              status: input.status,
              ...(input.reason ? { reason: input.reason } : {}),
              ...(input.dashboardUrl ? { dashboardUrl: input.dashboardUrl } : {}),
            },
            entityId: input.companyId,
            idempotencyKey:
              input.idempotencyKey ?? `${type}:${input.companyId}:${input.recipientEmail}`,
          }
        : undefined;

      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildCompanyVerificationDecidedInAppNotification(input),
        email,
      });
    },

    async claimEvidenceRequested(
      input: ClaimEvidenceRequestedTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.CLAIM_EVIDENCE_REQUESTED;
      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildClaimEvidenceRequestedInAppNotification(input),
      });
    },

    async accountDeletionConfirmed(
      input: AccountDeletionConfirmedTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.ACCOUNT_DELETION_CONFIRMED;
      const email = input.recipientEmail
        ? {
            to: input.recipientEmail,
            ...(input.recipientName ? { toName: input.recipientName } : {}),
            template: 'account_deletion' as const,
            params: {
              ...(input.name ?? input.recipientName
                ? { name: input.name ?? input.recipientName }
                : {}),
            },
            entityId: input.userId,
            idempotencyKey:
              input.idempotencyKey ?? `${type}:${input.userId}:${input.recipientEmail}`,
          }
        : undefined;

      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildAccountDeletionConfirmedInAppNotification(input),
        email,
      });
    },

    async agentActionPendingApproval(
      input: AgentActionPendingApprovalTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.AGENT_ACTION_PENDING_APPROVAL;
      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildAgentActionPendingApprovalInAppNotification(input),
      });
    },

    async adminUserDisabled(
      input: AdminUserDisabledTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.ADMIN_USER_DISABLED;
      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildAdminUserDisabledInAppNotification(input),
      });
    },

    async adminJobClosed(
      input: AdminJobClosedTriggerInput,
    ): Promise<NotificationTriggerResult> {
      const type = IN_APP_NOTIFICATION_TYPES.ADMIN_JOB_CLOSED;
      const email =
        input.audience !== 'applicant' && input.recipientEmail
          ? {
              to: input.recipientEmail,
              ...(input.recipientName ? { toName: input.recipientName } : {}),
              template: 'admin_job_closed' as const,
              params: {
                jobTitle: input.jobTitle,
                ...(input.companyName ? { companyName: input.companyName } : {}),
                ...(input.reason ? { reason: input.reason } : {}),
                ...(input.dashboardUrl ? { dashboardUrl: input.dashboardUrl } : {}),
              },
              entityId: input.jobId,
              idempotencyKey:
                input.idempotencyKey ?? `${type}:${input.jobId}:${input.recipientEmail}`,
            }
          : undefined;
      return execute({
        trigger: type,
        userId: input.userId,
        requestId: input.requestId,
        buildInApp: () => buildAdminJobClosedInAppNotification(input),
        email,
      });
    },
  };
}
