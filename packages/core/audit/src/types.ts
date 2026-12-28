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
