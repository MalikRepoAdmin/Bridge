import type { EmailDeliveryOutbox, EmailTemplate } from '@bridge/shared';
import type { NotificationDedupeOptions } from './dedupe.js';
import type { NotificationErrorCode } from './errors.js';

export interface OutgoingEmail {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  type: string;
  template?: EmailTemplate;
}

export interface EmailProviderResult {
  providerMessageId: string | null;
}

/**
 * Abstraksi penyedia email (Brevo HTTP API). Memungkinkan injeksi fetch/klien
 * palsu saat pengujian tanpa ketergantungan jaringan.
 */
export interface EmailProvider {
  sendEmail(message: OutgoingEmail): Promise<EmailProviderResult>;
}

export type NotificationChannel = 'in_app' | 'email';
export type NotificationStatus = 'pending' | 'sent' | 'failed';

export interface NotificationRecord {
  id: string;
  userId: string;
  type: string;
  channel: NotificationChannel;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  status: NotificationStatus;
  readAt: Date | null;
  sentAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}

export interface CreateEmailNotificationRecordInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
}

export interface CreateInAppNotificationRecordInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
  sentAt?: Date;
}

export interface ListInAppNotificationsRepositoryOptions {
  unreadOnly: boolean;
  page: number;
  limit: number;
}

export interface ListInAppNotificationsResult {
  data: NotificationRecord[];
  total: number;
  unreadCount: number;
}

export interface NotificationRepository {
  createPendingEmail(input: CreateEmailNotificationRecordInput): Promise<NotificationRecord>;
  markSent(id: string, input: { sentAt: Date }): Promise<void>;
  markFailed(id: string, input: { errorMessage: string }): Promise<void>;
  /** Opsional: mencari baris email terakhir berdasarkan idempotencyKey untuk respons dedupe. */
  findEmailByIdempotencyKey?(idempotencyKey: string): Promise<NotificationRecord | null>;
  createInApp?(input: CreateInAppNotificationRecordInput): Promise<NotificationRecord>;
  listInApp?(
    userId: string,
    options: ListInAppNotificationsRepositoryOptions,
  ): Promise<ListInAppNotificationsResult>;
  findInAppById?(id: string): Promise<NotificationRecord | null>;
  markRead?(id: string, userId: string, readAt: Date): Promise<NotificationRecord | null>;
  markAllRead?(userId: string, readAt: Date): Promise<number>;
}

export interface NotificationLogData {
  [key: string]: unknown;
}

/** Logger minimal kompatibel pino agar packages/notifications tidak mengikat logger tertentu. */
export interface NotificationLogger {
  debug?(data: NotificationLogData, message?: string): void;
  info(data: NotificationLogData, message?: string): void;
  warn(data: NotificationLogData, message?: string): void;
  error(data: NotificationLogData, message?: string): void;
}

export interface CreateNotificationServiceOptions {
  provider: EmailProvider;
  repository?: NotificationRepository;
  logger?: NotificationLogger;
  now?: () => Date;
  /** Dedupe berbasis idempotencyKey (TRD-14 §4, default jendela 60 dtk). */
  dedupe?: NotificationDedupeOptions;
  /** Bila diisi, pengiriman email dilakukan asinkron lewat antrean/outbox (TRD-14 §4). */
  outbox?: EmailDeliveryOutbox;
}

export interface PublicNotification {
  id: string;
  user_id: string;
  type: string;
  channel: NotificationChannel;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  status: NotificationStatus;
  read_at: string | null;
  sent_at: string | null;
  error_message: string | null;
  created_at: string;
}

export interface NotificationPageMeta {
  page: number;
  limit: number;
  total: number;
}

export interface NotificationListResponse {
  data: PublicNotification[];
  meta: NotificationPageMeta;
  unread_count: number;
}

export interface MarkAllReadResponse {
  updated: number;
}

export interface ListInAppNotificationsQuery {
  unreadOnly?: boolean;
  page?: number;
  limit?: number;
}

export interface InAppNotificationService {
  listForUser(userId: string, query?: ListInAppNotificationsQuery): Promise<NotificationListResponse>;
  markRead(userId: string, notificationId: string): Promise<PublicNotification>;
  markAllRead(userId: string): Promise<MarkAllReadResponse>;
}

export interface CreateInAppNotificationServiceOptions {
  now?: () => Date;
}

export type NotificationValidationErrorCode = Extract<
  NotificationErrorCode,
  'INVALID_EMAIL_INPUT' | 'INVALID_IN_APP_INPUT' | 'UNKNOWN_EMAIL_TEMPLATE' | 'INVALID_TEMPLATE_PARAM'
>;
