import { Prisma } from '@bridge/database';
import type { DatabaseClient } from '@bridge/database';
import type {
  EligibleCandidateRecord,
  MandatoryStatus,
  MatchCandidateEligibilityRecord,
  MatchingRepository,
  MatchJobStatus,
  MatchJobSummary,
  MatchPreselectionInput,
  MatchPreselectionResult,
  MatchingRankingFailureRecord,
  MatchingRankingJobRecord,
  MatchingRankingProfileRecord,
  MatchingRankingRepository,
  MatchingRankingResultRecord,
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

interface PrismaRankingJobShape {
  id: string;
  companyId: string;
  company: {
    name: string;
    verificationStatus: string;
    logoUrl: string | null;
  };
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  isRemote: boolean;
  jobType: string;
  salaryMin: number | null;
  salaryMax: number | null;
  status: string;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  skills: Array<{
    skillId: string;
    isRequired: boolean;
    minLevel: number | null;
    skill: { name: string };
  }>;
  criteria: Array<{
    id: string;
    type: string;
    description: string;
    weight: { toString(): string } | number;
    isMandatory: boolean;
  }>;
}

interface PrismaRankingResultShape {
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
  criteriaScores: Array<{
    criterionId: string;
    score: { toString(): string } | number | null;
    reason: string;
    evidence: string | null;
    criterion?: { description: string; weight: { toString(): string } | number };
  }>;
  seeker?: { fullName: string } | null;
}

const rankingJobInclude = {
  company: { select: { name: true, verificationStatus: true, logoUrl: true } },
  skills: { include: { skill: { select: { name: true } } } },
  criteria: true,
} satisfies Prisma.JobInclude;

const rankingResultInclude = {
  seeker: { select: { fullName: true } },
  criteriaScores: { include: { criterion: true } },
} satisfies Prisma.MatchResultInclude;

function toRankingJob(row: PrismaRankingJobShape): MatchingRankingJobRecord {
  return {
    id: row.id,
    companyId: row.companyId,
    companyName: row.company.name,
    companyVerificationStatus: row.company.verificationStatus,
    companyLogoUrl: row.company.logoUrl ?? null,
    title: row.title,
    responsibilities: row.responsibilities,
    qualifications: row.qualifications,
    location: row.location,
    isRemote: row.isRemote,
    jobType: row.jobType,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    status: row.status,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    skills: row.skills.map((skill) => ({
      skillId: skill.skillId,
      name: skill.skill.name,
      isRequired: skill.isRequired,
      minLevel: skill.minLevel,
    })),
    criteria: row.criteria.map((criterion) => ({
      id: criterion.id,
      type: criterion.type,
      description: criterion.description,
      weight: Number(criterion.weight),
      isMandatory: criterion.isMandatory,
    })),
  };
}

function toRankingResult(row: PrismaRankingResultShape): MatchingRankingResultRecord {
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
    seekerFullName: row.seeker?.fullName ?? null,
    criteriaScores: row.criteriaScores.map((score) => ({
      criterionId: score.criterionId,
      score: score.score === null ? null : Number(score.score),
      reason: score.reason,
      evidence: score.evidence,
      ...(score.criterion
        ? {
            description: score.criterion.description,
            weight: Number(score.criterion.weight),
          }
        : {}),
    })),
  };
}

/**
 * Adapter Prisma untuk port `MatchingRepository` (T-MAT-02 seleksi 5.1 &
 * T-MAT-06 persistensi 5.3). Kolom `embedding` tidak pernah diekspos.
 */
export function createPrismaMatchingRepository(
  getPrisma: () => DatabaseClient,
): MatchingRepository & MatchingRankingRepository {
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

    async preselectCandidates(
      input: MatchPreselectionInput,
    ): Promise<MatchPreselectionResult> {
      const prisma = getPrisma();
      const jobRows = await prisma.$queryRaw<Array<{ embedding: string | null }>>(
        Prisma.sql`
          SELECT "embedding"::text AS embedding
          FROM "jobs"
          WHERE "id" = CAST(${input.jobId} AS uuid)
            AND "status" = 'open'::"JobStatus"
        `,
      );
      const jobEmbedding = jobRows[0]?.embedding ?? null;
      if (!jobEmbedding) {
        return { embeddingReady: false, seekerIds: [], similarities: {} };
      }

      const eligibleIds = [...new Set(input.eligibleSeekerIds)];
      if (eligibleIds.length === 0) {
        return { embeddingReady: true, seekerIds: [], similarities: {} };
      }
      const eligibleIn = Prisma.join(
        eligibleIds.map((id) => Prisma.sql`CAST(${id} AS uuid)`),
      );
      const similarities: Record<string, number> = {};
      const selected: string[] = [];

      // Pelamar selalu dipertahankan, bahkan tanpa embedding atau di bawah ambang.
      const applicantIds = [...new Set(input.applicantSeekerIds)];
      if (applicantIds.length > 0) {
        const applicantIn = Prisma.join(
          applicantIds.map((id) => Prisma.sql`CAST(${id} AS uuid)`),
        );
        const applicantRows = await prisma.$queryRaw<
          Array<{ seeker_id: string; similarity: number | string | null }>
        >(Prisma.sql`
          SELECT sp."id" AS seeker_id,
                 CASE WHEN cv."embedding" IS NULL THEN NULL
                      ELSE 1 - (cv."embedding" <=> j."embedding") END AS similarity
          FROM "jobs" j
          JOIN "seeker_profiles" sp
            ON sp."id" IN (${applicantIn})
          LEFT JOIN LATERAL (
            SELECT c."embedding"
            FROM "cvs" c
            WHERE c."seeker_id" = sp."id"
              AND c."parse_status" = 'success'::"ParseStatus"
              AND c."deleted_at" IS NULL
              AND c."embedding" IS NOT NULL
            ORDER BY c."created_at" DESC, c."id" DESC
            LIMIT 1
          ) cv ON true
          WHERE j."id" = CAST(${input.jobId} AS uuid)
            AND j."status" = 'open'::"JobStatus"
            AND j."embedding" IS NOT NULL
          ORDER BY sp."id" ASC
        `);
        for (const row of applicantRows) {
          selected.push(row.seeker_id);
          if (row.similarity !== null && row.similarity !== undefined) {
            similarities[row.seeker_id] = Number(row.similarity);
          }
        }
      }

      // Non-pelamar: query ANN langsung pada `cvs.embedding` dengan ORDER BY
      // operator cosine jarak + LIMIT agar planner dapat memakai index HNSW
      // `idx_cvs_embedding` (NFR-SKL-03). Ambil CV terbaru per seeker lebih
      // dulu, lalu saring similarity >= ambang setelah N terdekat.
      const nonApplicantRows = await prisma.$queryRaw<
        Array<{ seeker_id: string; similarity: number | string }>
      >(Prisma.sql`
        SELECT nearest."seeker_id", nearest."similarity"
        FROM (
          SELECT cv."seeker_id",
                 1 - (cv."embedding" <=> CAST(${jobEmbedding} AS vector)) AS similarity
          FROM "cvs" cv
          JOIN "seeker_profiles" sp ON sp."id" = cv."seeker_id"
          WHERE cv."parse_status" = 'success'::"ParseStatus"
            AND cv."deleted_at" IS NULL
            AND cv."embedding" IS NOT NULL
            AND sp."is_searchable" = true
            AND sp."id" IN (${eligibleIn})
            AND NOT EXISTS (
              SELECT 1 FROM "applications" a
              WHERE a."job_id" = CAST(${input.jobId} AS uuid)
                AND a."seeker_id" = cv."seeker_id"
            )
            AND cv."id" = (
              SELECT latest."id"
              FROM "cvs" latest
              WHERE latest."seeker_id" = cv."seeker_id"
                AND latest."parse_status" = 'success'::"ParseStatus"
                AND latest."deleted_at" IS NULL
                AND latest."embedding" IS NOT NULL
              ORDER BY latest."created_at" DESC, latest."id" DESC
              LIMIT 1
            )
          ORDER BY cv."embedding" <=> CAST(${jobEmbedding} AS vector) ASC
          LIMIT ${input.limit}
        ) nearest
        WHERE nearest."similarity" >= ${input.similarityThreshold}
        ORDER BY nearest."similarity" DESC, nearest."seeker_id" ASC
      `);
      for (const row of nonApplicantRows) {
        selected.push(row.seeker_id);
        similarities[row.seeker_id] = Number(row.similarity);
      }

      return { embeddingReady: true, seekerIds: selected, similarities };
    },

    async findSeekerIdByUserId(userId: string): Promise<string | null> {
      const profile = await getPrisma().seekerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      return profile?.id ?? null;
    },

    async findJobOwnership(
      jobId: string,
    ): Promise<{ id: string; companyOwnerUserId: string; status: string } | null> {
      const job = await getPrisma().job.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          status: true,
          company: { select: { ownerUserId: true } },
        },
      });
      return job
        ? { id: job.id, companyOwnerUserId: job.company.ownerUserId, status: job.status }
        : null;
    },

    async listRecommendations(
      seekerId: string,
    ): Promise<Array<{ result: MatchingRankingResultRecord; job: MatchingRankingJobRecord }>> {
      const rows = await getPrisma().matchResult.findMany({
        where: { seekerId, job: { status: 'open' } },
        include: {
          ...rankingResultInclude,
          job: { include: rankingJobInclude },
        },
        orderBy: [{ totalScore: 'desc' }, { computedAt: 'desc' }],
      });
      return rows.map((row) => ({
        result: toRankingResult(row as unknown as PrismaRankingResultShape),
        job: toRankingJob(
          (row as unknown as { job: PrismaRankingJobShape }).job,
        ),
      }));
    },

    async listJobActions(seekerId: string) {
      const prisma = getPrisma();
      const [savedRows, dismissedRows] = await Promise.all([
        prisma.savedJob.findMany({
          where: { seekerId },
          select: { jobId: true },
        }),
        prisma.dismissedJob.findMany({
          where: { seekerId },
          select: { jobId: true },
        }),
      ]);
      return {
        savedJobIds: savedRows.map((row) => row.jobId),
        dismissedJobIds: dismissedRows.map((row) => row.jobId),
      };
    },

    async saveJob(seekerId: string, jobId: string): Promise<void> {
      await getPrisma().savedJob.upsert({
        where: { seekerId_jobId: { seekerId, jobId } },
        create: { seekerId, jobId },
        update: {},
      });
    },

    async unsaveJob(seekerId: string, jobId: string): Promise<void> {
      await getPrisma().savedJob.deleteMany({ where: { seekerId, jobId } });
    },

    async dismissJob(seekerId: string, jobId: string): Promise<void> {
      await getPrisma().dismissedJob.upsert({
        where: { seekerId_jobId: { seekerId, jobId } },
        create: { seekerId, jobId },
        update: {},
      });
    },

    async undismissJob(seekerId: string, jobId: string): Promise<void> {
      await getPrisma().dismissedJob.deleteMany({ where: { seekerId, jobId } });
    },

    async listJobResults(jobId: string): Promise<MatchingRankingResultRecord[]> {
      const rows = await getPrisma().matchResult.findMany({
        where: { jobId },
        include: rankingResultInclude,
        orderBy: [{ totalScore: 'desc' }, { computedAt: 'desc' }, { seekerId: 'asc' }],
      });
      return rows.map((row) => toRankingResult(row as unknown as PrismaRankingResultShape));
    },

    async listJobFailures(jobId: string): Promise<MatchingRankingFailureRecord[]> {
      const rows = await getPrisma().matchFailure.findMany({
        where: { jobId },
        include: { seeker: { select: { fullName: true } } },
        orderBy: [{ failedAt: 'desc' }, { seekerId: 'asc' }],
      });
      return rows.map((row) => ({
        jobId: row.jobId,
        seekerId: row.seekerId,
        errorCode: row.errorCode,
        errorMsg: row.errorMsg,
        attempts: row.attempts,
        failedAt: row.failedAt,
        seekerFullName: row.seeker.fullName,
      }));
    },

    async findCandidateResult(
      jobId: string,
      seekerId: string,
    ): Promise<MatchingRankingResultRecord | null> {
      const row = await getPrisma().matchResult.findUnique({
        where: { jobId_seekerId: { jobId, seekerId } },
        include: rankingResultInclude,
      });
      return row ? toRankingResult(row as unknown as PrismaRankingResultShape) : null;
    },

    async findCandidateProfile(seekerId: string): Promise<MatchingRankingProfileRecord | null> {
      const row = await getPrisma().seekerProfile.findUnique({
        where: { id: seekerId },
        select: {
          id: true,
          fullName: true,
          headline: true,
          location: true,
          preferredJobType: true,
          isSearchable: true,
        },
      });
      return row ? { ...row } : null;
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
