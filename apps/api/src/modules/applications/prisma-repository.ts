import { AppError } from '@bridge/shared';
import { Prisma, type DatabaseClient } from '@bridge/database';
import {
  normalizeDraftContent,
  normalizeDraftDiff,
  type ApplicantListRecord,
  type ApplicationDraftRecord,
  type ApplicationRecord,
  type ApplicationStatus,
  type ApplicationWithRelations,
  type ApplicationsRepository,
  type ApplicationCvRecord,
  type ApplicationJobRecord,
  type ApplicationProfileRecord,
  type CvClaimRecord,
  type DraftStatus,
  type SeekerIdentityRecord,
} from '@bridge/core/applications';

function prismaErrorCode(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

const applicationWithRelationsInclude = {
  job: {
    select: {
      id: true,
      title: true,
      companyId: true,
      status: true,
      company: { select: { name: true, ownerUserId: true } },
    },
  },
  seeker: {
    select: {
      id: true,
      userId: true,
      fullName: true,
      user: { select: { email: true } },
    },
  },
  history: {
    orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.ApplicationInclude;

const draftSelect = {
  id: true,
  jobId: true,
  seekerId: true,
  cvId: true,
  content: true,
  diff: true,
  status: true,
  createdAt: true,
  approvedAt: true,
} satisfies Prisma.ApplicationDraftSelect;

type DraftRow = Prisma.ApplicationDraftGetPayload<{ select: typeof draftSelect }>;

function toApplicationRecord(row: {
  id: string;
  jobId: string;
  seekerId: string;
  cvId: string;
  coverLetter: string | null;
  expectedSalary: number | null;
  status: ApplicationStatus | string;
  appliedAt: Date;
}): ApplicationRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    seekerId: row.seekerId,
    cvId: row.cvId,
    coverLetter: row.coverLetter,
    expectedSalary: row.expectedSalary ?? null,
    status: row.status as ApplicationStatus,
    appliedAt: row.appliedAt,
  };
}

function toClaimRecord(row: {
  id: string;
  cvId: string;
  claimType: string;
  claimText: string;
  status: string;
  proofUrl: string | null;
  verifiedAt: Date | null;
  createdAt: Date;
}): CvClaimRecord {
  return {
    id: row.id,
    cvId: row.cvId,
    claimType: row.claimType,
    claimText: row.claimText,
    status: row.status,
    proofUrl: row.proofUrl,
    verifiedAt: row.verifiedAt,
    createdAt: row.createdAt,
  };
}

function toDraftRecord(row: DraftRow): ApplicationDraftRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    seekerId: row.seekerId,
    cvId: row.cvId,
    content: normalizeDraftContent(row.content),
    diff: normalizeDraftDiff(row.diff),
    status: row.status as DraftStatus,
    createdAt: row.createdAt,
    approvedAt: row.approvedAt,
  };
}

function toApplicationWithRelations(
  row: Prisma.ApplicationGetPayload<{ include: typeof applicationWithRelationsInclude }>,
): ApplicationWithRelations {
  return {
    application: toApplicationRecord(row),
    job: {
      id: row.job.id,
      title: row.job.title,
      companyId: row.job.companyId,
      companyName: row.job.company.name,
      companyOwnerUserId: row.job.company.ownerUserId,
      status: row.job.status,
    },
    seeker: {
      seekerId: row.seeker.id,
      userId: row.seeker.userId,
      email: row.seeker.user.email,
      fullName: row.seeker.fullName,
    },
    history: row.history.map((item) => ({
      id: item.id,
      applicationId: item.applicationId,
      status: item.status as ApplicationStatus,
      changedBy: item.changedBy,
      note: item.note,
      changedAt: item.changedAt,
    })),
  };
}

function toCvRecord(row: {
  id: string;
  seekerId: string;
  source: string;
  parseStatus: string;
  fileUrl: string | null;
  fileName: string | null;
  parsedData: unknown | null;
  deletedAt: Date | null;
  createdAt: Date;
}): ApplicationCvRecord {
  return {
    id: row.id,
    seekerId: row.seekerId,
    source: row.source,
    parseStatus: row.parseStatus,
    fileUrl: row.fileUrl,
    fileName: row.fileName ?? null,
    parsedData: row.parsedData ?? null,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
  };
}

/**
 * Adapter Prisma modul Lamaran (TRD-06): applications, riwayat status,
 * application_drafts, ditambah pembacaan data profil/CV/claim/matching yang
 * dibutuhkan autofill dan daftar pelamar HR. Port `@bridge/core/applications`
 * tetap bebas Prisma.
 */
export function createPrismaApplicationsRepository(
  getPrisma: () => DatabaseClient,
): ApplicationsRepository {
  return {
    async findJobById(jobId: string): Promise<ApplicationJobRecord | null> {
      const row = await getPrisma().job.findUnique({
        where: { id: jobId },
        select: {
          id: true,
          title: true,
          companyId: true,
          status: true,
          company: { select: { name: true, ownerUserId: true } },
        },
      });
      return row
        ? {
            id: row.id,
            title: row.title,
            companyId: row.companyId,
            companyName: row.company.name,
            companyOwnerUserId: row.company.ownerUserId,
            status: row.status,
          }
        : null;
    },

    async findSeekerIdentityByUserId(userId: string): Promise<SeekerIdentityRecord | null> {
      const row = await getPrisma().seekerProfile.findUnique({
        where: { userId },
        select: {
          id: true,
          userId: true,
          fullName: true,
          user: { select: { email: true } },
        },
      });
      return row
        ? {
            seekerId: row.id,
            userId: row.userId,
            email: row.user.email,
            fullName: row.fullName,
          }
        : null;
    },

    async findSeekerProfileById(seekerId: string): Promise<ApplicationProfileRecord | null> {
      const row = await getPrisma().seekerProfile.findUnique({
        where: { id: seekerId },
        select: {
          id: true,
          userId: true,
          fullName: true,
          phone: true,
          location: true,
          headline: true,
          preferredJobType: true,
          expectedSalary: true,
          educations: {
            select: {
              institution: true,
              degree: true,
              major: true,
              startDate: true,
              endDate: true,
            },
            orderBy: [{ startDate: 'desc' }],
          },
          experiences: {
            select: {
              companyName: true,
              position: true,
              description: true,
              startDate: true,
              endDate: true,
            },
            orderBy: [{ startDate: 'desc' }],
          },
          certifications: {
            select: {
              name: true,
              issuer: true,
              issuedDate: true,
              expiryDate: true,
            },
          },
          seekerSkills: {
            select: {
              level: true,
              years: true,
              skill: { select: { name: true } },
            },
          },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        userId: row.userId,
        fullName: row.fullName,
        phone: row.phone,
        location: row.location,
        headline: row.headline,
        preferredJobType: row.preferredJobType,
        expectedSalary: row.expectedSalary,
        educations: row.educations,
        experiences: row.experiences,
        certifications: row.certifications,
        skills: row.seekerSkills.map((item) => ({
          name: item.skill.name,
          level: item.level,
          years: item.years === null ? null : Number(item.years),
        })),
      };
    },

    async findCvById(cvId: string): Promise<ApplicationCvRecord | null> {
      const row = await getPrisma().cv.findUnique({
        where: { id: cvId },
        select: {
          id: true,
          seekerId: true,
          source: true,
          parseStatus: true,
          fileUrl: true,
          fileName: true,
          parsedData: true,
          deletedAt: true,
          createdAt: true,
        },
      });
      return row ? toCvRecord(row) : null;
    },

    async listCvsBySeekerId(seekerId: string): Promise<ApplicationCvRecord[]> {
      const rows = await getPrisma().cv.findMany({
        where: { seekerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          seekerId: true,
          source: true,
          parseStatus: true,
          fileUrl: true,
          fileName: true,
          parsedData: true,
          deletedAt: true,
          createdAt: true,
        },
      });
      return rows.map(toCvRecord);
    },

    async listCvClaimsByCvId(cvId: string): Promise<CvClaimRecord[]> {
      const rows = await getPrisma().cvClaim.findMany({
        where: { cvId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          cvId: true,
          claimType: true,
          claimText: true,
          status: true,
          proofUrl: true,
          verifiedAt: true,
          createdAt: true,
        },
      });
      return rows.map(toClaimRecord);
    },

    async findApplicationByJobAndSeeker(
      jobId: string,
      seekerId: string,
    ): Promise<ApplicationRecord | null> {
      const row = await getPrisma().application.findUnique({
        where: { jobId_seekerId: { jobId, seekerId } },
        select: {
          id: true,
          jobId: true,
          seekerId: true,
          cvId: true,
          coverLetter: true,
          expectedSalary: true,
          status: true,
          appliedAt: true,
        },
      });
      return row ? toApplicationRecord(row) : null;
    },

    async createApplicationWithHistory(input) {
      try {
        return await getPrisma().$transaction(async (tx) => {
          const created = await tx.application.create({
            data: {
              jobId: input.jobId,
              seekerId: input.seekerId,
              cvId: input.cvId,
              coverLetter: input.coverLetter,
              expectedSalary: input.expectedSalary,
              status: 'submitted',
              appliedAt: input.appliedAt,
            },
            select: {
              id: true,
              jobId: true,
              seekerId: true,
              cvId: true,
              coverLetter: true,
              expectedSalary: true,
              status: true,
              appliedAt: true,
            },
          });
          await tx.applicationStatusHistory.create({
            data: {
              applicationId: created.id,
              status: 'submitted',
              changedAt: input.appliedAt,
            },
          });
          return toApplicationRecord(created);
        });
      } catch (error) {
        if (
          prismaErrorCode(error) === 'P2002' ||
          (error instanceof Error && error.message.includes('applications_job_id_seeker_id_key'))
        ) {
          throw new AppError('CONFLICT', 'Anda sudah pernah melamar ke lowongan ini', {
            status: 409,
            details: [
              {
                field: 'job_id',
                code: 'DUPLICATE_APPLICATION',
                message: 'Hanya satu lamaran diperbolehkan per lowongan',
              },
            ],
          });
        }
        throw error;
      }
    },

    async findApplicationById(id: string): Promise<ApplicationWithRelations | null> {
      const row = await getPrisma().application.findUnique({
        where: { id },
        include: applicationWithRelationsInclude,
      });
      return row ? toApplicationWithRelations(row) : null;
    },

    async listApplicationsBySeeker(seekerId, query) {
      const prisma = getPrisma();
      const skip = (query.page - 1) * query.limit;
      const [rows, total] = await Promise.all([
        prisma.application.findMany({
          where: { seekerId },
          orderBy: [{ appliedAt: 'desc' }, { id: 'asc' }],
          skip,
          take: query.limit,
          include: {
            job: {
              select: {
                title: true,
                location: true,
                company: { select: { name: true } },
              },
            },
            cv: { select: { fileName: true } },
            history: { orderBy: [{ changedAt: 'desc' }, { id: 'desc' }] },
          },
        }),
        prisma.application.count({ where: { seekerId } }),
      ]);
      const jobIds = [...new Set(rows.map((row) => row.jobId))];
      const matchRows =
        jobIds.length > 0
          ? await prisma.matchResult.findMany({
              where: { seekerId, jobId: { in: jobIds } },
              select: { jobId: true, totalScore: true },
            })
          : [];
      const fitScoreByJob = new Map(
        matchRows.map((row) => [row.jobId, Number(row.totalScore)]),
      );
      return {
        data: rows.map((row) => ({
          application: toApplicationRecord(row),
          jobTitle: row.job.title,
          companyName: row.job.company.name,
          location: row.job.location,
          cvFileName: row.cv.fileName ?? null,
          fitScore: fitScoreByJob.get(row.jobId) ?? null,
          history: row.history.map((item) => ({
            id: item.id,
            applicationId: item.applicationId,
            status: item.status as ApplicationStatus,
            changedBy: item.changedBy,
            note: item.note,
            changedAt: item.changedAt,
          })),
        })),
        total,
      };
    },

    async updateApplicationStatus(input) {
      return getPrisma().$transaction(async (tx) => {
        await tx.application.update({
          where: { id: input.applicationId },
          data: { status: input.status },
        });
        await tx.applicationStatusHistory.create({
          data: {
            applicationId: input.applicationId,
            status: input.status,
            changedBy: input.changedBy,
            note: input.note,
            changedAt: input.changedAt,
          },
        });
        const updated = await tx.application.findUniqueOrThrow({
          where: { id: input.applicationId },
          include: applicationWithRelationsInclude,
        });
        return toApplicationWithRelations(updated);
      });
    },

    async listJobApplicants(jobId, query) {
      const prisma = getPrisma();
      const skip = (query.page - 1) * query.limit;
      const [rows, total] = await Promise.all([
        prisma.application.findMany({
          where: { jobId },
          orderBy: [{ appliedAt: 'desc' }, { id: 'asc' }],
          skip,
          take: query.limit,
          include: {
            seeker: {
              select: {
                id: true,
                fullName: true,
                headline: true,
                location: true,
                preferredJobType: true,
                expectedSalary: true,
              },
            },
            cv: { select: { id: true, fileUrl: true } },
          },
        }),
        prisma.application.count({ where: { jobId } }),
      ]);

      const cvIds = [...new Set(rows.map((row) => row.cvId))];
      const seekerIds = [...new Set(rows.map((row) => row.seekerId))];
      const [claimRows, matchRows] = await Promise.all([
        cvIds.length > 0
          ? prisma.cvClaim.findMany({
              where: { cvId: { in: cvIds } },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              select: {
                id: true,
                cvId: true,
                claimType: true,
                claimText: true,
                status: true,
                proofUrl: true,
                verifiedAt: true,
                createdAt: true,
              },
            })
          : Promise.resolve([]),
        seekerIds.length > 0
          ? prisma.matchResult.findMany({
              where: { jobId, seekerId: { in: seekerIds } },
              select: {
                jobId: true,
                seekerId: true,
                totalScore: true,
                coverage: true,
                mandatoryStatus: true,
                summary: true,
                modelVersion: true,
                computedAt: true,
              },
            })
          : Promise.resolve([]),
      ]);

      const claimsByCv = new Map<string, CvClaimRecord[]>();
      for (const claim of claimRows) {
        const list = claimsByCv.get(claim.cvId) ?? [];
        list.push(toClaimRecord(claim));
        claimsByCv.set(claim.cvId, list);
      }
      const resultBySeeker = new Map(
        matchRows.map((row) => [
          row.seekerId,
          {
            jobId: row.jobId,
            seekerId: row.seekerId,
            totalScore: Number(row.totalScore),
            coverage: Number(row.coverage),
            mandatoryStatus: row.mandatoryStatus,
            summary: row.summary,
            modelVersion: row.modelVersion,
            computedAt: row.computedAt,
          },
        ]),
      );

      const data: ApplicantListRecord[] = rows.map((row) => ({
        application: toApplicationRecord(row),
        seeker: {
          id: row.seeker.id,
          fullName: row.seeker.fullName,
          headline: row.seeker.headline,
          location: row.seeker.location,
          preferredJobType: row.seeker.preferredJobType,
          expectedSalary: row.seeker.expectedSalary,
        },
        matchResult: resultBySeeker.get(row.seekerId) ?? null,
        claims: claimsByCv.get(row.cvId) ?? [],
        cvFileKey: row.cv.fileUrl,
      }));

      return { data, total };
    },

    async createApplicationDraft(input): Promise<ApplicationDraftRecord> {
      const row = await getPrisma().applicationDraft.create({
        data: {
          jobId: input.jobId,
          seekerId: input.seekerId,
          cvId: input.cvId,
          content: input.content as Prisma.InputJsonValue,
          diff: input.diff as Prisma.InputJsonValue,
          status: 'pending_review',
          createdAt: input.createdAt,
        },
        select: draftSelect,
      });
      return toDraftRecord(row);
    },

    async findApplicationDraftById(id: string): Promise<ApplicationDraftRecord | null> {
      const row = await getPrisma().applicationDraft.findUnique({
        where: { id },
        select: draftSelect,
      });
      return row ? toDraftRecord(row) : null;
    },

    async updateApplicationDraft(id, input) {
      try {
        const row = await getPrisma().applicationDraft.update({
          where: { id },
          data: {
            content: input.content as Prisma.InputJsonValue,
            diff: input.diff as Prisma.InputJsonValue,
            status: input.status,
            approvedAt: input.approvedAt,
          },
          select: draftSelect,
        });
        return toDraftRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Draf lamaran tidak ditemukan');
        }
        throw error;
      }
    },
  };
}
