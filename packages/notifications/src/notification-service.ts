import { randomUUID } from 'node:crypto';
import type {
  EmailDeliveryStatus,
  EmailMessagePayload,
  NotificationPort,
  NotifyInAppInput,
  NotifyInAppResult,
  SendEmailInput,
  SendEmailResult,
} from '@bridge/shared';
import { renderEmailTemplate } from '../templates/index.js';
import {
  DEFAULT_EMAIL_DEDUPE_KEY_PREFIX,
  DEFAULT_EMAIL_DEDUPE_WINDOW_SECONDS,
  buildEmailDedupeKey,
  type EmailDedupeStore,
} from './dedupe.js';
import { NotificationError, sanitizeNotificationErrorMessage } from './errors.js';
import type {
  CreateNotificationServiceOptions,
  NotificationLogData,
  NotificationRecord,
} from './types.js';
import { validateNotifyInAppInput, validateSendEmailInput } from './validation.js';

/**
 * Layanan notifikasi (TRD-14 §4):
 * - `notifyInApp`: validasi, persistensi sinkron ke tabel `notifications` (channel in_app, status sent),
 *   dan log terstruktur tanpa PII/token;
 * - `sendEmail`: validasi & render template inti, dedupe berbasis `idempotencyKey` (Redis/in-memory,
 *   default 60 dtk), pencatatan status email (pending → sent/failed) bila `userId` ada, serta pengiriman
 *   asinkron lewat outbox/antrean bila dikonfigurasi (fallback sinkron untuk kompatibilitas/pengujian).
 *   Kegagalan email/repository tidak dilempar ke pemanggil agar aksi bisnis utama tidak gagal.
 */
export function createNotificationService(
  options: CreateNotificationServiceOptions,
): NotificationPort {
  const now = options.now ?? (() => new Date());
  const dedupeWindowSeconds =
    options.dedupe?.windowSeconds ?? DEFAULT_EMAIL_DEDUPE_WINDOW_SECONDS;
  const dedupeKeyPrefix = options.dedupe?.keyPrefix ?? DEFAULT_EMAIL_DEDUPE_KEY_PREFIX;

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

  async function acquireEmailDedupe(
    idempotencyKey: string | undefined,
    requestId: string,
  ): Promise<{ acquired: boolean; key: string | null }> {
    const store: EmailDedupeStore | undefined = options.dedupe?.store;
    if (!store || !idempotencyKey) {
      return { acquired: true, key: null };
    }

    const key = buildEmailDedupeKey(idempotencyKey, dedupeKeyPrefix);
    try {
      const acquired = await store.acquire(key, dedupeWindowSeconds);
      return { acquired, key };
    } catch (error) {
      const safeError = sanitizeNotificationErrorMessage(error);
      writeLog(
        'warn',
        {
          event: 'email_dedupe_error',
          request_id: requestId,
          channel: 'email',
          error_code: safeError.code,
          error_message: safeError.message,
        },
        'email_dedupe_error',
      );
      // Fail-open: gangguan store dedupe tidak boleh memblokir email transaksional.
      return { acquired: true, key: null };
    }
  }

  async function releaseEmailDedupe(
    store: EmailDedupeStore | undefined,
    key: string | null,
    requestId: string,
  ): Promise<void> {
    if (!store || !key) return;
    try {
      await store.release(key);
    } catch (error) {
      const safeError = sanitizeNotificationErrorMessage(error);
      writeLog(
        'warn',
        {
          event: 'email_dedupe_release_error',
          request_id: requestId,
          channel: 'email',
          error_code: safeError.code,
          error_message: safeError.message,
        },
        'email_dedupe_release_error',
      );
    }
  }

  async function findExistingEmail(
    idempotencyKey: string,
    requestId: string,
  ): Promise<NotificationRecord | null> {
    if (!options.repository?.findEmailByIdempotencyKey) return null;
    try {
      return await options.repository.findEmailByIdempotencyKey(idempotencyKey);
    } catch (error) {
      const safeError = sanitizeNotificationErrorMessage(error);
      writeLog(
        'warn',
        {
          event: 'notification_repository_error',
          request_id: requestId,
          type: 'email',
          channel: 'email',
          operation: 'find_by_idempotency_key',
          error_code: safeError.code,
          error_message: safeError.message,
        },
        'notification_repository_error',
      );
      return null;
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

      const dedupeState = await acquireEmailDedupe(normalized.idempotencyKey, requestId);
      if (!dedupeState.acquired) {
        const existing = normalized.idempotencyKey
          ? await findExistingEmail(normalized.idempotencyKey, requestId)
          : null;
        const dedupedStatus: EmailDeliveryStatus =
          existing?.status === 'sent'
            ? 'sent'
            : existing?.status === 'failed'
              ? 'failed'
              : 'pending';
        const dedupedId = existing?.id ?? randomUUID();

        writeLog(
          'info',
          {
            event: 'email_deduplicated',
            request_id: requestId,
            notification_id: dedupedId,
            ...(normalized.userId ? { user_id: normalized.userId } : {}),
            type: normalized.type,
            channel: 'email',
            status: 'deduplicated',
            template: normalized.template,
            dedupe_window_seconds: dedupeWindowSeconds,
            duration_ms: Math.max(0, Date.now() - startedAt),
          },
          'email_deduplicated',
        );

        return {
          id: dedupedId,
          status: dedupedStatus,
          providerMessageId: null,
          error: existing?.errorMessage ?? null,
          deduplicated: true,
        };
      }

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
      const message: EmailMessagePayload = {
        to: normalized.to,
        ...(normalized.toName ? { toName: normalized.toName } : {}),
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        type: normalized.type,
        template: normalized.template,
      };

      if (options.outbox) {
        try {
          const queued = await options.outbox.enqueue({
            id,
            notificationId: persistedId,
            ...(normalized.userId ? { userId: normalized.userId } : {}),
            type: normalized.type,
            template: normalized.template,
            ...(normalized.requestId ? { requestId: normalized.requestId } : {}),
            message,
          });

          writeLog(
            'info',
            {
              event: 'email_enqueued',
              request_id: requestId,
              notification_id: id,
              ...(normalized.userId ? { user_id: normalized.userId } : {}),
              type: normalized.type,
              channel: 'email',
              status: 'pending',
              template: normalized.template,
              job_id: queued.jobId,
              duration_ms: Math.max(0, Date.now() - startedAt),
            },
            'email_enqueued',
          );

          return {
            id,
            status: 'pending',
            providerMessageId: null,
            error: null,
          };
        } catch (error) {
          const safeError = sanitizeNotificationErrorMessage(error);
          await releaseEmailDedupe(options.dedupe?.store, dedupeState.key, requestId);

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
              stage: 'enqueue',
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
      }

      try {
        const providerResult = await options.provider.sendEmail(message);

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
