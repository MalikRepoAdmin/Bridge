import { randomUUID } from 'node:crypto';
import {
  AppError,
  buildAccountDeletionConfirmedInAppNotification,
  buildAdminJobClosedInAppNotification,
  type FileStorage,
  type NotificationPort,
} from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import { verifyPassword } from './passwords.js';
import type { UserRecord } from './types.js';

export interface AccountUserRecord extends UserRecord {
  consentAt?: Date;
  createdAt?: Date;
}

export interface AccountProfileExport {
  id: string;
  user_id: string;
  full_name: string;
  phone: string | null;
  location: string | null;
  preferred_job_type: string | null;
  expected_salary: number | null;
  headline: string | null;
  is_searchable: boolean;
  created_at: string;
}

export interface AccountCompanyExport {
  id: string;
  owner_user_id: string;
  name: string;
  industry: string | null;
  location: string | null;
  description: string | null;
  verification_status: string;
  created_at: string;
}

export interface AccountEducationExport {
  id: string;
  institution: string;
  degree: string;
  major: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface AccountExperienceExport {
  id: string;
  company_name: string;
  position: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
}

export interface AccountCertificationExport {
  id: string;
  name: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
}

export interface AccountSkillExport {
  skill_id: string;
  name: string;
  level: number | null;
  years: number | null;
}

export interface AccountCvExport {
  id: string;
  source: string;
  parse_status: string;
  parsed_data: unknown;
  created_at: string;
}

export interface AccountApplicationHistoryExport {
  id: string;
  status: string;
  note: string | null;
  changed_at: string;
}

export interface AccountApplicationExport {
  id: string;
  job_id: string;
  job_title: string | null;
  company_name: string | null;
  cv_id: string;
  cover_letter: string | null;
  status: string;
  applied_at: string;
  history: AccountApplicationHistoryExport[];
  applicant_name?: string | null;
}

export interface AccountJobExport {
  id: string;
  title: string;
  status: string;
  job_type: string;
  location: string | null;
  is_remote: boolean;
  created_at: string;
  published_at: string | null;
}

export interface AccountDataExport {
  exported_at: string;
  account: {
    id: string;
    email: string;
    role: string;
    consent_at: string;
    created_at: string;
  };
  consent: {
    consent_at: string;
    granted: true;
  };
  profile: AccountProfileExport | null;
  company: AccountCompanyExport | null;
  educations: AccountEducationExport[];
  experiences: AccountExperienceExport[];
  certifications: AccountCertificationExport[];
  skills: AccountSkillExport[];
  cvs: AccountCvExport[];
  applications: AccountApplicationExport[];
  jobs: AccountJobExport[];
}

export interface PurgeAccountInput {
  userId: string;
  now: Date;
  anonymizedEmail: string;
  anonymizedPasswordHash: string;
}

export interface PurgeAccountResult {
  cvFileKeys: string[];
  closedJobNotices?: Array<{ userId: string; jobId: string; jobTitle: string }>;
}

export interface AccountRepository {
  findUserById(id: string): Promise<AccountUserRecord | null>;
  findProfileNameByUserId(userId: string): Promise<string | null>;
  /** Menyusun salinan data pribadi tanpa hash sandi/token (TRD-01 §5.5). */
  getExportData(userId: string, exportedAt: Date): Promise<AccountDataExport | null>;
  /** Soft-delete + anonimisasi data pribadi, revoke token, dan NULL audit_logs.user_id. */
  purgeUser(input: PurgeAccountInput): Promise<PurgeAccountResult>;
}

export interface AccountLogger {
  warn?(data: Record<string, unknown>, message?: string): void;
}

export interface AccountServiceConfig {
  audit: AuditRecorder;
  storage?: FileStorage;
  notifications?: NotificationPort;
  logger?: AccountLogger;
  now?: () => Date;
  storageDeleteAttempts?: number;
  storageDeleteRetryDelayMs?: number;
}

export interface DeleteAccountContext {
  requestId?: string;
}

export interface DeleteAccountInput {
  password: string;
}

export interface DeleteAccountResponse {
  message: string;
}

export interface AccountService {
  deleteAccount(
    userId: string,
    input: DeleteAccountInput,
    context?: DeleteAccountContext,
  ): Promise<DeleteAccountResponse>;
  exportData(userId: string): Promise<AccountDataExport>;
}

/**
 * Layanan penghapusan akun dan ekspor data (T-AUT-08, TRD-01 §5.5).
 * - `DELETE /me`: verifikasi konfirmasi, kirim notifikasi, anonimkan data
 *   pribadi, hapus file CV dari storage, cabut refresh token, NULL-kan
 *   `audit_logs.user_id`, set `users.deleted_at`.
 * - `GET /me/data-export`: JSON tanpa hash sandi/token + audit `auth.data_export`.
 */
export function createAccountService(
  repository: AccountRepository,
  config: AccountServiceConfig,
): AccountService {
  const now = config.now ?? (() => new Date());

  async function sendDeletionNotification(
    user: AccountUserRecord,
    displayName: string,
    requestId?: string,
  ): Promise<void> {
    if (!config.notifications) return;

    try {
      await config.notifications.sendEmail({
        to: user.email,
        toName: displayName,
        template: 'account_deletion',
        params: { name: displayName },
        userId: user.id,
        type: 'auth.account_deletion',
        entityId: user.id,
        idempotencyKey: `auth.account_deletion:${user.id}:${user.email}`,
        ...(requestId ? { requestId } : {}),
      });
    } catch {
      // Kegagalan email tidak boleh menggagalkan penghapusan akun.
    }

    try {
      await config.notifications.notifyInApp(
        buildAccountDeletionConfirmedInAppNotification({
          userId: user.id,
          name: displayName,
          ...(requestId ? { requestId } : {}),
        }),
      );
    } catch {
      // Kegagalan notifikasi in-app tidak boleh menggagalkan penghapusan akun.
    }
  }

  return {
    async deleteAccount(userId, input, context = {}) {
      const user = await repository.findUserById(userId);
      if (!user || user.deletedAt !== null) {
        throw AppError.unauthorized('Akun tidak ditemukan atau sudah dihapus');
      }
      if (user.disabledAt !== undefined && user.disabledAt !== null) {
        throw new AppError('ACCOUNT_DISABLED', 'Akun Anda telah dinonaktifkan', {
          status: 403,
        });
      }

      if (typeof input?.password !== 'string' || input.password.length === 0) {
        throw AppError.validation('Validasi input gagal', [
          {
            field: 'password',
            code: 'CONFIRMATION_REQUIRED',
            message: 'Kata sandi konfirmasi wajib diisi',
          },
        ]);
      }
      const valid = await verifyPassword(user.passwordHash, input.password);
      if (!valid) {
        throw AppError.unauthorized('Kata sandi konfirmasi salah');
      }

      const profileName = await repository.findProfileNameByUserId(userId);
      const displayName = profileName?.trim() || 'Pengguna';
      const requestId = context.requestId?.trim() || undefined;

      await sendDeletionNotification(user, displayName, requestId);

      const currentTime = now();
      const anonymizedEmail = `deleted-${user.id}@deleted.bridge.local`;
      const anonymizedPasswordHash = `anon:${randomUUID()}`;

      const { cvFileKeys, closedJobNotices = [] } = await repository.purgeUser({
        userId,
        now: currentTime,
        anonymizedEmail,
        anonymizedPasswordHash,
      });

      let cvFilesDeleted = 0;
      let cvFilesFailed = 0;
      if (config.storage) {
        const attempts = Math.max(1, config.storageDeleteAttempts ?? 3);
        const retryDelayMs = Math.max(0, config.storageDeleteRetryDelayMs ?? 100);
        for (const key of cvFileKeys) {
          let deleted = false;
          for (let attempt = 1; attempt <= attempts; attempt += 1) {
            try {
              await config.storage.delete(key);
              deleted = true;
              break;
            } catch (error) {
              if (attempt === attempts) {
                cvFilesFailed += 1;
                config.logger?.warn?.(
                  {
                    event: 'account_delete_cv_file_failed',
                    user_id: userId,
                    error_name: error instanceof Error ? error.name : 'UnknownError',
                  },
                  'Gagal menghapus berkas CV saat penghapusan akun',
                );
              } else if (retryDelayMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
              }
            }
          }
          if (deleted) cvFilesDeleted += 1;
        }
      }

      for (const notice of closedJobNotices) {
        if (!config.notifications) break;
        try {
          await config.notifications.notifyInApp(
            buildAdminJobClosedInAppNotification({
              userId: notice.userId,
              jobId: notice.jobId,
              jobTitle: notice.jobTitle,
              reason: 'Perusahaan menutup lowongan karena penghapusan akun.',
              audience: 'applicant',
              ...(requestId ? { requestId } : {}),
            }),
          );
        } catch {
          // Kegagalan notifikasi tidak boleh menggagalkan penghapusan akun.
        }
      }

      // audit_logs.user_id sudah di-NULL-kan saat purge; catat event dengan
      // user_id null agar log tetap lestari tanpa PII (AC-17, NFR-PRV-04).
      await config.audit.record({
        userId: null,
        action: AUDIT_ACTIONS.AUTH_ACCOUNT_DELETE,
        entity: 'users',
        entityId: userId,
        metadata: {
          anonymized: true,
          cv_files_deleted: cvFilesDeleted,
          cv_file_delete_failed: cvFilesFailed,
        },
      });

      return {
        message: 'Akun Anda telah dihapus dan data pribadi telah dianonimkan.',
      };
    },

    async exportData(userId) {
      const currentTime = now();
      const data = await repository.getExportData(userId, currentTime);
      if (!data) {
        throw AppError.unauthorized('Akun tidak ditemukan atau sudah dihapus');
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.AUTH_DATA_EXPORT,
        entity: 'users',
        entityId: userId,
        metadata: { format: 'json' },
      });

      return data;
    },
  };
}
