import type { DatabaseClient, Prisma } from '@bridge/database';
import type {
  AuditLogRecord,
  AuditMetadata,
  AuditRepository,
  CreateAuditLogInput,
} from '@bridge/core/audit';

interface PrismaAuditLogShape {
  id: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: unknown;
  createdAt: Date;
}

function toAuditMetadata(value: unknown): AuditMetadata | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  return value as AuditMetadata;
}

function toAuditLogRecord(log: PrismaAuditLogShape): AuditLogRecord {
  return {
    id: log.id,
    userId: log.userId ?? null,
    action: log.action,
    entity: log.entity,
    entityId: log.entityId ?? null,
    metadata: toAuditMetadata(log.metadata),
    createdAt: log.createdAt,
  };
}

/**
 * Adapter Prisma untuk port `AuditRepository` milik `packages/core/audit`.
 * Hanya menyediakan INSERT (append-only, FR-ANA-07); tidak ada update/delete.
 * Ditempatkan di `apps/api` sesuai SRS §2.7.4 #3.
 */
export function createPrismaAuditRepository(prisma: DatabaseClient): AuditRepository {
  return {
    async create(input: CreateAuditLogInput): Promise<AuditLogRecord> {
      const data: {
        userId: string | null;
        action: string;
        entity: string;
        entityId: string | null;
        metadata?: Prisma.InputJsonValue;
      } = {
        userId: input.userId,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId,
      };

      if (input.metadata !== null) {
        data.metadata = input.metadata as Prisma.InputJsonValue;
      }

      const created = await prisma.auditLog.create({ data });
      return toAuditLogRecord(created);
    },
  };
}
