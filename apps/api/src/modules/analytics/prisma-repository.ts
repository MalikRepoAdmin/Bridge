import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  AnalyticsRepository,
  ApplicationStatusKey,
  ApplicationStageTransition,
  JobStatusKey,
  MarketSkillAggregate,
  RecruitmentAggregates,
  RecruitmentAnalyticsFilters,
} from '@bridge/core/analytics';

function emptyStatusCounts(): Record<ApplicationStatusKey, number> {
  return { submitted: 0, screening: 0, interview: 0, accepted: 0, rejected: 0 };
}

/**
 * Adapter baca-saja untuk analitik (T-ANA-04/05). Kueri agregat selalu
 * dibatasi `jobs.company_id` milik sesi; tidak pernah menulis data modul lain.
 */
export function createPrismaAnalyticsRepository(
  getPrisma: () => DatabaseClient,
): AnalyticsRepository {
  return {
    async findCompanyIdByOwnerUserId(ownerUserId) {
      const company = await getPrisma().company.findUnique({
        where: { ownerUserId },
        select: { id: true },
      });
      return company?.id ?? null;
    },

    async getRecruitmentAggregates(
      filters: RecruitmentAnalyticsFilters,
    ): Promise<RecruitmentAggregates> {
      const prisma = getPrisma();
      const jobWhere: Prisma.JobWhereInput = {
        companyId: filters.companyId,
        ...(filters.jobId ? { id: filters.jobId } : {}),
        ...(filters.from || filters.to
          ? {
              createdAt: {
                ...(filters.from ? { gte: filters.from } : {}),
                ...(filters.to ? { lte: filters.to } : {}),
              },
            }
          : {}),
      };
      const applicationWhere: Prisma.ApplicationWhereInput = {
        job: { companyId: filters.companyId },
        ...(filters.jobId ? { jobId: filters.jobId } : {}),
        ...(filters.from || filters.to
          ? {
              appliedAt: {
                ...(filters.from ? { gte: filters.from } : {}),
                ...(filters.to ? { lte: filters.to } : {}),
              },
            }
          : {}),
      };

      const [jobs, applications] = await Promise.all([
        prisma.job.findMany({
          where: jobWhere,
          select: { id: true, title: true, status: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.application.findMany({
          where: applicationWhere,
          select: {
            id: true,
            jobId: true,
            status: true,
            history: {
              select: { status: true, changedAt: true },
              orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
            },
          },
        }),
      ]);

      const jobsByStatus: Record<JobStatusKey, number> = { draft: 0, open: 0, closed: 0 };
      for (const job of jobs) {
        if (job.status === 'draft' || job.status === 'open' || job.status === 'closed') {
          jobsByStatus[job.status] += 1;
        }
      }

      const applicationsByStatus = emptyStatusCounts();
      const countByJob = new Map<string, number>();
      const stageTransitions: ApplicationStageTransition[] = [];

      for (const app of applications) {
        if (app.status in applicationsByStatus) {
          applicationsByStatus[app.status as ApplicationStatusKey] += 1;
        }
        countByJob.set(app.jobId, (countByJob.get(app.jobId) ?? 0) + 1);

        for (let index = 1; index < app.history.length; index += 1) {
          const previous = app.history[index - 1]!;
          const current = app.history[index]!;
          if (
            (filters.from && current.changedAt.getTime() < filters.from.getTime()) ||
            (filters.to && current.changedAt.getTime() > filters.to.getTime())
          ) {
            continue;
          }
          stageTransitions.push({
            applicationId: app.id,
            fromStatus: previous.status,
            toStatus: current.status,
            fromChangedAt: previous.changedAt,
            toChangedAt: current.changedAt,
          });
        }
      }

      const applicationsPerJob = jobs.map((job) => ({
        jobId: job.id,
        title: job.title,
        count: countByJob.get(job.id) ?? 0,
      }));

      let whereSql = Prisma.sql`j."company_id" = ${filters.companyId}::uuid`;
      if (filters.jobId) {
        whereSql = Prisma.sql`${whereSql} AND a."job_id" = ${filters.jobId}::uuid`;
      }
      if (filters.from) {
        whereSql = Prisma.sql`${whereSql} AND a."applied_at" >= ${filters.from}`;
      }
      if (filters.to) {
        whereSql = Prisma.sql`${whereSql} AND a."applied_at" <= ${filters.to}`;
      }
      const avgRows = await prisma.$queryRaw<Array<{ avg: number | string | null }>>(
        Prisma.sql`
          SELECT AVG(mr."total_score")::float AS avg
          FROM "applications" a
          JOIN "match_results" mr
            ON mr."job_id" = a."job_id" AND mr."seeker_id" = a."seeker_id"
          JOIN "jobs" j ON j."id" = a."job_id"
          WHERE ${whereSql}
        `,
      );
      const rawAvg = avgRows[0]?.avg;
      const averageApplicantScore =
        rawAvg === null || rawAvg === undefined ? null : Number(rawAvg);

      return {
        jobsByStatus,
        applicationsPerJob,
        applicationsByStatus,
        averageApplicantScore,
        stageTransitions,
      };
    },

    async listOpenJobSkillCounts(): Promise<MarketSkillAggregate[]> {
      const rows = await getPrisma().$queryRaw<
        Array<{
          skill_id: string;
          name: string;
          category: string | null;
          job_count: number;
        }>
      >(Prisma.sql`
        SELECT
          s."id" AS skill_id,
          s."name" AS name,
          s."category" AS category,
          COUNT(DISTINCT j."id")::int AS job_count
        FROM "job_skills" js
        JOIN "jobs" j ON j."id" = js."job_id"
        JOIN "skills" s ON s."id" = js."skill_id"
        WHERE j."status" = 'open'::"JobStatus"
        GROUP BY s."id", s."name", s."category"
        HAVING COUNT(DISTINCT j."id") >= 5
        ORDER BY job_count DESC, s."name" ASC
      `);
      return rows.map((row) => ({
        skillId: row.skill_id,
        name: row.name,
        category: row.category,
        jobCount: Number(row.job_count),
      }));
    },
  };
}
