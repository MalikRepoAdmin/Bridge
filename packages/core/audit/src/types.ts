import type { ListAuditLogsQuery } from './schemas.js';

export type AuditMetadata = Record<string, unknown>;

export interface AuditEntryInput {
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: AuditMetadata | null;
}

export interface CreateAuditLogInput {
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: AuditMetadata | null;
}

export interface AuditLogRecord {
  id: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: AuditMetadata | null;
  createdAt: Date;
}

export interface AuditRepository {
  create(input: CreateAuditLogInput): Promise<AuditLogRecord>;
}

export interface AuditRecorder {
  record(input: AuditEntryInput): Promise<AuditLogRecord>;
}

/** Filter baca log audit admin (TRD-08 §5.3). */
export interface AuditLogQueryFilters {
  userId?: string;
  /** Mencocokkan awalan aksi sehingga nilai persis juga cocok. */
  action?: string;
  entity?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
  page: number;
  limit: number;
}

export interface AuditLogQueryResult {
  data: AuditLogRecord[];
  total: number;
}

/**
 * Port baca log audit (hanya SELECT; append-only FR-ANA-07). Dipisah dari
 * `AuditRepository` tulis agar tidak ada operasi update/delete.
 */
export interface AuditLogQueryRepository {
  list(filters: AuditLogQueryFilters): Promise<AuditLogQueryResult>;
}

export interface AuditLogResponse {
  id: string;
  user_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  metadata: AuditMetadata | null;
  created_at: string;
}

export interface AuditLogListResponse {
  data: AuditLogResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface AuditLogQueryService {
  list(query: ListAuditLogsQuery): Promise<AuditLogListResponse>;
}
