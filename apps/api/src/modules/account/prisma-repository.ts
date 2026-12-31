import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  AccountDataExport,
  AccountRepository,
  AccountUserRecord,
  PurgeAccountInput,
  PurgeAccountResult,
} from '@bridge/auth';

function iso(value: Date): string {
  return value.toISOString();
}

function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function toAccountUser(user: {
  id: string;
  email: string;
  passwordHash: string;
  role: string;
  deletedAt: Date | null;
  disabledAt: Date | null;
  consentAt: Date;
  createdAt: Date;
}): AccountUserRecord {
  return {
    id: user.id,
    email: user.email,
    passwordHash: user.passwordHash,
    role: user.role as AccountUserRecord['role'],
    deletedAt: user.deletedAt ?? null,
    disabledAt: user.disabledAt ?? null,
    consentAt: user.consentAt,
    createdAt: user.createdAt,
  };
}

/**
 * Adapter Prisma untuk penghapusan akun & ekspor data (T-AUT-08).
 */
export function createPrismaAccountRepository(
  getPrisma: () => DatabaseClient,
): AccountRepository {
  return {
    async findUserById(id) {
      const user = await getPrisma().user.findUnique({ where: { id } });
      return user ? toAccountUser(user) : null;
    },

    async findProfileNameByUserId(userId) {
      const profile = await getPrisma().seekerProfile.findUnique({
        where: { userId },
        select: { fullName: true },
      });
      return profile?.fullName ?? null;
    },

    async getExportData(userId, exportedAt): Promise<AccountDataExport | null> {
      const prisma = getPrisma();
      const user = await prisma.user.findUnique({ where: { id: userId } });
      if (!user || user.deletedAt !== null) return null;

      const [profileRow, companyRow] = await Promise.all([
        prisma.seekerProfile.findUnique({
          where: { userId },
          include: {
            educations: true,
            experiences: true,
            certifications: true,
            seekerSkills: {
              include: { skill: { select: { name: true } } },
            },
            cvs: { orderBy: { createdAt: 'desc' } },
            applications: {
              include: {
                job: {
                  select: {
                    title: true,
                    company: { select: { name: true } },
                  },
                },
                history: { orderBy: { changedAt: 'asc' } },
              },
              orderBy: { appliedAt: 'desc' },
            },
          },
        }),
        prisma.company.findUnique({
          where: { ownerUserId: userId },
          include: { jobs: { orderBy: { createdAt: 'desc' } } },
        }),
      ]);

      const employerApplications = companyRow
        ? await prisma.application.findMany({
            where: { job: { companyId: companyRow.id } },
            include: {
              job: { select: { title: true } },
              seeker: { select: { fullName: true } },
              history: { orderBy: { changedAt: 'asc' } },
            },
            orderBy: { appliedAt: 'desc' },
          })
        : [];

      return {
        exported_at: iso(exportedAt),
        account: {
          id: user.id,
          email: user.email,
          role: user.role,
          consent_at: iso(user.consentAt),
          created_at: iso(user.createdAt),
        },
        consent: {
          consent_at: iso(user.consentAt),
          granted: true,
        },
        profile: profileRow
          ? {
              id: profileRow.id,
              user_id: profileRow.userId,
              full_name: profileRow.fullName,
              phone: profileRow.phone,
              location: profileRow.location,
              preferred_job_type: profileRow.preferredJobType,
              expected_salary: profileRow.expectedSalary,
              headline: profileRow.headline,
              is_searchable: profileRow.isSearchable,
              created_at: iso(profileRow.createdAt),
            }
          : null,
        company: companyRow
          ? {
              id: companyRow.id,
              owner_user_id: companyRow.ownerUserId,
              name: companyRow.name,
              industry: companyRow.industry,
              location: companyRow.location,
              description: companyRow.description,
              verification_status: companyRow.verificationStatus,
              created_at: iso(companyRow.createdAt),
            }
          : null,
        educations: profileRow
          ? profileRow.educations.map((row) => ({
              id: row.id,
              institution: row.institution,
              degree: row.degree,
              major: row.major,
              start_date: dateOnly(row.startDate),
              end_date: dateOnly(row.endDate),
            }))
          : [],
        experiences: profileRow
          ? profileRow.experiences.map((row) => ({
              id: row.id,
              company_name: row.companyName,
              position: row.position,
              description: row.description,
              start_date: dateOnly(row.startDate) ?? '',
              end_date: dateOnly(row.endDate),
            }))
          : [],
        certifications: profileRow
          ? profileRow.certifications.map((row) => ({
              id: row.id,
              name: row.name,
              issuer: row.issuer,
              issued_date: dateOnly(row.issuedDate),
              expiry_date: dateOnly(row.expiryDate),
            }))
          : [],
        skills: profileRow
          ? profileRow.seekerSkills.map((row) => ({
              skill_id: row.skillId,
              name: row.skill.name,
              level: row.level,
              years: row.years === null ? null : Number(row.years),
            }))
          : [],
        cvs: profileRow
          ? profileRow.cvs.map((row) => ({
              id: row.id,
              source: row.source,
              parse_status: row.parseStatus,
              parsed_data: row.parsedData ?? null,
              created_at: iso(row.createdAt),
            }))
          : [],
        applications: profileRow
          ? profileRow.applications.map((row) => ({
              id: row.id,
              job_id: row.jobId,
              job_title: row.job.title,
              company_name: row.job.company.name,
              cv_id: row.cvId,
              cover_letter: row.coverLetter,
              status: row.status,
              applied_at: iso(row.appliedAt),
              history: row.history.map((item) => ({
                id: item.id,
                status: item.status,
                note: item.note,
                changed_at: iso(item.changedAt),
              })),
            }))
          : employerApplications.map((row) => ({
              id: row.id,
              job_id: row.jobId,
              job_title: row.job.title,
              company_name: companyRow?.name ?? null,
              cv_id: row.cvId,
              cover_letter: row.coverLetter,
              status: row.status,
              applied_at: iso(row.appliedAt),
              applicant_name: row.seeker.fullName,
              history: row.history.map((item) => ({
                id: item.id,
                status: item.status,
                note: item.note,
                changed_at: iso(item.changedAt),
              })),
            })),
        jobs: companyRow
          ? companyRow.jobs.map((job) => ({
              id: job.id,
              title: job.title,
              status: job.status,
              job_type: job.jobType,
              location: job.location,
              is_remote: job.isRemote,
              created_at: iso(job.createdAt),
              published_at: job.publishedAt ? iso(job.publishedAt) : null,
            }))
          : [],
      };
    },

    async purgeUser(input: PurgeAccountInput): Promise<PurgeAccountResult> {
      return getPrisma().$transaction(async (tx) => {
        const profile = await tx.seekerProfile.findUnique({
          where: { userId: input.userId },
          select: { id: true },
        });

        let cvFileKeys: string[] = [];
        if (profile) {
          const cvs = await tx.cv.findMany({
            where: { seekerId: profile.id, fileUrl: { not: null } },
            select: { fileUrl: true },
          });
          cvFileKeys = cvs
            .map((row) => row.fileUrl)
            .filter((key): key is string => typeof key === 'string' && key.length > 0);

          await tx.education.deleteMany({ where: { seekerId: profile.id } });
          await tx.experience.deleteMany({ where: { seekerId: profile.id } });
          await tx.certification.deleteMany({ where: { seekerId: profile.id } });
          await tx.seekerSkill.deleteMany({ where: { seekerId: profile.id } });
          await tx.applicationDraft.deleteMany({ where: { seekerId: profile.id } });
          await tx.application.updateMany({
            where: { seekerId: profile.id },
            data: { coverLetter: null },
          });
          await tx.cvClaim.deleteMany({
            where: { cv: { seekerId: profile.id } },
          });
          await tx.cv.updateMany({
            where: { seekerId: profile.id },
            data: {
              deletedAt: input.now,
              fileUrl: null,
              parsedData: Prisma.DbNull,
            },
          });
          await tx.seekerProfile.update({
            where: { userId: input.userId },
            data: {
              fullName: 'Pengguna Dihapus',
              phone: null,
              location: null,
              preferredJobType: null,
              expectedSalary: null,
              headline: null,
              isSearchable: false,
            },
          });
        }

        const closedJobNotices: Array<{ userId: string; jobId: string; jobTitle: string }> = [];
        const company = await tx.company.findUnique({
          where: { ownerUserId: input.userId },
          select: { id: true },
        });
        if (company) {
          const openJobs = await tx.job.findMany({
            where: { companyId: company.id, status: 'open' },
            select: { id: true, title: true },
          });
          const openJobIds = openJobs.map((job) => job.id);
          if (openJobIds.length > 0) {
            const activeApplications = await tx.application.findMany({
              where: {
                jobId: { in: openJobIds },
                status: { in: ['submitted', 'screening', 'interview'] },
              },
              select: {
                jobId: true,
                seeker: { select: { userId: true } },
              },
            });
            const jobTitleById = new Map(openJobs.map((job) => [job.id, job.title]));
            const seen = new Set<string>();
            for (const application of activeApplications) {
              const key = `${application.jobId}:${application.seeker.userId}`;
              if (seen.has(key)) continue;
              seen.add(key);
              const jobTitle = jobTitleById.get(application.jobId);
              if (!jobTitle) continue;
              closedJobNotices.push({
                userId: application.seeker.userId,
                jobId: application.jobId,
                jobTitle,
              });
            }
          }
          await tx.job.updateMany({
            where: { companyId: company.id, status: 'open' },
            data: { status: 'closed', updatedAt: input.now },
          });
          await tx.company.update({
            where: { id: company.id },
            data: {
              name: 'Perusahaan Dihapus',
              industry: null,
              location: null,
              description: null,
              verificationStatus: 'rejected',
              verificationReason: null,
            },
          });
        }

        await tx.notification.deleteMany({
          where: { userId: input.userId },
        });
        await tx.refreshToken.updateMany({
          where: { userId: input.userId, revokedAt: null },
          data: { revokedAt: input.now },
        });
        await tx.passwordResetToken.updateMany({
          where: { userId: input.userId, usedAt: null },
          data: { usedAt: input.now },
        });

        // Pelestarian log tanpa PII (AC-17, NFR-PRV-04): hanya user_id yang di-NULL-kan.
        await tx.auditLog.updateMany({
          where: { userId: input.userId },
          data: { userId: null },
        });

        await tx.user.update({
          where: { id: input.userId },
          data: {
            deletedAt: input.now,
            email: input.anonymizedEmail,
            passwordHash: input.anonymizedPasswordHash,
          },
        });

        return { cvFileKeys, closedJobNotices };
      });
    },
  };
}
