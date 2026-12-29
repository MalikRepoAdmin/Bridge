import type {
  AuditEntryInput,
  AuditLogListResponse,
  AuditLogQueryFilters,
  AuditLogQueryRepository,
  AuditLogQueryService,
  AuditLogRecord,
  AuditLogResponse,
  AuditRecorder,
  AuditRepository,
} from './types.js';
import type { ListAuditLogsQuery } from './schemas.js';
import { validateAuditEntryInput } from './validation.js';

/**
 * Layanan audit core: selalu menyediakan `record()` (append-only). Bila
 * repository juga mengimplementasikan `AuditLogQueryRepository`, `list()`
 * ikut tersedia untuk tampilan log admin (FR-ANA-05, hanya baca).
 */
export interface AuditService extends AuditRecorder {
  list?: (query: ListAuditLogsQuery) => Promise<AuditLogListResponse>;
}

function toAuditLogResponse(record: AuditLogRecord): AuditLogResponse {
  return {
    id: record.id,
    user_id: record.userId,
    action: record.action,
    entity: record.entity,
    entity_id: record.entityId,
    metadata: record.metadata,
    created_at: record.createdAt.toISOString(),
  };
}

/**
 * Membuat layanan baca log audit dengan filter, paginasi, dan urutan
 * `created_at DESC` (TRD-08 §5.3). Tidak pernah menulis/mengubah baris
 * `audit_logs` (FR-ANA-07).
 */
export function createAuditLogQueryService(
  repository: AuditLogQueryRepository,
): AuditLogQueryService {
  return {
    async list(query: ListAuditLogsQuery): Promise<AuditLogListResponse> {
      const filters: AuditLogQueryFilters = {
        ...(query.user_id ? { userId: query.user_id } : {}),
        ...(query.action ? { action: query.action } : {}),
        ...(query.entity ? { entity: query.entity } : {}),
        ...(query.entity_id ? { entityId: query.entity_id } : {}),
        ...(query.from ? { from: query.from } : {}),
        ...(query.to ? { to: query.to } : {}),
        page: query.page,
        limit: query.limit,
      };
      const result = await repository.list(filters);
      return {
        data: result.data.map(toAuditLogResponse),
        meta: {
          page: query.page,
          limit: query.limit,
          total: result.total,
        },
      };
    },
  };
}

/**
 * Membuat layanan audit core yang memvalidasi input, menyaring metadata sensitif,
 * dan menulis entri append-only melalui port `AuditRepository`.
 *
 * Kegagalan validasi maupun penulisan repository diteruskan ke pemanggil agar
 * tidak gagal diam-diam (TRD-08 §3.1).
 */
export function createAuditService(
  repository: AuditRepository | (AuditRepository & AuditLogQueryRepository),
): AuditService {
  const service: AuditService = {
    async record(input: AuditEntryInput): Promise<AuditLogRecord> {
      const normalized = validateAuditEntryInput(input);
      return repository.create(normalized);
    },
  };

  if (typeof (repository as Partial<AuditLogQueryRepository>).list === 'function') {
    const queryService = createAuditLogQueryService(
      repository as AuditLogQueryRepository,
    );
    service.list = (query) => queryService.list(query);
  }

  return service;
}
