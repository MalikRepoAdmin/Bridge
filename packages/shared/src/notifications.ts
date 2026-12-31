export const EMAIL_TEMPLATES = [
  'registration_confirmation',
  'password_reset',
  'password_reset_confirmation',
  'company_verification',
  'application_submitted',
  'application_status_changed',
  'evidence_request',
  'account_deletion',
  'admin_job_closed',
] as const;

export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export type EmailDeliveryStatus = 'pending' | 'sent' | 'failed';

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
  /** True bila pengiriman dilewati karena idempotencyKey sudah diproses dalam jendela dedupe. */
  deduplicated?: boolean;
}

/** Pesan email yang sudah dirender dan siap dikirim worker/penyedia email. */
export interface EmailMessagePayload {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  type: string;
  template?: EmailTemplate;
}

/**
 * Payload job antrean pengiriman email (`bridge-email`, TRD-14 §4).
 * `notificationId` hanya terisi bila baris `notifications` dipersist (mis. ada `userId`).
 */
export interface EmailDeliveryJobPayload {
  /** ID referensi untuk log terstruktur. */
  id: string;
  notificationId: string | null;
  userId?: string;
  type: string;
  template?: EmailTemplate;
  requestId?: string;
  message: EmailMessagePayload;
}

/** Port outbox pengiriman email asinkron (diimplementasikan adapter antrean `@bridge/queue`). */
export interface EmailDeliveryOutbox {
  enqueue(payload: EmailDeliveryJobPayload): Promise<{ jobId: string }>;
}

const NON_RETRYABLE_NOTIFICATION_CODES = new Set([
  'INVALID_NOTIFICATION_CONFIG',
  'INVALID_EMAIL_INPUT',
  'INVALID_IN_APP_INPUT',
  'UNKNOWN_EMAIL_TEMPLATE',
  'INVALID_TEMPLATE_PARAM',
  'EMAIL_NOT_CONFIGURED',
]);

/**
 * Menentukan apakah galat pengiriman email layak di-retry oleh outbox worker:
 * - `EmailDeliveryError` membawa flag `retryable` (5xx/429/network/timeout = true, 4xx = false),
 * - galat konfigurasi/validasi (`NotificationConfigError`, `NotificationValidationError`,
 *   `EMAIL_NOT_CONFIGURED`) tidak di-retry,
 * - galat lain dianggap sementara.
 */
export function isRetryableEmailError(error: unknown): boolean {
  if (error === null || error === undefined || typeof error !== 'object') {
    return true;
  }

  const candidate = error as { retryable?: unknown; code?: unknown; name?: unknown };
  if (typeof candidate.retryable === 'boolean') {
    return candidate.retryable;
  }

  if (
    candidate.name === 'NotificationValidationError' ||
    candidate.name === 'NotificationConfigError'
  ) {
    return false;
  }

  if (
    typeof candidate.code === 'string' &&
    NON_RETRYABLE_NOTIFICATION_CODES.has(candidate.code)
  ) {
    return false;
  }

  return true;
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

export interface ClaimEvidenceRequestedNotificationInput {
  userId: string;
  evidenceRequestId: string;
  claimId?: string;
  requestId?: string;
}

export interface AccountDeletionConfirmedNotificationInput {
  userId: string;
  name?: string;
  requestId?: string;
}

export interface AgentActionPendingApprovalNotificationInput {
  userId: string;
  actionId: string;
  runId?: string;
  toolName: string;
  riskClass?: string;
  expiresAt?: string;
  requestId?: string;
}

export interface AdminUserDisabledNotificationInput {
  userId: string;
  reason?: string;
  requestId?: string;
}

export interface AdminJobClosedNotificationInput {
  userId: string;
  jobId: string;
  jobTitle: string;
  reason?: string;
  audience?: 'company' | 'applicant';
  recipientEmail?: string;
  recipientName?: string;
  companyName?: string;
  dashboardUrl?: string;
  idempotencyKey?: string;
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
 * Menyusun payload notifikasi in-app untuk pencari kerja setelah permintaan
 * bukti referensi disetujui dan dikirim (FR-CLM-04, TRD-14 §2). Metadata
 * `data` hanya memuat ID dan status tanpa PII.
 */
export function buildClaimEvidenceRequestedInAppNotification(
  input: ClaimEvidenceRequestedNotificationInput,
): NotifyInAppInput {
  const title = sanitizeNotificationTitle('Permintaan Bukti Referensi Dikirim');
  const body =
    'Permintaan konfirmasi untuk klaim CV Anda telah disetujui dan sedang dikirim ke referensi. Pantau status klaim pada akun Bridge Anda.';

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.CLAIM_EVIDENCE_REQUESTED,
    title,
    body,
    data: {
      entity_id: input.evidenceRequestId,
      ...(input.claimId ? { claim_id: input.claimId } : {}),
      status: 'sent',
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Menyusun payload notifikasi in-app konfirmasi penghapusan akun
 * (FR-AUT-15, TRD-14 §2).
 */
export function buildAccountDeletionConfirmedInAppNotification(
  input: AccountDeletionConfirmedNotificationInput,
): NotifyInAppInput {
  const name = input.name?.trim() || 'Pengguna';
  const title = sanitizeNotificationTitle('Akun Bridge Berhasil Dihapus');
  const body = `Halo ${name}, akun Bridge Anda telah berhasil dihapus. Anda tidak akan menerima notifikasi terkait akun ini lagi.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.ACCOUNT_DELETION_CONFIRMED,
    title,
    body,
    data: {
      entity_id: input.userId,
      status: 'deleted',
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Menyusun payload notifikasi in-app aksi agen sensitive yang menunggu
 * persetujuan pemilik tindakan (FR-AGT-04, TRD-12 §5.1, TRD-14 §2).
 * Metadata `data` hanya memuat ID/status tanpa PII.
 */
export function buildAgentActionPendingApprovalInAppNotification(
  input: AgentActionPendingApprovalNotificationInput,
): NotifyInAppInput {
  const toolName = input.toolName.trim() || 'aksi agen';
  const title = sanitizeNotificationTitle('Aksi Agen Menunggu Persetujuan');
  const body = `Agen mengusulkan aksi "${toolName}" yang memerlukan persetujuan Anda sebelum dijalankan. Buka Bridge untuk meninjau detail dan menyetujui atau menolak aksi ini.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.AGENT_ACTION_PENDING_APPROVAL,
    title,
    body,
    data: {
      entity_id: input.actionId,
      ...(input.runId ? { run_id: input.runId } : {}),
      tool_name: toolName,
      ...(input.riskClass ? { risk_class: input.riskClass } : {}),
      status: 'PENDING_APPROVAL',
      ...(input.expiresAt ? { expires_at: input.expiresAt } : {}),
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Menyusun notifikasi in-app penonaktifan akun oleh admin (T-ADM-02, TRD-09 §3.1).
 */
export function buildAdminUserDisabledInAppNotification(
  input: AdminUserDisabledNotificationInput,
): NotifyInAppInput {
  const reason = input.reason?.trim();
  const title = sanitizeNotificationTitle('Akun Anda Dinonaktifkan');
  const body = `Halo, akun Bridge Anda telah dinonaktifkan oleh administrator.${reason ? ` Alasan: ${reason}` : ''} Hubungi dukungan Bridge bila Anda memerlukan bantuan.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.ADMIN_USER_DISABLED,
    title,
    body,
    data: {
      entity_id: input.userId,
      status: 'disabled',
    },
    ...(input.requestId ? { requestId: input.requestId } : {}),
  };
}

/**
 * Menyusun notifikasi in-app penutupan lowongan oleh admin (T-ADM-03, TRD-09 §3.2).
 */
export function buildAdminJobClosedInAppNotification(
  input: AdminJobClosedNotificationInput,
): NotifyInAppInput {
  const jobTitle = input.jobTitle.trim() || 'Lowongan';
  const reason = input.reason?.trim();
  const isApplicant = input.audience === 'applicant';
  const title = sanitizeNotificationTitle(
    isApplicant ? `Lowongan Dilamar Ditutup — ${jobTitle}` : `Lowongan Ditutup — ${jobTitle}`,
  );
  const body = isApplicant
    ? `Lowongan ${jobTitle} yang Anda lamar telah ditutup oleh administrator.${reason ? ` Alasan: ${reason}` : ''} Status lamaran Anda tidak diubah otomatis; pantau akun Bridge Anda untuk informasi lanjutan.`
    : `Lowongan ${jobTitle} telah ditutup oleh administrator.${reason ? ` Alasan: ${reason}` : ''} Lowongan tidak lagi menerima lamaran baru.`;

  return {
    userId: input.userId,
    type: IN_APP_NOTIFICATION_TYPES.ADMIN_JOB_CLOSED,
    title,
    body,
    data: {
      entity_id: input.jobId,
      job_id: input.jobId,
      status: 'closed',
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
