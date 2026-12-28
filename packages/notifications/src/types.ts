import type { EmailTemplate } from '@bridge/shared';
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

export interface NotificationRepository {
  createPendingEmail(input: CreateEmailNotificationRecordInput): Promise<NotificationRecord>;
  markSent(id: string, input: { sentAt: Date }): Promise<void>;
  markFailed(id: string, input: { errorMessage: string }): Promise<void>;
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
}

export type NotificationValidationErrorCode = Extract<
  NotificationErrorCode,
  'INVALID_EMAIL_INPUT' | 'UNKNOWN_EMAIL_TEMPLATE' | 'INVALID_TEMPLATE_PARAM'
>;
