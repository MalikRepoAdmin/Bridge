import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import type { UserRecord } from './types.js';

export interface AdminUserRecord extends UserRecord {
  consentAt?: Date;
  createdAt?: Date;
}

export interface AdminUserResponse {
  id: string;
  email: string;
  role: string;
  consent_at?: string;
  created_at?: string;
  deleted_at: string | null;
  disabled_at: string | null;
}

export interface AdminUserRepository {
  findUserById(id: string): Promise<AdminUserRecord | null>;
  /** Set disabled_at dan cabut seluruh refresh token aktif. */
  disableUser(id: string, disabledAt: Date): Promise<AdminUserRecord | null>;
  enableUser(id: string): Promise<AdminUserRecord | null>;
}

export interface AdminUserNotifier {
  adminUserDisabled(input: {
    userId: string;
    reason: string;
    requestId?: string;
  }): Promise<void>;
}

export interface AdminUserServiceConfig {
  audit: AuditRecorder;
  notifier?: AdminUserNotifier;
  now?: () => Date;
}

export interface AdminUserContext {
  requestId?: string;
}

export interface AdminUserService {
  disableUser(
    adminUserId: string,
    targetUserId: string,
    input: { reason: string },
    context?: AdminUserContext,
  ): Promise<AdminUserResponse>;
  enableUser(adminUserId: string, targetUserId: string): Promise<AdminUserResponse>;
}

function toAdminUserResponse(user: AdminUserRecord): AdminUserResponse {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    ...(user.consentAt ? { consent_at: user.consentAt.toISOString() } : {}),
    ...(user.createdAt ? { created_at: user.createdAt.toISOString() } : {}),
    deleted_at: user.deletedAt ? user.deletedAt.toISOString() : null,
    disabled_at: user.disabledAt ? user.disabledAt.toISOString() : null,
  };
}

/**
 * Aksi admin nonaktifkan/aktifkan akun (T-ADM-02, TRD-09 §3.1).
 * Admin tidak dapat menonaktifkan dirinya sendiri (400).
 */
export function createAdminUserService(
  repository: AdminUserRepository,
  config: AdminUserServiceConfig,
): AdminUserService {
  const now = config.now ?? (() => new Date());

  return {
    async disableUser(adminUserId, targetUserId, input, context = {}) {
      if (adminUserId === targetUserId) {
        throw new AppError('VALIDATION_ERROR', 'Admin tidak dapat menonaktifkan akunnya sendiri', {
          status: 400,
          details: [
            {
              field: 'id',
              code: 'CANNOT_DISABLE_SELF',
              message: 'Admin tidak dapat menonaktifkan akunnya sendiri',
            },
          ],
        });
      }

      const reason = input.reason.trim();
      if (reason.length === 0) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'reason', code: 'too_small', message: 'Alasan wajib diisi' },
        ]);
      }

      const existing = await repository.findUserById(targetUserId);
      if (!existing || existing.deletedAt !== null) {
        throw AppError.notFound('Pengguna tidak ditemukan');
      }
      if (existing.disabledAt !== undefined && existing.disabledAt !== null) {
        throw AppError.conflict('Akun sudah dinonaktifkan');
      }

      const updated = await repository.disableUser(targetUserId, now());
      if (!updated) {
        throw AppError.notFound('Pengguna tidak ditemukan');
      }

      await config.audit.record({
        userId: adminUserId,
        action: AUDIT_ACTIONS.ADMIN_USER_DISABLED,
        entity: 'users',
        entityId: targetUserId,
        metadata: { reason },
      });

      if (config.notifier) {
        try {
          await config.notifier.adminUserDisabled({
            userId: targetUserId,
            reason,
            ...(context.requestId ? { requestId: context.requestId } : {}),
          });
        } catch {
          // Kegagalan notifikasi tidak boleh menggagalkan aksi admin.
        }
      }

      return toAdminUserResponse(updated);
    },

    async enableUser(_adminUserId, targetUserId) {
      const existing = await repository.findUserById(targetUserId);
      if (!existing || existing.deletedAt !== null) {
        throw AppError.notFound('Pengguna tidak ditemukan');
      }

      const updated = await repository.enableUser(targetUserId);
      if (!updated) {
        throw AppError.notFound('Pengguna tidak ditemukan');
      }
      return toAdminUserResponse(updated);
    },
  };
}
