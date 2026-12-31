import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  MandatoryStatus,
  MatchCandidateEligibilityRecord,
  MatchJobSummary,
  MatchPreselectionInput,
  MatchPreselectionResult,
  MatchResultWriteData,
  MissingInfoItem,
  PersistedMatchResult,
} from '@bridge/core/matching';
import type { RiskLevel, RiskSignal } from '@bridge/core/risk';
import type {
  ClaimStatus,
  ClaimType,
  ParseStatus,
  WorkerAgentActionDetail,
  WorkerApplicationDraftDetail,
  WorkerCvClaimCreateInput,
  WorkerCvClaimRecord,
  WorkerCvOwnership,
  WorkerCvRecord,
  WorkerEvidenceRequestDetail,
  WorkerJobRecord,
  WorkerSeekerProfile,
  WorkerTaskRepository,
} from './ports.js';
import { asRecord } from './text.js';

function toPgVectorLiteral(values: number[]): string {
  return `[${values.map((value) => (Object.is(value, -0) ? 0 : value)).join(',')}]`;
}

function toNumberOrNull(value: { toString(): string } | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : null;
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

function toJobSummary(row: { id: string; status: string }): MatchJobSummary {
  return { id: row.id, status: row.status };
}

/**
 * Implementasi Prisma untuk port data worker (`WorkerTaskRepository`).
 * Semua kolom pgvector (`cvs.embedding`, `jobs.embedding`) ditulis lewat raw
 * SQL karena bertipe `Unsupported("vector(1536)")` pada Prisma.
 */
export function createPrismaWorkerTaskRepository(
  getPrisma: () => DatabaseClient,
): WorkerTaskRepository {
  async function loadSeekerProfile(
    where: { id: string } | { userId: string },
  ): Promise<WorkerSeekerProfile | null> {
    const row = await getPrisma().seekerProfile.findUnique({
      where,
      select: {
        id: true,
        userId: true,
        fullName: true,
        headline: true,
        location: true,
        preferredJobType: true,
        expectedSalary: true,
        isSearchable: true,
        educations: {
          select: {
            id: true,
            institution: true,
            degree: true,
            major: true,
            startDate: true,
            endDate: true,
          },
          orderBy: { startDate: 'desc' },
        },
        experiences: {
          select: {
            id: true,
            companyName: true,
            position: true,
            description: true,
            startDate: true,
            endDate: true,
          },
          orderBy: { startDate: 'desc' },
        },
        certifications: {
          select: {
            id: true,
            name: true,
            issuer: true,
            issuedDate: true,
            expiryDate: true,
          },
          orderBy: [{ issuedDate: 'desc' }, { name: 'asc' }],
        },
        seekerSkills: {
          select: {
            skillId: true,
            level: true,
            years: true,
            skill: { select: { name: true } },
          },
        },
        cvs: {
          where: { deletedAt: null },
          select: {
            id: true,
            parsedData: true,
            parseStatus: true,
            embeddingModelVersion: true,
            deletedAt: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!row) return null;

    return {
      id: row.id,
      userId: row.userId,
      fullName: row.fullName,
      headline: row.headline,
      location: row.location,
      preferredJobType: row.preferredJobType,
      expectedSalary: row.expectedSalary,
      isSearchable: row.isSearchable,
      educations: row.educations.map((item) => ({
        id: item.id,
        institution: item.institution,
        degree: item.degree,
        major: item.major,
        startDate: item.startDate,
        endDate: item.endDate,
      })),
      experiences: row.experiences.map((item) => ({
        id: item.id,
        companyName: item.companyName,
        position: item.position,
        description: item.description,
        startDate: item.startDate,
        endDate: item.endDate,
      })),
      certifications: row.certifications.map((item) => ({
        id: item.id,
        name: item.name,
        issuer: item.issuer,
        issuedDate: item.issuedDate,
        expiryDate: item.expiryDate,
      })),
      skills: row.seekerSkills.map((item) => ({
        skillId: item.skillId,
        name: item.skill.name,
        level: item.level,
        years: toNumberOrNull(item.years),
      })),
      cvs: row.cvs.map((cv) => ({
        id: cv.id,
        parsedData: cv.parsedData ?? null,
        parseStatus: cv.parseStatus,
        embeddingModelVersion: cv.embeddingModelVersion,
        deletedAt: cv.deletedAt,
        createdAt: cv.createdAt,
      })),
    };
  }

  return {
    // ---------- CV ----------

    async findCvById(id: string): Promise<WorkerCvRecord | null> {
      const row = await getPrisma().cv.findUnique({
        where: { id },
        select: {
          id: true,
          seekerId: true,
          source: true,
          fileUrl: true,
          parsedData: true,
          parseStatus: true,
          embeddingModelVersion: true,
          createdAt: true,
          deletedAt: true,
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        seekerId: row.seekerId,
        source: row.source,
        fileUrl: row.fileUrl,
        parsedData: row.parsedData ?? null,
        parseStatus: row.parseStatus,
        embeddingModelVersion: row.embeddingModelVersion,
        createdAt: row.createdAt,
        deletedAt: row.deletedAt,
      };
    },

    async updateCvParseStatus(id: string, parseStatus: ParseStatus): Promise<void> {
      await getPrisma().cv.updateMany({
        where: { id },
        data: { parseStatus },
      });
    },

    async saveCvParsedData(
      id: string,
      parsedData: unknown,
      parseStatus?: ParseStatus,
    ): Promise<void> {
      await getPrisma().cv.updateMany({
        where: { id },
        data: {
          parsedData: parsedData as Prisma.InputJsonValue,
          ...(parseStatus ? { parseStatus } : {}),
        },
      });
    },

    async saveCvEmbedding(
      id: string,
      embedding: number[],
      modelVersion: string,
    ): Promise<void> {
      const literal = toPgVectorLiteral(embedding);
      await getPrisma().$executeRaw(
        Prisma.sql`
          UPDATE "cvs"
          SET "embedding" = CAST(${literal} AS vector),
              "embedding_model_version" = ${modelVersion}
          WHERE "id" = CAST(${id} AS uuid)
        `,
      );
    },

    async findCvOwnership(cvId: string): Promise<WorkerCvOwnership | null> {
      const row = await getPrisma().cv.findUnique({
        where: { id: cvId },
        select: {
          id: true,
          seekerId: true,
          source: true,
          parseStatus: true,
          deletedAt: true,
          seeker: { select: { userId: true } },
        },
      });
      if (!row) return null;
      return {
        cvId: row.id,
        seekerId: row.seekerId,
        seekerUserId: row.seeker.userId,
        source: row.source,
        parseStatus: row.parseStatus,
        deletedAt: row.deletedAt,
      };
    },

    // ---------- Profil pelamar ----------

    findSeekerProfileById(id: string): Promise<WorkerSeekerProfile | null> {
      return loadSeekerProfile({ id });
    },

    findSeekerProfileByUserId(userId: string): Promise<WorkerSeekerProfile | null> {
      return loadSeekerProfile({ userId });
    },

    // ---------- Lowongan ----------

    async findJobDetailById(id: string): Promise<WorkerJobRecord | null> {
      const row = await getPrisma().job.findUnique({
        where: { id },
        select: {
          id: true,
          companyId: true,
          title: true,
          responsibilities: true,
          qualifications: true,
          location: true,
          isRemote: true,
          jobType: true,
          salaryMin: true,
          salaryMax: true,
          status: true,
          publishedAt: true,
          createdAt: true,
          updatedAt: true,
          embeddingModelVersion: true,
          company: {
            select: {
              name: true,
              ownerUserId: true,
              verificationStatus: true,
            },
          },
          skills: {
            select: {
              skillId: true,
              isRequired: true,
              minLevel: true,
              skill: { select: { name: true } },
            },
          },
          criteria: {
            select: {
              id: true,
              type: true,
              description: true,
              weight: true,
              isMandatory: true,
            },
            orderBy: { id: 'asc' },
          },
        },
      });
      if (!row) return null;

      return {
        id: row.id,
        companyId: row.companyId,
        companyName: row.company.name,
        companyOwnerUserId: row.company.ownerUserId,
        companyVerificationStatus: row.company.verificationStatus,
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
        embeddingModelVersion: row.embeddingModelVersion,
        skills: row.skills.map((item) => ({
          skillId: item.skillId,
          name: item.skill.name,
          isRequired: item.isRequired,
          minLevel: item.minLevel,
        })),
        criteria: row.criteria.map((item) => ({
          id: item.id,
          type: item.type,
          description: item.description,
          weight: Number(item.weight),
          isMandatory: item.isMandatory,
        })),
      };
    },

    async isJobEmbeddingReady(id: string): Promise<boolean> {
      const rows = await getPrisma().$queryRaw<Array<{ ready: boolean }>>(
        Prisma.sql`
          SELECT ("embedding" IS NOT NULL) AS ready
          FROM "jobs"
          WHERE "id" = CAST(${id} AS uuid)
        `,
      );
      return Boolean(rows[0]?.ready);
    },

    async saveJobEmbedding(
      id: string,
      embedding: number[],
      modelVersion: string,
    ): Promise<void> {
      const literal = toPgVectorLiteral(embedding);
      await getPrisma().$executeRaw(
        Prisma.sql`
          UPDATE "jobs"
          SET "embedding" = CAST(${literal} AS vector),
              "embedding_model_version" = ${modelVersion},
              "updated_at" = CURRENT_TIMESTAMP
          WHERE "id" = CAST(${id} AS uuid)
        `,
      );
    },

    async countJobReposts(jobId: string, since: Date): Promise<number> {
      const totalPublished = await getPrisma().auditLog.count({
        where: {
          entity: 'jobs',
          entityId: jobId,
          action: 'job.published',
          createdAt: { gte: since },
        },
      });
      return Math.max(0, totalPublished - 1);
    },

    async listJobApplications(jobId: string) {
      const rows = await getPrisma().application.findMany({
        where: { jobId },
        select: { id: true, status: true, appliedAt: true },
        orderBy: { appliedAt: 'desc' },
      });
      return rows.map((row) => ({
        id: row.id,
        status: row.status,
        appliedAt: row.appliedAt,
      }));
    },

    // ---------- Risk ----------

    async createRiskAssessment(input) {
      const row = await getPrisma().jobRiskAssessment.create({
        data: {
          jobId: input.jobId,
          riskScore: input.riskScore,
          riskLevel: input.riskLevel,
          signals: input.signals as unknown as Prisma.InputJsonValue,
          computedAt: input.computedAt,
        },
        select: {
          id: true,
          jobId: true,
          riskScore: true,
          riskLevel: true,
          signals: true,
          computedAt: true,
        },
      });
      return {
        id: row.id,
        jobId: row.jobId,
        riskScore: toNumberOrNull(row.riskScore),
        riskLevel: row.riskLevel as RiskLevel,
        signals: Array.isArray(row.signals) ? (row.signals as unknown as RiskSignal[]) : [],
        computedAt: row.computedAt,
      };
    },

    // ---------- MatchingRepository ----------

    async findJobById(jobId: string): Promise<MatchJobSummary | null> {
      const job = await getPrisma().job.findUnique({
        where: { id: jobId },
        select: { id: true, status: true },
      });
      return job ? toJobSummary(job) : null;
    },

    async listOpenJobs(): Promise<MatchJobSummary[]> {
      const jobs = await getPrisma().job.findMany({
        where: { status: 'open' },
        select: { id: true, status: true },
        orderBy: { id: 'asc' },
      });
      return jobs.map(toJobSummary);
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
          applications: { select: { jobId: true } },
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

    async listEligibleCandidates(jobId: string) {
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

        const criterionIds = input.criteriaScores.map((score) => score.criterionId);
        await tx.matchCriterionScore.deleteMany({
          where: {
            matchResultId: result.id,
            ...(criterionIds.length > 0
              ? { criterionId: { notIn: criterionIds } }
              : {}),
          },
        });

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

    async upsertMatchFailure(input) {
      const attempts = Math.max(1, Math.trunc(input.attempts));
      await getPrisma().matchFailure.upsert({
        where: {
          jobId_seekerId: { jobId: input.jobId, seekerId: input.seekerId },
        },
        create: {
          jobId: input.jobId,
          seekerId: input.seekerId,
          errorCode: input.errorCode,
          errorMsg: input.errorMsg,
          attempts,
          failedAt: input.failedAt,
        },
        update: {
          errorCode: input.errorCode,
          errorMsg: input.errorMsg,
          attempts,
          failedAt: input.failedAt,
        },
      });
    },

    // ---------- Claim Guard ----------

    async listCvClaims(cvId: string): Promise<WorkerCvClaimRecord[]> {
      const rows = await getPrisma().cvClaim.findMany({
        where: { cvId },
        select: { id: true, claimType: true, claimText: true, status: true },
        orderBy: { createdAt: 'asc' },
      });
      return rows;
    },

    async createCvClaim(input: WorkerCvClaimCreateInput): Promise<{ id: string }> {
      const prisma = getPrisma();
      try {
        const row = await prisma.cvClaim.create({
          data: {
            cvId: input.cvId,
            claimType: input.claimType as ClaimType,
            claimText: input.claimText,
            status: input.status as ClaimStatus,
            sourceQuote: input.sourceQuote ?? null,
          },
          select: { id: true },
        });
        return { id: row.id };
      } catch (error) {
        // Unique index dedup klaim (T-CLM-01): bila balapan insert, kembalikan baris yang ada.
        if ((error as { code?: string }).code === 'P2002') {
          const existing = await prisma.cvClaim.findMany({
            where: { cvId: input.cvId, claimType: input.claimType as ClaimType },
            select: { id: true, claimText: true },
            orderBy: { createdAt: 'asc' },
          });
          const target = input.claimText.trim().replace(/\s+/g, ' ').toLowerCase();
          const match = existing.find(
            (row) => row.claimText.trim().replace(/\s+/g, ' ').toLowerCase() === target,
          );
          if (match) return { id: match.id };
        }
        throw error;
      }
    },

    // ---------- Evidence request ----------

    async findEvidenceRequestById(id: string): Promise<WorkerEvidenceRequestDetail | null> {
      const row = await getPrisma().evidenceRequest.findUnique({
        where: { id },
        select: {
          id: true,
          claimId: true,
          referenceName: true,
          referenceEmail: true,
          message: true,
          status: true,
          tokenHash: true,
          expiresAt: true,
          sentAt: true,
          claim: {
            select: {
              id: true,
              claimText: true,
              cvId: true,
              cv: {
                select: {
                  id: true,
                  seekerId: true,
                  seeker: {
                    select: {
                      userId: true,
                      fullName: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
      if (!row) return null;

      return {
        id: row.id,
        claimId: row.claimId,
        claim: {
          id: row.claim.id,
          claimText: row.claim.claimText,
          cvId: row.claim.cvId,
          cv: {
            id: row.claim.cv.id,
            seekerId: row.claim.cv.seekerId,
            seekerUserId: row.claim.cv.seeker.userId,
            seekerName: row.claim.cv.seeker.fullName,
          },
        },
        referenceName: row.referenceName,
        referenceEmail: row.referenceEmail,
        message: row.message,
        status: row.status,
        tokenHash: row.tokenHash,
        expiresAt: row.expiresAt,
        sentAt: row.sentAt,
      };
    },

    async markEvidenceRequestSent(id, input): Promise<void> {
      await getPrisma().evidenceRequest.update({
        where: { id },
        data: {
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          sentAt: input.sentAt,
          status: 'sent',
        },
      });
    },

    // ---------- Application draft & lamaran ----------

    async findApplicationDraftById(id: string): Promise<WorkerApplicationDraftDetail | null> {
      const row = await getPrisma().applicationDraft.findUnique({
        where: { id },
        select: {
          id: true,
          jobId: true,
          seekerId: true,
          cvId: true,
          status: true,
          approvedAt: true,
          content: true,
          diff: true,
        },
      });
      return row ?? null;
    },

    async saveCoverLetterDraft(input): Promise<void> {
      await getPrisma().$transaction(async (tx) => {
        const draft = await tx.applicationDraft.findUnique({
          where: { id: input.draftId },
          select: { content: true, diff: true },
        });
        if (!draft) return;

        const existingContent = asRecord(draft.content) ?? {};
        const previousCoverLetter = asRecord(existingContent.cover_letter);
        const previousText =
          previousCoverLetter && typeof previousCoverLetter.value === 'string'
            ? previousCoverLetter.value
            : null;

        const nextContent = {
          ...existingContent,
          cover_letter: {
            value: input.text,
            source: 'ai',
            model_version: input.modelVersion,
            held_claims: [],
          },
        };
        const existingDiff = Array.isArray(draft.diff) ? draft.diff : [];
        const filteredDiff = existingDiff.filter((item) => {
          const record = asRecord(item);
          return !(record && record.field === 'cover_letter');
        });
        const nextDiff = [
          ...filteredDiff,
          {
            field: 'cover_letter',
            op: previousText === null ? '+' : '~',
            before: previousText,
            after: input.text,
            source: 'ai',
            held_claim_ids: [],
          },
        ];

        await tx.applicationDraft.update({
          where: { id: input.draftId },
          data: {
            content: nextContent as Prisma.InputJsonValue,
            diff: nextDiff as Prisma.InputJsonValue,
            status: 'pending_review',
            approvedAt: null,
          },
        });
      });
    },

    async findApplicationByJobAndSeeker(
      jobId: string,
      seekerId: string,
    ): Promise<{ id: string } | null> {
      const row = await getPrisma().application.findUnique({
        where: { jobId_seekerId: { jobId, seekerId } },
        select: { id: true },
      });
      return row;
    },

    async createApplicationWithHistory(input) {
      return getPrisma().$transaction(async (tx) => {
        const application = await tx.application.create({
          data: {
            jobId: input.jobId,
            seekerId: input.seekerId,
            cvId: input.cvId,
            coverLetter: input.coverLetter,
            status: 'submitted',
            appliedAt: input.now,
          },
          select: { id: true, status: true },
        });
        await tx.applicationStatusHistory.create({
          data: {
            applicationId: application.id,
            status: 'submitted',
            changedAt: input.now,
          },
        });
        return { id: application.id, status: application.status };
      });
    },

    // ---------- Agent HITL ----------

    async findAgentActionById(id: string): Promise<WorkerAgentActionDetail | null> {
      const row = await getPrisma().agentAction.findUnique({
        where: { id },
        select: {
          id: true,
          runId: true,
          toolName: true,
          riskClass: true,
          arguments: true,
          state: true,
          result: true,
          expiresAt: true,
          run: {
            select: {
              id: true,
              userId: true,
              purpose: true,
            },
          },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        runId: row.runId,
        toolName: row.toolName,
        riskClass: row.riskClass,
        arguments: asRecord(row.arguments) ?? {},
        state: row.state,
        result: row.result ?? null,
        expiresAt: row.expiresAt,
        run: row.run,
      };
    },

    async lockAgentActionForExecution(id: string): Promise<boolean> {
      const updated = await getPrisma().agentAction.updateMany({
        where: { id, state: 'APPROVED' },
        data: { state: 'EXECUTING' },
      });
      return updated.count > 0;
    },

    async updateAgentActionState(id, input): Promise<void> {
      await getPrisma().agentAction.update({
        where: { id },
        data: {
          state: input.state,
          ...(input.result !== undefined
            ? {
                result:
                  input.result === null
                    ? Prisma.JsonNull
                    : (input.result as Prisma.InputJsonValue),
              }
            : {}),
        },
      });
    },

    // ---------- Audit ----------

    async recordAuditLog(input): Promise<void> {
      await getPrisma().auditLog.create({
        data: {
          userId: input.userId ?? null,
          action: input.action,
          entity: input.entity,
          entityId: input.entityId ?? null,
          ...(input.metadata !== undefined
            ? { metadata: input.metadata as Prisma.InputJsonValue }
            : {}),
        },
      });
    },
  };
}
