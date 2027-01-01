import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import type { AdminUsersQuery } from './schemas.js';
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

export interface AdminUserListRecord {
  id: string;
  email: string;
  fullName: string;
  role: 'seeker' | 'employer';
  status: 'active' | 'disabled';
  disabledReason: string | null;
  reportsCount: number;
  lastActivitySummary: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminUserListItemResponse {
  id: string;
  email: string;
  full_name: string;
  role: 'seeker' | 'employer';
  status: 'active' | 'disabled';
  disabled_reason: string | null;
  reports_count: number;
  last_activity_summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminUserListResponse {
  data: AdminUserListItemResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface AdminUserRepository {
  findUserById(id: string): Promise<AdminUserRecord | null>;
  /** Set disabled_at dan cabut seluruh refresh token aktif. */
  disableUser(id: string, disabledAt: Date, reason?: string): Promise<AdminUserRecord | null>;
  enableUser(id: string): Promise<AdminUserRecord | null>;
  listUsers(
    query: AdminUsersQuery,
  ): Promise<{ data: AdminUserListRecord[]; total: number }>;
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
  listUsers(query: AdminUsersQuery): Promise<AdminUserListResponse>;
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

function toAdminUserListItemResponse(user: AdminUserListRecord): AdminUserListItemResponse {
  return {
    id: user.id,
    email: user.email,
    full_name: user.fullName,
    role: user.role,
    status: user.status,
    disabled_reason: user.disabledReason,
    reports_count: user.reportsCount,
    last_activity_summary: user.lastActivitySummary,
    created_at: user.createdAt.toISOString(),
    updated_at: user.updatedAt.toISOString(),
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
    async listUsers(query) {
      const result = await repository.listUsers(query);
      return {
        data: result.data.map(toAdminUserListItemResponse),
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    },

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

      const updated = await repository.disableUser(targetUserId, now(), reason);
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
