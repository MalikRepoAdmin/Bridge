import { AppError } from '@bridge/shared';
import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  CompanyVerificationStatus,
  CriterionType,
  JobCriterionRecord,
  JobCriterionWriteData,
  JobRecord,
  JobSkillRecord,
  JobSkillWriteData,
  JobsRepository,
  JobStatus,
  JobType,
  JobWriteData,
  PublicJobSearchFilters,
  SkillSummary,
} from '@bridge/core/jobs';

interface PrismaCompanySummaryShape {
  id: string;
  ownerUserId: string;
  name: string;
  verificationStatus: string;
}

interface PrismaJobSkillShape {
  skillId: string;
  isRequired: boolean;
  minLevel: number | null;
  skill: { name: string };
}

interface PrismaJobCriterionShape {
  id: string;
  type: string;
  description: string;
  weight: { toString(): string } | number;
  isMandatory: boolean;
}

interface PrismaJobShape {
  id: string;
  companyId: string;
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
  company: {
    ownerUserId: string;
    name: string;
    verificationStatus: string;
    logoUrl: string | null;
  };
  skills: PrismaJobSkillShape[];
  criteria: PrismaJobCriterionShape[];
}

const jobInclude = {
  company: {
    select: {
      ownerUserId: true,
      name: true,
      verificationStatus: true,
      logoUrl: true,
    },
  },
  skills: {
    include: {
      skill: {
        select: { name: true },
      },
    },
  },
  criteria: true,
} satisfies Prisma.JobInclude;

function prismaErrorCode(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

function toJobSkillRecord(row: PrismaJobSkillShape): JobSkillRecord {
  return {
    skillId: row.skillId,
    name: row.skill.name,
    isRequired: row.isRequired,
    minLevel: row.minLevel,
  };
}

function toJobCriterionRecord(row: PrismaJobCriterionShape): JobCriterionRecord {
  return {
    id: row.id,
    type: row.type as CriterionType,
    description: row.description,
    weight: Number(row.weight),
    isMandatory: row.isMandatory,
  };
}

function toJobRecord(row: PrismaJobShape): JobRecord {
  return {
    id: row.id,
    companyId: row.companyId,
    companyName: row.company.name,
    companyOwnerUserId: row.company.ownerUserId,
    companyVerificationStatus: row.company.verificationStatus as CompanyVerificationStatus,
    companyLogoUrl: row.company.logoUrl ?? null,
    title: row.title,
    responsibilities: row.responsibilities,
    qualifications: row.qualifications,
    location: row.location,
    isRemote: row.isRemote,
    jobType: row.jobType as JobType,
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    status: row.status as JobStatus,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    skills: row.skills.map(toJobSkillRecord),
    criteria: row.criteria.map(toJobCriterionRecord),
  };
}

/**
 * Adapter Prisma untuk port `JobsRepository` (T-LOW-01..03, T-LOW-06).
 * Pencarian publik memakai `search_vector @@ plainto_tsquery('simple', q)`
 * dengan fallback ILIKE (TRD-04 §5.7); embedding tidak pernah diekspos.
 */
export function createPrismaJobsRepository(
  getPrisma: () => DatabaseClient,
): JobsRepository {
  async function buildPublicSearchWhere(filters: PublicJobSearchFilters): Promise<Prisma.Sql> {
    const conditions: Prisma.Sql[] = [Prisma.sql`j."status" = 'open'::"JobStatus"`];

    if (filters.q) {
      const q = filters.q;
      const pattern = `%${q}%`;
      conditions.push(
        Prisma.sql`(j."search_vector" @@ plainto_tsquery('simple', ${q}) OR j."title" ILIKE ${pattern} OR COALESCE(j."qualifications", '') ILIKE ${pattern})`,
      );
    }
    if (filters.location) {
      conditions.push(Prisma.sql`j."location" ILIKE ${`%${filters.location}%`}`);
    }
    if (filters.jobType) {
      conditions.push(Prisma.sql`j."job_type"::text = ${filters.jobType}`);
    }
    if (filters.isRemote !== undefined) {
      conditions.push(Prisma.sql`j."is_remote" = ${filters.isRemote}`);
    }
    if (filters.salaryMin !== undefined) {
      conditions.push(
        Prisma.sql`COALESCE(j."salary_max", j."salary_min") IS NOT NULL AND COALESCE(j."salary_max", j."salary_min") >= ${filters.salaryMin}`,
      );
    }
    if (filters.salaryMax !== undefined) {
      conditions.push(
        Prisma.sql`COALESCE(j."salary_min", j."salary_max") IS NOT NULL AND COALESCE(j."salary_min", j."salary_max") <= ${filters.salaryMax}`,
      );
    }

    let whereSql = conditions[0]!;
    for (const condition of conditions.slice(1)) {
      whereSql = Prisma.sql`${whereSql} AND ${condition}`;
    }
    return whereSql;
  }

  return {
    async findCompanyByOwnerUserId(ownerUserId) {
      const company = await getPrisma().company.findUnique({
        where: { ownerUserId },
        select: {
          id: true,
          ownerUserId: true,
          name: true,
          verificationStatus: true,
        },
      });
      if (!company) return null;
      const row = company as PrismaCompanySummaryShape;
      return {
        id: row.id,
        ownerUserId: row.ownerUserId,
        name: row.name,
        verificationStatus: row.verificationStatus as CompanyVerificationStatus,
      };
    },

    async createJob(companyId, input: JobWriteData, createdAt) {
      const row = await getPrisma().job.create({
        data: {
          companyId,
          title: input.title,
          responsibilities: input.responsibilities,
          qualifications: input.qualifications,
          location: input.location,
          isRemote: input.isRemote,
          jobType: input.jobType,
          salaryMin: input.salaryMin,
          salaryMax: input.salaryMax,
          status: 'draft',
          createdAt,
        },
        include: jobInclude,
      });
      return toJobRecord(row as PrismaJobShape);
    },

    async findJobById(id) {
      const row = await getPrisma().job.findUnique({
        where: { id },
        include: jobInclude,
      });
      return row ? toJobRecord(row as PrismaJobShape) : null;
    },

    async listJobsByCompany(companyId, filter) {
      const prisma = getPrisma();
      const where: Prisma.JobWhereInput = {
        companyId,
        ...(filter.status ? { status: filter.status } : {}),
      };
      const skip = (filter.page - 1) * filter.limit;
      const [rows, total] = await Promise.all([
        prisma.job.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: filter.limit,
          include: jobInclude,
        }),
        prisma.job.count({ where }),
      ]);
      return {
        data: rows.map((row) => toJobRecord(row as PrismaJobShape)),
        total,
      };
    },

    async updateJob(id, input: JobWriteData) {
      try {
        const row = await getPrisma().job.update({
          where: { id },
          data: {
            title: input.title,
            responsibilities: input.responsibilities,
            qualifications: input.qualifications,
            location: input.location,
            isRemote: input.isRemote,
            jobType: input.jobType,
            salaryMin: input.salaryMin,
            salaryMax: input.salaryMax,
          },
          include: jobInclude,
        });
        return toJobRecord(row as PrismaJobShape);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Lowongan tidak ditemukan');
        }
        throw error;
      }
    },

    async replaceJobSkills(jobId, items: JobSkillWriteData[]) {
      try {
        const row = await getPrisma().$transaction(async (tx) => {
          await tx.jobSkill.deleteMany({ where: { jobId } });
          if (items.length > 0) {
            await tx.jobSkill.createMany({
              data: items.map((item) => ({
                jobId,
                skillId: item.skillId,
                isRequired: item.isRequired,
                minLevel: item.minLevel,
              })),
            });
          }
          return tx.job.findUniqueOrThrow({
            where: { id: jobId },
            include: jobInclude,
          });
        });
        return toJobRecord(row as PrismaJobShape);
      } catch (error) {
        const code = prismaErrorCode(error);
        if (code === 'P2003') {
          throw AppError.validation('Validasi input gagal', [
            {
              field: 'skills',
              code: 'skill_not_found',
              message: 'Satu atau lebih skill_id tidak ditemukan di katalog',
            },
          ]);
        }
        if (code === 'P2025') {
          throw AppError.notFound('Lowongan tidak ditemukan');
        }
        throw error;
      }
    },

    async replaceJobCriteria(jobId, items: JobCriterionWriteData[]) {
      try {
        const row = await getPrisma().$transaction(async (tx) => {
          await tx.jobCriterion.deleteMany({ where: { jobId } });
          const created: PrismaJobCriterionShape[] = [];
          for (const item of items) {
            const criterion = await tx.jobCriterion.create({
              data: {
                jobId,
                type: item.type,
                description: item.description,
                weight: item.weight,
                isMandatory: item.isMandatory,
              },
            });
            created.push(criterion as PrismaJobCriterionShape);
          }
          const job = await tx.job.findUniqueOrThrow({
            where: { id: jobId },
            include: jobInclude,
          });
          const record = toJobRecord(job as PrismaJobShape);
          return {
            ...record,
            criteria: created.map(toJobCriterionRecord),
          };
        });
        return row;
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Lowongan tidak ditemukan');
        }
        throw error;
      }
    },

    async publishJobIfDraft(id, publishedAt: Date) {
      const prisma = getPrisma();
      const transitioned = await prisma.job.updateMany({
        where: { id, status: 'draft' },
        data: { status: 'open', publishedAt, updatedAt: publishedAt },
      });
      if (transitioned.count === 0) return null;
      const row = await prisma.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
      return toJobRecord(row as PrismaJobShape);
    },

    async closeJobIfOpen(id, closedAt: Date) {
      const prisma = getPrisma();
      const transitioned = await prisma.job.updateMany({
        where: { id, status: 'open' },
        data: { status: 'closed', updatedAt: closedAt },
      });
      if (transitioned.count === 0) return null;
      const row = await prisma.job.findUniqueOrThrow({
        where: { id },
        include: jobInclude,
      });
      return toJobRecord(row as PrismaJobShape);
    },

    async revertPublishedJobToDraft(id) {
      await getPrisma().job.updateMany({
        where: { id, status: 'open' },
        data: { status: 'draft', publishedAt: null, updatedAt: new Date() },
      });
    },

    async findSkillsByIds(ids): Promise<SkillSummary[]> {
      if (ids.length === 0) return [];
      const rows = await getPrisma().skill.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      });
      return rows.map((row) => ({ id: row.id, name: row.name }));
    },

    async searchPublicJobs(filters) {
      const prisma = getPrisma();
      const whereSql = await buildPublicSearchWhere(filters);
      const offset = (filters.page - 1) * filters.limit;
      const idRows = await prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT j."id" FROM "jobs" j WHERE ${whereSql} ORDER BY j."created_at" DESC, j."id" DESC LIMIT ${filters.limit} OFFSET ${offset}`,
      );
      const countRows = await prisma.$queryRaw<Array<{ count: number }>>(
        Prisma.sql`SELECT COUNT(*)::int AS count FROM "jobs" j WHERE ${whereSql}`,
      );
      const total = Number(countRows[0]?.count ?? 0);
      const ids = idRows.map((row) => row.id);
      if (ids.length === 0) {
        return { data: [], total };
      }
      const rows = await prisma.job.findMany({
        where: { id: { in: ids } },
        include: jobInclude,
      });
      const rowMap = new Map(rows.map((row) => [row.id, toJobRecord(row as PrismaJobShape)]));
      const data = ids
        .map((id) => rowMap.get(id))
        .filter((job): job is JobRecord => Boolean(job));
      return { data, total };
    },

    async findPublicJobById(id) {
      const row = await getPrisma().job.findFirst({
        where: { id, status: 'open' },
        include: jobInclude,
      });
      return row ? toJobRecord(row as PrismaJobShape) : null;
    },
  };
}
