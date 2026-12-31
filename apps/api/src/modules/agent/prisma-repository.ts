import { Prisma, type DatabaseClient } from '@bridge/database';
import { AppError } from '@bridge/shared';
import type {
  AgentActionRecord,
  AgentActionState,
  AgentActionWithRun,
  AgentRepository,
  AgentRiskClass,
  AgentRunRecord,
  AgentRunStatus,
} from '@bridge/core/agent';

const runSelect = {
  id: true,
  userId: true,
  purpose: true,
  status: true,
  modelVersion: true,
  startedAt: true,
  finishedAt: true,
} satisfies Prisma.AgentRunSelect;

type RunRow = Prisma.AgentRunGetPayload<{ select: typeof runSelect }>;

const actionSelect = {
  id: true,
  runId: true,
  toolName: true,
  riskClass: true,
  arguments: true,
  state: true,
  result: true,
  decidedBy: true,
  decidedAt: true,
  expiresAt: true,
  createdAt: true,
} satisfies Prisma.AgentActionSelect;

type ActionRow = Prisma.AgentActionGetPayload<{ select: typeof actionSelect }>;

const actionWithRunSelect = {
  ...actionSelect,
  run: {
    select: {
      id: true,
      userId: true,
      purpose: true,
    },
  },
} satisfies Prisma.AgentActionSelect;

type ActionWithRunRow = Prisma.AgentActionGetPayload<{
  select: typeof actionWithRunSelect;
}>;

function prismaErrorCode(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

function toRunRecord(row: RunRow): AgentRunRecord {
  return {
    id: row.id,
    userId: row.userId,
    purpose: row.purpose,
    status: row.status as AgentRunStatus,
    modelVersion: row.modelVersion,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

function toObjectJson(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function toJsonInput(
  value: Record<string, unknown> | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.DbNull;
  return value as Prisma.InputJsonValue;
}

function toActionRecord(row: ActionRow): AgentActionRecord {
  return {
    id: row.id,
    runId: row.runId,
    toolName: row.toolName,
    riskClass: row.riskClass as AgentRiskClass,
    arguments: toObjectJson(row.arguments) ?? {},
    state: row.state as AgentActionState,
    result: toObjectJson(row.result),
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  };
}

function toActionWithRun(row: ActionWithRunRow): AgentActionWithRun {
  return {
    ...toActionRecord(row),
    run: {
      id: row.run.id,
      userId: row.run.userId,
      purpose: row.run.purpose,
    },
  };
}

/**
 * Adapter Prisma modul Agent (TRD-12): agent_runs & agent_actions.
 * Transisi state penting memakai updateMany bersyarat agar atomik.
 */
export function createPrismaAgentRepository(
  getPrisma: () => DatabaseClient,
): AgentRepository {
  return {
    async createRun(input): Promise<AgentRunRecord> {
      const row = await getPrisma().agentRun.create({
        data: {
          userId: input.userId,
          purpose: input.purpose,
          status: input.status ?? 'RUNNING',
          modelVersion: input.modelVersion,
          startedAt: input.startedAt,
        },
        select: runSelect,
      });
      return toRunRecord(row);
    },

    async updateRun(id, input): Promise<AgentRunRecord> {
      try {
        const row = await getPrisma().agentRun.update({
          where: { id },
          data: {
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.modelVersion !== undefined ? { modelVersion: input.modelVersion } : {}),
            ...(input.finishedAt !== undefined ? { finishedAt: input.finishedAt } : {}),
          },
          select: runSelect,
        });
        return toRunRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Run agen tidak ditemukan');
        }
        throw error;
      }
    },

    async createAction(input): Promise<AgentActionRecord> {
      const row = await getPrisma().agentAction.create({
        data: {
          runId: input.runId,
          toolName: input.toolName,
          riskClass: input.riskClass,
          arguments: input.arguments as Prisma.InputJsonValue,
          state: input.state,
          ...(input.result !== undefined ? { result: toJsonInput(input.result) } : {}),
          ...(input.decidedBy !== undefined ? { decidedBy: input.decidedBy } : {}),
          ...(input.decidedAt !== undefined ? { decidedAt: input.decidedAt } : {}),
          ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
          ...(input.createdAt !== undefined ? { createdAt: input.createdAt } : {}),
        },
        select: actionSelect,
      });
      return toActionRecord(row);
    },

    async findActionById(id: string): Promise<AgentActionWithRun | null> {
      const row = await getPrisma().agentAction.findUnique({
        where: { id },
        select: actionWithRunSelect,
      });
      return row ? toActionWithRun(row) : null;
    },

    async listActions(input): Promise<{ data: AgentActionWithRun[]; total: number }> {
      const prisma = getPrisma();
      const where: Prisma.AgentActionWhereInput = {
        ...(input.userId ? { run: { userId: input.userId } } : {}),
        ...(input.state ? { state: input.state } : {}),
        ...(input.runId ? { runId: input.runId } : {}),
      };
      const skip = (input.page - 1) * input.limit;
      const [rows, total] = await Promise.all([
        prisma.agentAction.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: input.limit,
          select: actionWithRunSelect,
        }),
        prisma.agentAction.count({ where }),
      ]);
      return { data: rows.map(toActionWithRun), total };
    },

    async updateActionState(id, input): Promise<AgentActionRecord> {
      try {
        const row = await getPrisma().agentAction.update({
          where: { id },
          data: {
            state: input.state,
            ...(input.result !== undefined ? { result: toJsonInput(input.result) } : {}),
          },
          select: actionSelect,
        });
        return toActionRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Aksi agen tidak ditemukan');
        }
        throw error;
      }
    },

    async decideAction(id, input): Promise<boolean> {
      const result = await getPrisma().agentAction.updateMany({
        where: { id, state: input.fromState },
        data: {
          state: input.toState,
          decidedBy: input.decidedBy,
          decidedAt: input.decidedAt,
          ...(input.result !== undefined ? { result: toJsonInput(input.result) } : {}),
        },
      });
      return result.count === 1;
    },

    async revertApprovedAction(id: string, userId: string): Promise<void> {
      await getPrisma().agentAction.updateMany({
        where: { id, state: 'APPROVED', decidedBy: userId },
        data: {
          state: 'PENDING_APPROVAL',
          decidedBy: null,
          decidedAt: null,
        },
      });
    },

    async expirePendingActions(now: Date): Promise<number> {
      const result = await getPrisma().agentAction.updateMany({
        where: {
          state: 'PENDING_APPROVAL',
          expiresAt: { lt: now },
        },
        data: { state: 'EXPIRED' },
      });
      return result.count;
    },
  };
}
