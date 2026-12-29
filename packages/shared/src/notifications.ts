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

/** Katalog tipe notifikasi in-app sesuai TRD-14 §2. */
export const IN_APP_NOTIFICATION_TYPES = {
  APPLICATION_SUBMITTED: 'application.submitted',
  APPLICATION_STATUS_CHANGED: 'application.status_changed',
  COMPANY_VERIFICATION_DECIDED: 'company.verification_decided',
  REGISTRATION_CONFIRMATION: 'auth.registration_confirmation',
  ACCOUNT_DELETION_CONFIRMED: 'auth.account_deleted',
  CLAIM_EVIDENCE_REQUESTED: 'claim.evidence_requested',
  AGENT_ACTION_PENDING_APPROVAL: 'agent.action_pending_approval',
  ADMIN_USER_DISABLED: 'admin.user_disabled',
  ADMIN_JOB_CLOSED: 'admin.job_closed',
} as const;

export type InAppNotificationType =
  (typeof IN_APP_NOTIFICATION_TYPES)[keyof typeof IN_APP_NOTIFICATION_TYPES];

export interface NotifyInAppInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Opsional untuk korelasi log (NFR-OBS-01). */
  requestId?: string;
}

export interface NotifyInAppResult {
  id: string;
}

export interface ApplicationSubmittedNotificationInput {
  userId: string;
  applicationId: string;
  jobId?: string;
  companyId?: string;
  seekerName?: string;
  jobTitle: string;
  companyName?: string;
  status?: 'submitted' | 'rejected' | (string & {});
  reason?: string;
  requestId?: string;
}

export interface ApplicationStatusChangedNotificationInput {
  userId: string;
  applicationId: string;
  jobId?: string;
  seekerName?: string;
  jobTitle: string;
  companyName?: string;
  previousStatus?: string;
  newStatus: string;
  note?: string;
  requestId?: string;
}

export interface CompanyVerificationNotificationInput {
  userId: string;
  companyId: string;
  companyName: string;
  status: 'verified' | 'rejected';
  reason?: string;
  requestId?: string;
}

const APPLICATION_STATUS_LABELS: Record<string, string> = {
  submitted: 'Terkirim',
  screening: 'Seleksi Berkas',
  interview: 'Wawancara',
  accepted: 'Diterima',
  rejected: 'Ditolak',
};

function statusLabel(value: string): string {
  const normalized = value.trim().toLowerCase();
  return APPLICATION_STATUS_LABELS[normalized] ?? value.trim();
}

function sanitizeNotificationTitle(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/**
 * Menyusun payload notifikasi in-app konfirmasi lamaran terkirim/ditolak
 * (FR-LAM-05, TRD-14 §2). Metadata `data` hanya memuat ID & status, tanpa PII.
 */
export function buildApplicationSubmittedInAppNotification(
  input: ApplicationSubmittedNotificationInput,
): NotifyInAppInput {
  const jobTitle = input.jobTitle.trim() || 'Lowongan';
  const seekerName = input.seekerName?.trim() || 'Pengguna';
  const companyName = input.companyName?.trim();
  const reason = input.reason?.trim();
  const rejected = input.status?.trim().toLowerCase() === 'rejected' || Boolean(reason);
  const context = companyName ? `${jobTitle} di ${companyName}` : jobTitle;

  const title = sanitizeNotificationTitle(
    rejected
      ? `Lamaran Tidak Dapat Diproses — ${jobTitle}`
      : `Konfirmasi Lamaran Terkirim — ${jobTitle}`,
  );
  const body = rejected
    ? `Halo ${seekerName}, mohon maaf lamaran Anda untuk posisi ${context} tidak dapat diproses.${reason ? ` Alasan: ${reason}` : ''}`
    : `Halo ${seekerName}, lamaran Anda untuk posisi ${context} telah berhasil dikirim. Pantau status lamaran Anda melalui akun Bridge.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.APPLICATION_SUBMITTED,
    title,
    body,
    data: {
      entity_id: input.applicationId,
      ...(input.jobId ? { job_id: input.jobId } : {}),
      ...(input.companyId ? { company_id: input.companyId } : {}),
      status: rejected ? 'rejected' : 'submitted',
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Menyusun payload notifikasi in-app perubahan status lamaran
 * (FR-LAM-14, TRD-06 §5.5, TRD-14 §2).
 */
export function buildApplicationStatusChangedInAppNotification(
  input: ApplicationStatusChangedNotificationInput,
): NotifyInAppInput {
  const jobTitle = input.jobTitle.trim() || 'Lowongan';
  const seekerName = input.seekerName?.trim() || 'Pengguna';
  const companyName = input.companyName?.trim();
  const newStatus = input.newStatus.trim().toLowerCase();
  const previousStatus = input.previousStatus?.trim().toLowerCase();
  const note = input.note?.trim();
  const context = companyName ? `${jobTitle} di ${companyName}` : jobTitle;
  const newLabel = statusLabel(input.newStatus);
  const previousLabel = previousStatus ? statusLabel(previousStatus) : undefined;

  const title = sanitizeNotificationTitle(`Pembaruan Status Lamaran: ${newLabel} — ${jobTitle}`);
  const statusSentence = previousLabel
    ? `Status lamaran Anda untuk posisi ${context} berubah dari ${previousLabel} menjadi ${newLabel}.`
    : `Status lamaran Anda untuk posisi ${context} saat ini: ${newLabel}.`;
  const body = `Halo ${seekerName}, ada pembaruan status lamaran Anda. ${statusSentence}${note ? ` Catatan: ${note}` : ''} Buka akun Bridge Anda untuk melihat detail terbaru.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.APPLICATION_STATUS_CHANGED,
    title,
    body,
    data: {
      entity_id: input.applicationId,
      ...(input.jobId ? { job_id: input.jobId } : {}),
      ...(previousStatus ? { status_from: previousStatus } : {}),
      status_to: newStatus,
      status: newStatus,
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Menyusun payload notifikasi in-app hasil verifikasi perusahaan
 * (FR-PRF-11, TRD-02 §5.4, TRD-14 §2).
 */
export function buildCompanyVerificationDecidedInAppNotification(
  input: CompanyVerificationNotificationInput,
): NotifyInAppInput {
  if (input.status !== 'verified' && input.status !== 'rejected') {
    throw new RangeError("Status verifikasi harus 'verified' atau 'rejected'");
  }

  const companyName = input.companyName.trim() || 'Perusahaan';
  const reason = input.reason?.trim();
  const verified = input.status === 'verified';

  const title = sanitizeNotificationTitle(
    verified
      ? `Verifikasi Perusahaan ${companyName} Disetujui`
      : `Verifikasi Perusahaan ${companyName} Ditolak`,
  );
  const body = verified
    ? `Selamat! Pengajuan verifikasi untuk perusahaan ${companyName} telah disetujui. Anda kini dapat mempublikasikan lowongan di Bridge.`
    : `Mohon maaf, pengajuan verifikasi untuk perusahaan ${companyName} belum dapat disetujui.${reason ? ` Alasan: ${reason}` : ''} Silakan perbaiki data perusahaan Anda dan ajukan verifikasi ulang.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.COMPANY_VERIFICATION_DECIDED,
    title,
    body,
    data: {
      entity_id: input.companyId,
      status: input.status,
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Port notifikasi (TRD-14 §4): `notifyInApp` menyimpan notifikasi in-app
 * secara sinkron, `sendEmail` mengirim email transaksional non-blocking.
 */
export interface NotificationPort {
  notifyInApp(input: NotifyInAppInput): Promise<NotifyInAppResult>;
  sendEmail(input: SendEmailInput): Promise<SendEmailResult>;
}
