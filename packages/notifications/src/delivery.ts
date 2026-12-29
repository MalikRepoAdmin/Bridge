import {
  isRetryableEmailError,
  type EmailDeliveryJobPayload,
} from '@bridge/shared';
import { sanitizeNotificationErrorMessage } from './errors.js';
import type {
  EmailProvider,
  NotificationLogger,
  NotificationRepository,
} from './types.js';

export interface EmailDeliveryContext {
  jobId?: string;
  attempt: number;
  maxAttempts: number;
}

export interface EmailDeliveryOutcome {
  status: 'sent';
  providerMessageId: string | null;
}

export interface CreateEmailDeliveryProcessorOptions {
  provider: EmailProvider;
  repository?: NotificationRepository;
  logger?: NotificationLogger;
  now?: () => Date;
}

function writeLog(
  logger: NotificationLogger | undefined,
  level: 'info' | 'warn' | 'error',
  data: Record<string, unknown>,
  message: string,
): void {
  try {
    logger?.[level]?.(data, message);
  } catch {
    // Logging tidak boleh mengganggu pengiriman.
  }
}

function resolveNotificationRef(payload: EmailDeliveryJobPayload, context?: EmailDeliveryContext): string {
  return payload.notificationId ?? payload.id ?? context?.jobId ?? 'unknown';
}

/**
 * Prosesor pengiriman email untuk outbox worker (`bridge-email`, TRD-14 §4):
 * - mengirim `payload.message` lewat `EmailProvider` (Brevo/SMTP);
 * - sukses → menandai baris `notifications` `sent` + log `email_sent`;
 * - gagal sementara & masih ada percobaan → log `email_retry_scheduled`, lempar error agar BullMQ retry;
 * - gagal permanen / percobaan habis → menandai baris `notifications` `failed` + log `email_failed`, lempar error.
 *
 * Log tidak pernah memuat alamat email, token, atau isi pesan (NFR-SEC-11).
 */
export function createEmailDeliveryProcessor(
  options: CreateEmailDeliveryProcessorOptions,
): (
  payload: EmailDeliveryJobPayload,
  context?: EmailDeliveryContext,
) => Promise<EmailDeliveryOutcome> {
  const now = options.now ?? (() => new Date());

  return async function deliverEmail(
    payload: EmailDeliveryJobPayload,
    context?: EmailDeliveryContext,
  ): Promise<EmailDeliveryOutcome> {
    const startedAt = Date.now();
    const attempt = context?.attempt ?? 1;
    const maxAttempts = context?.maxAttempts ?? 1;
    const requestId = payload.requestId ?? 'unknown';
    const notificationRef = resolveNotificationRef(payload, context);
    const persistedId = payload.notificationId;

    try {
      const providerResult = await options.provider.sendEmail(payload.message);

      if (persistedId && options.repository) {
        try {
          await options.repository.markSent(persistedId, { sentAt: now() });
        } catch (repoError) {
          const safeRepoError = sanitizeNotificationErrorMessage(repoError);
          writeLog(
            options.logger,
            'error',
            {
              event: 'notification_repository_error',
              request_id: requestId,
              notification_id: persistedId,
              type: payload.type,
              channel: 'email',
              operation: 'mark_sent',
              error_code: safeRepoError.code,
              error_message: safeRepoError.message,
            },
            'notification_repository_error',
          );
        }
      }

      writeLog(
        options.logger,
        'info',
        {
          event: 'email_sent',
          request_id: requestId,
          notification_id: persistedId ?? notificationRef,
          ...(payload.userId ? { user_id: payload.userId } : {}),
          type: payload.type,
          channel: 'email',
          status: 'sent',
          ...(payload.template ? { template: payload.template } : {}),
          provider_message_id: providerResult.providerMessageId ?? null,
          attempt,
          max_attempts: maxAttempts,
          duration_ms: Math.max(0, Date.now() - startedAt),
          ...(context?.jobId ? { job_id: context.jobId } : {}),
        },
        'email_sent',
      );

      return {
        status: 'sent',
        providerMessageId: providerResult.providerMessageId ?? null,
      };
    } catch (error) {
      const safeError = sanitizeNotificationErrorMessage(error);
      const retryable = isRetryableEmailError(error);
      const willRetry = retryable && attempt < maxAttempts;

      if (!willRetry) {
        if (persistedId && options.repository) {
          try {
            await options.repository.markFailed(persistedId, {
              errorMessage: safeError.message,
            });
          } catch (repoError) {
            const safeRepoError = sanitizeNotificationErrorMessage(repoError);
            writeLog(
              options.logger,
              'error',
              {
                event: 'notification_repository_error',
                request_id: requestId,
                notification_id: persistedId,
                type: payload.type,
                channel: 'email',
                operation: 'mark_failed',
                error_code: safeRepoError.code,
                error_message: safeRepoError.message,
              },
              'notification_repository_error',
            );
          }
        }

        writeLog(
          options.logger,
          'error',
          {
            event: 'email_failed',
            request_id: requestId,
            notification_id: persistedId ?? notificationRef,
            ...(payload.userId ? { user_id: payload.userId } : {}),
            type: payload.type,
            channel: 'email',
            status: 'failed',
            ...(payload.template ? { template: payload.template } : {}),
            provider_message_id: null,
            error_code: safeError.code,
            retryable,
            will_retry: false,
            ...(safeError.retryable !== undefined ? { error_retryable: safeError.retryable } : {}),
            error_message: safeError.message,
            attempt,
            max_attempts: maxAttempts,
            duration_ms: Math.max(0, Date.now() - startedAt),
            ...(context?.jobId ? { job_id: context.jobId } : {}),
          },
          'email_failed',
        );
      } else {
        writeLog(
          options.logger,
          'warn',
          {
            event: 'email_retry_scheduled',
            request_id: requestId,
            notification_id: persistedId ?? notificationRef,
            ...(payload.userId ? { user_id: payload.userId } : {}),
            type: payload.type,
            channel: 'email',
            status: 'pending',
            ...(payload.template ? { template: payload.template } : {}),
            provider_message_id: null,
            error_code: safeError.code,
            retryable,
            will_retry: true,
            next_attempt: attempt + 1,
            error_message: safeError.message,
            attempt,
            max_attempts: maxAttempts,
            duration_ms: Math.max(0, Date.now() - startedAt),
            ...(context?.jobId ? { job_id: context.jobId } : {}),
          },
          'email_retry_scheduled',
        );
      }

      throw error;
    }
  };
}
