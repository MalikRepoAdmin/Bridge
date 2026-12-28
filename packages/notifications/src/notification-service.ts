import { randomUUID } from 'node:crypto';
import type {
  NotificationPort,
  SendEmailInput,
  SendEmailResult,
} from '@bridge/shared';
import { renderEmailTemplate } from '../templates/index.js';
import { sanitizeNotificationErrorMessage } from './errors.js';
import type {
  CreateNotificationServiceOptions,
  NotificationLogData,
} from './types.js';
import { validateSendEmailInput } from './validation.js';

/**
 * Layanan pengiriman email transaksional (TRD-14 §4):
 * - memvalidasi input & merender template inti (escape HTML, tanpa HTML mentah pengguna);
 * - mencatat baris `notifications` channel email (pending → sent/failed) bila `userId` ada;
 * - kegagalan Brevo/repository TIDAK dilempar ke pemanggil agar aksi bisnis utama tidak gagal;
 * - log terstruktur memuat request_id, notification_id, type, channel, status, provider_message_id.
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
