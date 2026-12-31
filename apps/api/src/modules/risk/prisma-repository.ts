import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  RiskAssessmentRecord,
  RiskClarificationRecord,
  RiskJobRecord,
  RiskLevel,
  RiskRepository,
  RiskSignal,
} from '@bridge/core/risk';

const assessmentSelect = {
  id: true,
  jobId: true,
  riskScore: true,
  riskLevel: true,
  signals: true,
  computedAt: true,
} satisfies Prisma.JobRiskAssessmentSelect;

type AssessmentRow = Prisma.JobRiskAssessmentGetPayload<{
  select: typeof assessmentSelect;
}>;

const clarificationSelect = {
  id: true,
  jobId: true,
  companyId: true,
  message: true,
  createdAt: true,
} satisfies Prisma.RiskClarificationSelect;

type ClarificationRow = Prisma.RiskClarificationGetPayload<{
  select: typeof clarificationSelect;
}>;

function toClarificationRecord(row: ClarificationRow): RiskClarificationRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    companyId: row.companyId,
    message: row.message,
    createdAt: row.createdAt,
  };
}

function toAssessmentRecord(
  row: AssessmentRow,
  clarification: RiskClarificationRecord | null,
): RiskAssessmentRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    riskScore: row.riskScore === null ? null : Number(row.riskScore),
    riskLevel: row.riskLevel as RiskLevel,
    signals: Array.isArray(row.signals) ? (row.signals as unknown as RiskSignal[]) : [],
    computedAt: row.computedAt,
    clarification,
  };
}

/**
 * Adapter Prisma API risiko (TRD-10): membaca assessment terbaru per lowongan
 * beserta klarifikasi terbaru, dan menyimpan klarifikasi perusahaan.
 * Riwayat assessment tetap utuh (satu baris baru per computed_at).
 */
export function createPrismaRiskRepository(
  getPrisma: () => DatabaseClient,
): RiskRepository {
  return {
    async findJobForRisk(jobId: string): Promise<RiskJobRecord | null> {
      const row = await getPrisma().job.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          status: true,
          companyId: true,
          company: { select: { ownerUserId: true } },
        },
      });
      return row
        ? {
            id: row.id,
            status: row.status,
            companyId: row.companyId,
            companyOwnerUserId: row.company.ownerUserId,
          }
        : null;
    },

    async findLatestAssessmentForJob(jobId: string): Promise<RiskAssessmentRecord | null> {
      const prisma = getPrisma();
      const [row, clarificationRow] = await Promise.all([
        prisma.jobRiskAssessment.findFirst({
          where: { jobId },
          orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
          select: assessmentSelect,
        }),
        prisma.riskClarification.findFirst({
          where: { jobId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: clarificationSelect,
        }),
      ]);
      if (!row) return null;
      return toAssessmentRecord(
        row,
        clarificationRow ? toClarificationRecord(clarificationRow) : null,
      );
    },

    async listLatestAssessments(input): Promise<{
      data: RiskAssessmentRecord[];
      total: number;
    }> {
      const prisma = getPrisma();
      const rows = await prisma.jobRiskAssessment.findMany({
        orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
        select: assessmentSelect,
      });

      const latestByJob = new Map<string, AssessmentRow>();
      for (const row of rows) {
        if (!latestByJob.has(row.jobId)) latestByJob.set(row.jobId, row);
      }

      const filtered = [...latestByJob.values()]
        .filter((row) => !input.level || row.riskLevel === input.level)
        .sort(
          (a, b) =>
            b.computedAt.getTime() - a.computedAt.getTime() || b.id.localeCompare(a.id),
        );

      const total = filtered.length;
      const start = (input.page - 1) * input.limit;
      const pageRows = filtered.slice(start, start + input.limit);
      const jobIds = pageRows.map((row) => row.jobId);

      const clarificationRows =
        jobIds.length > 0
          ? await prisma.riskClarification.findMany({
              where: { jobId: { in: jobIds } },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: clarificationSelect,
            })
          : [];

      const clarificationByJob = new Map<string, RiskClarificationRecord>();
      for (const row of clarificationRows) {
        if (!clarificationByJob.has(row.jobId)) {
          clarificationByJob.set(row.jobId, toClarificationRecord(row));
        }
      }

      return {
        data: pageRows.map((row) =>
          toAssessmentRecord(row, clarificationByJob.get(row.jobId) ?? null),
        ),
        total,
      };
    },

    async createClarification(input): Promise<RiskClarificationRecord> {
      const row = await getPrisma().riskClarification.create({
        data: {
          jobId: input.jobId,
          companyId: input.companyId,
          message: input.message,
          createdAt: input.createdAt,
        },
        select: clarificationSelect,
      });
      return toClarificationRecord(row);
    },
  };
}
