import { randomUUID } from 'node:crypto';
import type {
  NotificationPort,
  NotifyInAppInput,
  NotifyInAppResult,
  SendEmailInput,
  SendEmailResult,
} from '@bridge/shared';
import { renderEmailTemplate } from '../templates/index.js';
import { NotificationError, sanitizeNotificationErrorMessage } from './errors.js';
import type {
  CreateNotificationServiceOptions,
  NotificationLogData,
} from './types.js';
import { validateNotifyInAppInput, validateSendEmailInput } from './validation.js';

/**
 * Layanan notifikasi (TRD-14 §4):
 * - `notifyInApp`: validasi, persistensi sinkron ke tabel `notifications` (channel in_app, status sent),
 *   dan log terstruktur tanpa PII/token;
 * - `sendEmail`: validasi & render template inti, pencatatan status email (pending → sent/failed) bila
 *   `userId` ada, serta kegagalan Brevo/repository tidak dilempar ke pemanggil agar aksi bisnis utama
 *   tidak gagal.
 */
export function createNotificationService(
  options: CreateNotificationServiceOptions,
): NotificationPort {
  const now = options.now ?? (() => new Date());

  function writeLog(
    level: 'info' | 'warn' | 'error',
    data: NotificationLogData,
    message: string,
  ): void {
    try {
      options.logger?.[level]?.(data, message);
    } catch {
      // Logging tidak boleh mengganggu alur bisnis.
    }
  }

  return {
    async notifyInApp(input: NotifyInAppInput): Promise<NotifyInAppResult> {
      const startedAt = Date.now();
      const normalized = validateNotifyInAppInput(input);
      const requestId = normalized.requestId ?? 'unknown';
      const generatedId = randomUUID();

      if (!options.repository?.createInApp) {
        const safeError = {
          code: 'NOTIFICATION_REPOSITORY_ERROR' as const,
          message: 'Repository notifikasi belum mendukung penyimpanan notifikasi in-app.',
        };
        writeLog(
          'error',
          {
            event: 'in_app_failed',
            request_id: requestId,
            notification_id: generatedId,
            user_id: normalized.userId,
            type: normalized.type,
            channel: 'in_app',
            status: 'failed',
            error_code: safeError.code,
            error_message: safeError.message,
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'in_app_failed',
        );
        throw new NotificationError('in_app', safeError.message, {
          code: 'NOTIFICATION_REPOSITORY_ERROR',
        });
      }

      try {
        const created = await options.repository.createInApp({
          userId: normalized.userId,
          type: normalized.type,
          title: normalized.title,
          body: normalized.body,
          data: normalized.data ?? null,
          sentAt: now(),
        });

        writeLog(
          'info',
          {
            event: 'in_app_sent',
            request_id: requestId,
            notification_id: created.id,
            user_id: normalized.userId,
            type: normalized.type,
            channel: 'in_app',
            status: 'sent',
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'in_app_sent',
        );

        return { id: created.id };
      } catch (error) {
        const wrapped =
          error instanceof NotificationError
            ? error
            : new NotificationError(
                'in_app',
                error instanceof Error && error.message.trim().length > 0
                  ? error.message
                  : 'Gagal menyimpan notifikasi in-app',
                { code: 'NOTIFICATION_REPOSITORY_ERROR', cause: error },
              );
        const safeError = sanitizeNotificationErrorMessage(wrapped);

        writeLog(
          'error',
          {
            event: 'in_app_failed',
            request_id: requestId,
            notification_id: generatedId,
            user_id: normalized.userId,
            type: normalized.type,
            channel: 'in_app',
            status: 'failed',
            error_code: 'NOTIFICATION_REPOSITORY_ERROR',
            error_message: safeError.message,
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'in_app_failed',
        );

        throw new NotificationError('in_app', safeError.message, {
          code: 'NOTIFICATION_REPOSITORY_ERROR',
          cause: error,
        });
      }
    },

    async sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
      const startedAt = Date.now();
      const normalized = validateSendEmailInput(input);
      const rendered = renderEmailTemplate(normalized.template, normalized.params);
      const requestId = normalized.requestId ?? 'unknown';

      const data: Record<string, unknown> = {
        template: normalized.template,
        ...(normalized.entityId ? { entity_id: normalized.entityId } : {}),
        ...(normalized.idempotencyKey ? { idempotency_key: normalized.idempotencyKey } : {}),
      };

      const generatedId = randomUUID();
      let persistedId: string | null = null;

      if (normalized.userId && options.repository) {
        try {
          const created = await options.repository.createPendingEmail({
            userId: normalized.userId,
            type: normalized.type,
            title: rendered.subject,
            body: rendered.summary,
            data,
          });
          persistedId = created.id;
        } catch (error) {
          const safeError = sanitizeNotificationErrorMessage(error);
          writeLog(
            'error',
            {
              event: 'notification_persist_failed',
              request_id: requestId,
              notification_id: generatedId,
              user_id: normalized.userId,
              type: normalized.type,
              channel: 'email',
              status: 'failed',
              error_code: safeError.code,
              error_message: safeError.message,
            },
            'notification_persist_failed',
          );
        }
      }

      const id = persistedId ?? generatedId;

      try {
        const providerResult = await options.provider.sendEmail({
          to: normalized.to,
          toName: normalized.toName,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          type: normalized.type,
          template: normalized.template,
        });

        if (persistedId && options.repository) {
          try {
            await options.repository.markSent(persistedId, { sentAt: now() });
          } catch (error) {
            const safeError = sanitizeNotificationErrorMessage(error);
            writeLog(
              'error',
              {
                event: 'notification_repository_error',
                request_id: requestId,
                notification_id: persistedId,
                type: normalized.type,
                channel: 'email',
                operation: 'mark_sent',
                error_code: safeError.code,
                error_message: safeError.message,
              },
              'notification_repository_error',
            );
          }
        }

        writeLog(
          'info',
          {
            event: 'email_sent',
            request_id: requestId,
            notification_id: id,
            ...(normalized.userId ? { user_id: normalized.userId } : {}),
            type: normalized.type,
            channel: 'email',
            status: 'sent',
            template: normalized.template,
            provider_message_id: providerResult.providerMessageId ?? null,
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'email_sent',
        );

        return {
          id,
          status: 'sent',
          providerMessageId: providerResult.providerMessageId ?? null,
          error: null,
        };
      } catch (error) {
        const safeError = sanitizeNotificationErrorMessage(error);

        if (persistedId && options.repository) {
          try {
            await options.repository.markFailed(persistedId, {
              errorMessage: safeError.message,
            });
          } catch (repoError) {
            const safeRepoError = sanitizeNotificationErrorMessage(repoError);
            writeLog(
              'error',
              {
                event: 'notification_repository_error',
                request_id: requestId,
                notification_id: persistedId,
                type: normalized.type,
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
          'error',
          {
            event: 'email_failed',
            request_id: requestId,
            notification_id: id,
            ...(normalized.userId ? { user_id: normalized.userId } : {}),
            type: normalized.type,
            channel: 'email',
            status: 'failed',
            template: normalized.template,
            provider_message_id: null,
            error_code: safeError.code,
            ...(safeError.retryable !== undefined ? { retryable: safeError.retryable } : {}),
            error_message: safeError.message,
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'email_failed',
        );

        return {
          id,
          status: 'failed',
          providerMessageId: null,
          error: safeError.message,
        };
      }
    },
  };
}
