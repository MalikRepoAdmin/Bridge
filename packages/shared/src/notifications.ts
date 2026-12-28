export const EMAIL_TEMPLATES = [
  'registration_confirmation',
  'password_reset',
  'password_reset_confirmation',
  'company_verification',
  'application_submitted',
  'application_status_changed',
] as const;

export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export type EmailDeliveryStatus = 'sent' | 'failed';

export interface SendEmailInput {
  to: string;
  toName?: string;
  template: EmailTemplate;
  params: Record<string, unknown>;
  userId?: string;
  type: string;
  idempotencyKey?: string;
  entityId?: string;
  /** Opsional untuk korelasi log (NFR-OBS-01). */
  requestId?: string;
}

export interface SendEmailResult {
  id: string;
  status?: EmailDeliveryStatus;
  providerMessageId?: string | null;
  error?: string | null;
}

/**
 * Port notifikasi (TRD-14 §4). T-NOT-02 mengimplementasikan `sendEmail`;
 * `notifyInApp` ditambahkan pada T-NOT-03.
 */
export interface NotificationPort {
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}
