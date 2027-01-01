import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  AdminUserListRecord,
  AdminUserRecord,
  AdminUserRepository,
} from '@bridge/auth';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import type {
  JobModerationJobRecord,
  JobModerationRepository,
} from '@bridge/core/jobs';

function toAdminUser(user: {
  id: string;
  email: string;
  passwordHash: string;
  role: string;
  consentAt: Date;
  createdAt: Date;
  deletedAt: Date | null;
  disabledAt: Date | null;
}): AdminUserRecord {
  return {
    id: user.id,
    email: user.email,
    passwordHash: user.passwordHash,
    role: user.role as AdminUserRecord['role'],
    consentAt: user.consentAt,
    createdAt: user.createdAt,
    deletedAt: user.deletedAt ?? null,
    disabledAt: user.disabledAt ?? null,
  };
}

export function createPrismaAdminUserRepository(
  getPrisma: () => DatabaseClient,
): AdminUserRepository {
  return {
    async findUserById(id) {
      const user = await getPrisma().user.findUnique({ where: { id } });
      return user ? toAdminUser(user) : null;
    },

    async listUsers(query) {
      const prisma = getPrisma();
      const where: Prisma.UserWhereInput = {
        deletedAt: null,
        role: query.role ?? { in: ['seeker', 'employer'] },
        ...(query.status === 'active' ? { disabledAt: null } : {}),
        ...(query.status === 'disabled' ? { disabledAt: { not: null } } : {}),
        ...(query.q
          ? {
              OR: [
                { email: { contains: query.q, mode: 'insensitive' } },
                { seekerProfile: { fullName: { contains: query.q, mode: 'insensitive' } } },
                { company: { name: { contains: query.q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      };
      const skip = (query.page - 1) * query.limit;
      const [users, total] = await Promise.all([
        prisma.user.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip,
          take: query.limit,
          select: {
            id: true,
            email: true,
            role: true,
            createdAt: true,
            disabledAt: true,
            seekerProfile: { select: { id: true, fullName: true } },
            company: { select: { id: true, name: true } },
          },
        }),
        prisma.user.count({ where }),
      ]);

      if (users.length === 0) {
        return { data: [], total };
      }

      const userIds = users.map((user) => user.id);
      const companyIds = users
        .map((user) => user.company?.id)
        .filter((id): id is string => Boolean(id));
      const seekerIds = users
        .map((user) => user.seekerProfile?.id)
        .filter((id): id is string => Boolean(id));

      const [disabledAudits, auditMax, companyJobs, seekerApps] = await Promise.all([
        prisma.auditLog.findMany({
          where: {
            action: AUDIT_ACTIONS.ADMIN_USER_DISABLED,
            entity: 'users',
            entityId: { in: userIds },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { entityId: true, metadata: true },
        }),
        prisma.auditLog.groupBy({
          by: ['userId'],
          where: { userId: { in: userIds } },
          _max: { createdAt: true },
        }),
        companyIds.length > 0
          ? prisma.job.findMany({
              where: { companyId: { in: companyIds } },
              select: {
                companyId: true,
                status: true,
                riskAssessments: {
                  orderBy: [{ computedAt: 'desc' }, { id: 'desc' }],
                  take: 1,
                  select: { riskLevel: true, riskScore: true },
                },
              },
            })
          : Promise.resolve([]),
        seekerIds.length > 0
          ? prisma.application.groupBy({
              by: ['seekerId'],
              where: { seekerId: { in: seekerIds } },
              _count: { _all: true },
            })
          : Promise.resolve([]),
      ]);

      const disabledReasonByUser = new Map<string, string | null>();
      for (const audit of disabledAudits) {
        if (!audit.entityId || disabledReasonByUser.has(audit.entityId)) continue;
        const metadata =
          audit.metadata && typeof audit.metadata === 'object' && !Array.isArray(audit.metadata)
            ? (audit.metadata as Record<string, unknown>)
            : null;
        disabledReasonByUser.set(
          audit.entityId,
          typeof metadata?.reason === 'string' ? metadata.reason : null,
        );
      }

      const latestAuditByUser = new Map<string, Date>();
      for (const row of auditMax) {
        if (row.userId && row._max.createdAt) {
          latestAuditByUser.set(row.userId, row._max.createdAt);
        }
      }

      const companyStats = new Map<
        string,
        { openJobs: number; highRiskJobs: number; maxHighRiskScore: number | null }
      >();
      for (const job of companyJobs) {
        const stats = companyStats.get(job.companyId) ?? {
          openJobs: 0,
          highRiskJobs: 0,
          maxHighRiskScore: null,
        };
        if (job.status === 'open') stats.openJobs += 1;
        const latestRisk = job.riskAssessments[0];
        if (latestRisk?.riskLevel === 'high') {
          stats.highRiskJobs += 1;
          if (latestRisk.riskScore !== null && latestRisk.riskScore !== undefined) {
            const numeric = Number(latestRisk.riskScore);
            stats.maxHighRiskScore =
              stats.maxHighRiskScore === null ? numeric : Math.max(stats.maxHighRiskScore, numeric);
          }
        }
        companyStats.set(job.companyId, stats);
      }

      const applicationCountBySeeker = new Map<string, number>();
      for (const row of seekerApps) {
        applicationCountBySeeker.set(row.seekerId, row._count._all);
      }

      const data: AdminUserListRecord[] = users.map((user) => {
        const role: 'seeker' | 'employer' = user.role === 'employer' ? 'employer' : 'seeker';
        const fullName =
          role === 'employer'
            ? user.company?.name?.trim() || user.email
            : user.seekerProfile?.fullName?.trim() || user.email;
        const stats = user.company ? companyStats.get(user.company.id) : undefined;
        const reportsCount = role === 'employer' ? (stats?.highRiskJobs ?? 0) : 0;

        let lastActivitySummary: string | null;
        if (role === 'employer') {
          if (reportsCount > 0) {
            lastActivitySummary =
              stats?.maxHighRiskScore !== null && stats?.maxHighRiskScore !== undefined
                ? `${reportsCount} lowongan dilaporkan indikasi ghost-job (skor risiko ${Math.round(stats.maxHighRiskScore)}/100)`
                : `${reportsCount} lowongan dilaporkan indikasi ghost-job`;
          } else if ((stats?.openJobs ?? 0) > 0) {
            lastActivitySummary = `${stats?.openJobs ?? 0} lowongan aktif`;
          } else {
            lastActivitySummary = 'Belum ada lowongan aktif';
          }
        } else {
          const appCount = user.seekerProfile
            ? (applicationCountBySeeker.get(user.seekerProfile.id) ?? 0)
            : 0;
          lastActivitySummary =
            appCount > 0 ? `${appCount} lamaran terkirim` : 'Belum ada lamaran terkirim';
        }

        return {
          id: user.id,
          email: user.email,
          fullName,
          role,
          status: user.disabledAt ? 'disabled' : 'active',
          disabledReason: user.disabledAt ? (disabledReasonByUser.get(user.id) ?? null) : null,
          reportsCount,
          lastActivitySummary,
          createdAt: user.createdAt,
          updatedAt: user.disabledAt ?? latestAuditByUser.get(user.id) ?? user.createdAt,
        };
      });

      return { data, total };
    },

    async disableUser(id, disabledAt) {
      const prisma = getPrisma();
      return prisma.$transaction(async (tx) => {
        const updated = await tx.user.updateMany({
          where: { id, deletedAt: null },
          data: { disabledAt },
        });
        if (updated.count === 0) return null;
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: disabledAt },
        });
        await tx.passwordResetToken.updateMany({
          where: { userId: id, usedAt: null },
          data: { usedAt: disabledAt },
        });
        const user = await tx.user.findUnique({ where: { id } });
        return user ? toAdminUser(user) : null;
      });
    },

    async enableUser(id) {
      const prisma = getPrisma();
      const updated = await prisma.user.updateMany({
        where: { id, deletedAt: null },
        data: { disabledAt: null },
      });
      if (updated.count === 0) return null;
      const user = await prisma.user.findUnique({ where: { id } });
      return user ? toAdminUser(user) : null;
    },
  };
}

interface PrismaModerationSkillShape {
  skillId: string;
  isRequired: boolean;
  minLevel: number | null;
  skill: { name: string };
}

interface PrismaModerationCriterionShape {
  id: string;
  type: string;
  description: string;
  weight: { toString(): string } | number;
  isMandatory: boolean;
}

interface PrismaModerationJobShape {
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
    owner?: { email: string } | null;
  };
  skills: PrismaModerationSkillShape[];
  criteria: PrismaModerationCriterionShape[];
}

const moderationJobInclude = {
  company: {
    select: {
      ownerUserId: true,
      name: true,
      verificationStatus: true,
      logoUrl: true,
      owner: { select: { email: true } },
    },
  },
  skills: { include: { skill: { select: { name: true } } } },
  criteria: true,
} satisfies Prisma.JobInclude;

function toModerationJobRecord(row: PrismaModerationJobShape): JobModerationJobRecord {
  return {
    id: row.id,
    companyId: row.companyId,
    companyName: row.company.name,
    companyOwnerUserId: row.company.ownerUserId,
    companyOwnerEmail: row.company.owner?.email ?? null,
    companyVerificationStatus:
      row.company.verificationStatus as JobModerationJobRecord['companyVerificationStatus'],
    companyLogoUrl: row.company.logoUrl ?? null,
    title: row.title,
    responsibilities: row.responsibilities,
    qualifications: row.qualifications,
    location: row.location,
    isRemote: row.isRemote,
    jobType: row.jobType as JobModerationJobRecord['jobType'],
    salaryMin: row.salaryMin,
    salaryMax: row.salaryMax,
    status: row.status as JobModerationJobRecord['status'],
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
      type: criterion.type as JobModerationJobRecord['criteria'][number]['type'],
      description: criterion.description,
      weight: Number(criterion.weight),
      isMandatory: criterion.isMandatory,
    })),
  };
}

/**
 * Adapter Prisma untuk moderasi lowongan admin (T-ADM-03).
 * Antrean `reported` memakai assessment risiko terbaru berlevel `high` pada
 * lowongan `open` (TRD-09 §2).
 */
export function createPrismaJobModerationRepository(
  getPrisma: () => DatabaseClient,
): JobModerationRepository {
  return {
    async findJobById(id) {
      const row = await getPrisma().job.findUnique({
        where: { id },
        include: moderationJobInclude,
      });
      return row ? toModerationJobRecord(row as PrismaModerationJobShape) : null;
    },

    async closeJobForModeration(id, closedAt) {
      const prisma = getPrisma();
      const updated = await prisma.job.updateMany({
        where: { id, status: { not: 'closed' } },
        data: { status: 'closed', updatedAt: closedAt },
      });
      if (updated.count === 0) return null;
      const row = await prisma.job.findUniqueOrThrow({
        where: { id },
        include: moderationJobInclude,
      });
      return toModerationJobRecord(row as PrismaModerationJobShape);
    },

    async listActiveApplicantUserIds(jobId) {
      const rows = await getPrisma().application.findMany({
        where: {
          jobId,
          status: { in: ['submitted', 'screening', 'interview'] },
        },
        select: { seeker: { select: { userId: true } } },
        distinct: ['seekerId'],
      });
      return [...new Set(rows.map((row) => row.seeker.userId))];
    },

    async listReportedJobs(query) {
      const prisma = getPrisma();
      const offset = (query.page - 1) * query.limit;
      const ids = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT j."id"
        FROM "jobs" j
        JOIN LATERAL (
          SELECT r."id", r."risk_level"
          FROM "job_risk_assessments" r
          WHERE r."job_id" = j."id"
          ORDER BY r."computed_at" DESC, r."id" DESC
          LIMIT 1
        ) latest ON TRUE
        WHERE j."status" = 'open'::"JobStatus"
          AND latest."risk_level" = 'high'::"RiskLevel"
          AND NOT EXISTS (
            SELECT 1
            FROM "audit_logs" al
            WHERE al."action" = 'risk.assessment_reviewed'
              AND al."entity" = 'job_risk_assessments'
              AND al."entity_id" = latest."id"
          )
        ORDER BY j."updated_at" DESC, j."id" DESC
        LIMIT ${query.limit} OFFSET ${offset}
      `);
      const countRows = await prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS count
        FROM "jobs" j
        JOIN LATERAL (
          SELECT r."id", r."risk_level"
          FROM "job_risk_assessments" r
          WHERE r."job_id" = j."id"
          ORDER BY r."computed_at" DESC, r."id" DESC
          LIMIT 1
        ) latest ON TRUE
        WHERE j."status" = 'open'::"JobStatus"
          AND latest."risk_level" = 'high'::"RiskLevel"
          AND NOT EXISTS (
            SELECT 1
            FROM "audit_logs" al
            WHERE al."action" = 'risk.assessment_reviewed'
              AND al."entity" = 'job_risk_assessments'
              AND al."entity_id" = latest."id"
          )
      `);
      const total = Number(countRows[0]?.count ?? 0);
      const jobIds = ids.map((row) => row.id);
      if (jobIds.length === 0) return { data: [], total };

      const rows = await prisma.job.findMany({
        where: { id: { in: jobIds } },
        include: moderationJobInclude,
      });
      const byId = new Map(
        rows.map((row) => [row.id, toModerationJobRecord(row as PrismaModerationJobShape)]),
      );
      const data = jobIds
        .map((id) => byId.get(id))
        .filter((job): job is JobModerationJobRecord => Boolean(job));
      return { data, total };
    },
  };
}
