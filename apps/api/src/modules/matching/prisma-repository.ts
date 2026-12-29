import type { Prisma } from '@bridge/database';
import type { DatabaseClient } from '@bridge/database';
import type {
  EligibleCandidateRecord,
  MandatoryStatus,
  MatchCandidateEligibilityRecord,
  MatchingRepository,
  MatchJobStatus,
  MatchJobSummary,
  MatchResultWriteData,
  MissingInfoItem,
  PersistedMatchResult,
} from '@bridge/core/matching';

interface PrismaCriterionScoreShape {
  id: string;
  matchResultId: string;
  criterionId: string;
  score: { toString(): string } | number | null;
  reason: string;
  evidence: string | null;
}

interface PrismaMatchResultShape {
  id: string;
  jobId: string;
  seekerId: string;
  totalScore: { toString(): string } | number;
  coverage: { toString(): string } | number;
  mandatoryStatus: string;
  summary: string | null;
  missingInfo: unknown;
  modelVersion: string;
  computedAt: Date;
  criteriaScores: PrismaCriterionScoreShape[];
}

function toMissingInfo(value: unknown): MissingInfoItem[] {
  if (!Array.isArray(value)) return [];
  const items: MissingInfoItem[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    if (
      typeof record.criterion_id === 'string' &&
      typeof record.description === 'string' &&
      typeof record.reason === 'string'
    ) {
      items.push({
        criterion_id: record.criterion_id,
        description: record.description,
        reason: record.reason,
      });
    }
  }
  return items;
}

function toPersistedMatchResult(row: PrismaMatchResultShape): PersistedMatchResult {
  return {
    id: row.id,
    jobId: row.jobId,
    seekerId: row.seekerId,
    totalScore: Number(row.totalScore),
    coverage: Number(row.coverage),
    mandatoryStatus: row.mandatoryStatus as MandatoryStatus,
    summary: row.summary,
    missingInfo: toMissingInfo(row.missingInfo),
    modelVersion: row.modelVersion,
    computedAt: row.computedAt,
    criteriaScores: row.criteriaScores.map((score) => ({
      id: score.id,
      matchResultId: score.matchResultId,
      criterionId: score.criterionId,
      score: score.score === null ? null : Number(score.score),
      reason: score.reason,
      evidence: score.evidence,
    })),
  };
}

function toMatchJobSummary(row: { id: string; status: string }): MatchJobSummary {
  return { id: row.id, status: row.status as MatchJobStatus };
}

/**
 * Adapter Prisma untuk port `MatchingRepository` (T-MAT-02 seleksi 5.1 &
 * T-MAT-06 persistensi 5.3). Kolom `embedding` tidak pernah diekspos.
 */
export function createPrismaMatchingRepository(
  getPrisma: () => DatabaseClient,
): MatchingRepository {
  return {
    async findJobById(jobId: string): Promise<MatchJobSummary | null> {
      const job = await getPrisma().job.findUnique({
        where: { id: jobId },
        select: { id: true, status: true },
      });
      return job ? toMatchJobSummary(job) : null;
    },

    async listOpenJobs(): Promise<MatchJobSummary[]> {
      const jobs = await getPrisma().job.findMany({
        where: { status: 'open' },
        select: { id: true, status: true },
        orderBy: { id: 'asc' },
      });
      return jobs.map(toMatchJobSummary);
    },

    async findCandidateEligibility(
      seekerId: string,
    ): Promise<MatchCandidateEligibilityRecord | null> {
      const profile = await getPrisma().seekerProfile.findUnique({
        where: { id: seekerId },
        select: {
          id: true,
          isSearchable: true,
          cvs: {
            where: { parseStatus: 'success', deletedAt: null },
            select: { id: true },
            take: 1,
          },
          applications: {
            select: { jobId: true },
          },
        },
      });
      if (!profile) return null;

      return {
        seekerId: profile.id,
        isSearchable: profile.isSearchable,
        hasSuccessfulCv: profile.cvs.length > 0,
        appliedJobIds: [...new Set(profile.applications.map((item) => item.jobId))],
      };
    },

    async listEligibleCandidates(jobId: string): Promise<EligibleCandidateRecord[]> {
      const profiles = await getPrisma().seekerProfile.findMany({
        where: {
          OR: [
            { applications: { some: { jobId } } },
            {
              isSearchable: true,
              cvs: {
                some: { parseStatus: 'success', deletedAt: null },
              },
            },
          ],
        },
        select: {
          id: true,
          isSearchable: true,
          cvs: {
            where: { parseStatus: 'success', deletedAt: null },
            select: { id: true },
            take: 1,
          },
          applications: {
            where: { jobId },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: { id: 'asc' },
      });

      return profiles.map((profile) => ({
        seekerId: profile.id,
        isApplicant: profile.applications.length > 0,
        isSearchable: profile.isSearchable,
        hasSuccessfulCv: profile.cvs.length > 0,
      }));
    },

    async upsertMatchResult(input: MatchResultWriteData): Promise<PersistedMatchResult> {
      return getPrisma().$transaction(async (tx) => {
        const result = await tx.matchResult.upsert({
          where: {
            jobId_seekerId: { jobId: input.jobId, seekerId: input.seekerId },
          },
          create: {
            jobId: input.jobId,
            seekerId: input.seekerId,
            totalScore: input.totalScore,
            coverage: input.coverage,
            mandatoryStatus: input.mandatoryStatus,
            summary: input.summary,
            missingInfo: input.missingInfo as unknown as Prisma.InputJsonValue,
            modelVersion: input.modelVersion,
            computedAt: input.computedAt,
          },
          update: {
            totalScore: input.totalScore,
            coverage: input.coverage,
            mandatoryStatus: input.mandatoryStatus,
            summary: input.summary,
            missingInfo: input.missingInfo as unknown as Prisma.InputJsonValue,
            modelVersion: input.modelVersion,
            computedAt: input.computedAt,
          },
          select: { id: true },
        });

        for (const score of input.criteriaScores) {
          await tx.matchCriterionScore.upsert({
            where: {
              matchResultId_criterionId: {
                matchResultId: result.id,
                criterionId: score.criterionId,
              },
            },
            create: {
              matchResultId: result.id,
              criterionId: score.criterionId,
              score: score.score,
              reason: score.reason,
              evidence: score.evidence,
            },
            update: {
              score: score.score,
              reason: score.reason,
              evidence: score.evidence,
            },
          });
        }

        // Hapus rincian indikator yang sudah tidak ada pada lowongan (re-match).
        const criterionIds = input.criteriaScores.map((score) => score.criterionId);
        await tx.matchCriterionScore.deleteMany({
          where: {
            matchResultId: result.id,
            ...(criterionIds.length > 0
              ? { criterionId: { notIn: criterionIds } }
              : {}),
          },
        });

        // Pasangan sudah berhasil dinilai → baris kegagalan lama dihapus.
        await tx.matchFailure.deleteMany({
          where: { jobId: input.jobId, seekerId: input.seekerId },
        });

        const full = await tx.matchResult.findUniqueOrThrow({
          where: { id: result.id },
          include: { criteriaScores: true },
        });
        return toPersistedMatchResult(full as PrismaMatchResultShape);
      });
    },
  };
}
