import { AppError } from '@bridge/shared';
import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  CertificationRecord,
  CertificationWriteData,
  CompanyRecord,
  CompanyWriteData,
  DegreeLevel,
  EducationRecord,
  EducationWriteData,
  ExperienceRecord,
  ExperienceWriteData,
  JobType,
  ProfilesRepository,
  SeekerProfileRecord,
  SeekerSkillRecord,
  SeekerSkillWriteData,
  SkillCreateData,
  SkillRecord,
  SkillResource,
  SkillUpdateData,
  UpsertSeekerProfileData,
  VerificationStatus,
} from '@bridge/core/profiles';

interface PrismaUserEmail {
  email: string;
}

interface PrismaSeekerProfileShape {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  location: string | null;
  preferredJobType: string | null;
  expectedSalary: number | null;
  headline: string | null;
  isSearchable: boolean;
  createdAt: Date;
}

interface PrismaEducationShape {
  id: string;
  seekerId: string;
  institution: string;
  degree: string;
  major: string | null;
  startDate: Date | null;
  endDate: Date | null;
}

interface PrismaExperienceShape {
  id: string;
  seekerId: string;
  companyName: string;
  position: string;
  description: string | null;
  startDate: Date;
  endDate: Date | null;
}

interface PrismaCertificationShape {
  id: string;
  seekerId: string;
  name: string;
  issuer: string | null;
  issuedDate: Date | null;
  expiryDate: Date | null;
}

interface PrismaSkillShape {
  id: string;
  name: string;
  category: string | null;
  learningResources: unknown;
}

interface PrismaSeekerSkillShape {
  seekerId: string;
  skillId: string;
  level: number | null;
  years: { toString(): string } | number | null;
  skill: { name: string };
}

interface PrismaCompanyShape {
  id: string;
  ownerUserId: string;
  name: string;
  industry: string | null;
  location: string | null;
  description: string | null;
  logoUrl: string | null;
  verificationStatus: string;
  verificationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  owner?: PrismaUserEmail | null;
}

function prismaErrorCode(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

function toSeekerProfileRecord(row: PrismaSeekerProfileShape): SeekerProfileRecord {
  return {
    id: row.id,
    userId: row.userId,
    fullName: row.fullName,
    phone: row.phone,
    location: row.location,
    preferredJobType: (row.preferredJobType as JobType | null) ?? null,
    expectedSalary: row.expectedSalary,
    headline: row.headline,
    isSearchable: row.isSearchable,
    createdAt: row.createdAt,
  };
}

function toEducationRecord(row: PrismaEducationShape): EducationRecord {
  return {
    id: row.id,
    seekerId: row.seekerId,
    institution: row.institution,
    degree: row.degree as DegreeLevel,
    major: row.major,
    startDate: row.startDate,
    endDate: row.endDate,
  };
}

function toExperienceRecord(row: PrismaExperienceShape): ExperienceRecord {
  return {
    id: row.id,
    seekerId: row.seekerId,
    companyName: row.companyName,
    position: row.position,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
  };
}

function toCertificationRecord(row: PrismaCertificationShape): CertificationRecord {
  return {
    id: row.id,
    seekerId: row.seekerId,
    name: row.name,
    issuer: row.issuer,
    issuedDate: row.issuedDate,
    expiryDate: row.expiryDate,
  };
}

function toSkillResources(value: unknown): SkillResource[] | null {
  if (!Array.isArray(value)) return null;
  const resources: SkillResource[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.title !== 'string') continue;
    resources.push({
      title: record.title,
      ...(typeof record.url === 'string' ? { url: record.url } : {}),
      ...(typeof record.type === 'string' ? { type: record.type } : {}),
    });
  }
  return resources;
}

function toSkillRecord(row: PrismaSkillShape): SkillRecord {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    learningResources: toSkillResources(row.learningResources),
  };
}

function toSkillJsonInput(
  resources: SkillResource[] | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return resources === null
    ? Prisma.DbNull
    : (resources as unknown as Prisma.InputJsonValue);
}

function toSeekerSkillRecord(row: PrismaSeekerSkillShape): SeekerSkillRecord {
  return {
    seekerId: row.seekerId,
    skillId: row.skillId,
    skillName: row.skill.name,
    level: row.level,
    years: row.years === null ? null : Number(row.years),
  };
}

function toCompanyRecord(row: PrismaCompanyShape): CompanyRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    name: row.name,
    industry: row.industry,
    location: row.location,
    description: row.description,
    logoUrl: row.logoUrl ?? null,
    verificationStatus: row.verificationStatus as VerificationStatus,
    verificationReason: row.verificationReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ownerEmail: row.owner?.email ?? null,
  };
}

/**
 * Adapter Prisma untuk port `ProfilesRepository` (T-PRF-01..05).
 * Menerima provider client agar Prisma baru diinisialisasi saat route dipakai.
 */
export function createPrismaProfilesRepository(
  getPrisma: () => DatabaseClient,
): ProfilesRepository {
  return {
    async createEmptySeekerProfileIfMissing(input) {
      await getPrisma().seekerProfile.upsert({
        where: { userId: input.userId },
        create: {
          userId: input.userId,
          fullName: '',
          isSearchable: false,
          createdAt: input.createdAt,
        },
        update: {},
      });
    },

    async createEmptyCompanyIfMissing(input) {
      await getPrisma().company.upsert({
        where: { ownerUserId: input.ownerUserId },
        create: {
          ownerUserId: input.ownerUserId,
          name: '',
          createdAt: input.createdAt,
        },
        update: {},
      });
    },

    async findSeekerProfileByUserId(userId) {
      const row = await getPrisma().seekerProfile.findUnique({ where: { userId } });
      return row ? toSeekerProfileRecord(row) : null;
    },

    async findSeekerProfileById(id) {
      const row = await getPrisma().seekerProfile.findUnique({ where: { id } });
      return row ? toSeekerProfileRecord(row) : null;
    },

    async upsertSeekerProfile(userId, input: UpsertSeekerProfileData, createdAt) {
      const row = await getPrisma().seekerProfile.upsert({
        where: { userId },
        create: {
          userId,
          fullName: input.fullName,
          phone: input.phone,
          location: input.location,
          preferredJobType: input.preferredJobType,
          expectedSalary: input.expectedSalary,
          headline: input.headline,
          isSearchable: false,
          createdAt,
        },
        update: {
          fullName: input.fullName,
          phone: input.phone,
          location: input.location,
          preferredJobType: input.preferredJobType,
          expectedSalary: input.expectedSalary,
          headline: input.headline,
        },
      });
      return toSeekerProfileRecord(row);
    },

    async updateSeekerVisibility(userId, isSearchable) {
      const prisma = getPrisma();
      const existing = await prisma.seekerProfile.findUnique({ where: { userId } });
      if (!existing) return null;
      try {
        const row = await prisma.seekerProfile.update({
          where: { userId },
          data: { isSearchable },
        });
        return toSeekerProfileRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') return null;
        throw error;
      }
    },

    async listEducations(seekerId) {
      const rows = await getPrisma().education.findMany({ where: { seekerId } });
      return rows.map(toEducationRecord);
    },

    async findEducationById(id) {
      const row = await getPrisma().education.findUnique({ where: { id } });
      return row ? toEducationRecord(row) : null;
    },

    async createEducation(seekerId, input: EducationWriteData) {
      const row = await getPrisma().education.create({
        data: {
          seekerId,
          institution: input.institution,
          degree: input.degree,
          major: input.major,
          startDate: input.startDate,
          endDate: input.endDate,
        },
      });
      return toEducationRecord(row);
    },

    async updateEducation(id, input: EducationWriteData) {
      try {
        const row = await getPrisma().education.update({
          where: { id },
          data: {
            institution: input.institution,
            degree: input.degree,
            major: input.major,
            startDate: input.startDate,
            endDate: input.endDate,
          },
        });
        return toEducationRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Pendidikan tidak ditemukan');
        }
        throw error;
      }
    },

    async deleteEducation(id) {
      try {
        await getPrisma().education.delete({ where: { id } });
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Pendidikan tidak ditemukan');
        }
        throw error;
      }
    },

    async listExperiences(seekerId) {
      const rows = await getPrisma().experience.findMany({ where: { seekerId } });
      return rows.map(toExperienceRecord);
    },

    async findExperienceById(id) {
      const row = await getPrisma().experience.findUnique({ where: { id } });
      return row ? toExperienceRecord(row) : null;
    },

    async createExperience(seekerId, input: ExperienceWriteData) {
      const row = await getPrisma().experience.create({
        data: {
          seekerId,
          companyName: input.companyName,
          position: input.position,
          description: input.description,
          startDate: input.startDate,
          endDate: input.endDate,
        },
      });
      return toExperienceRecord(row);
    },

    async updateExperience(id, input: ExperienceWriteData) {
      try {
        const row = await getPrisma().experience.update({
          where: { id },
          data: {
            companyName: input.companyName,
            position: input.position,
            description: input.description,
            startDate: input.startDate,
            endDate: input.endDate,
          },
        });
        return toExperienceRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Pengalaman tidak ditemukan');
        }
        throw error;
      }
    },

    async deleteExperience(id) {
      try {
        await getPrisma().experience.delete({ where: { id } });
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Pengalaman tidak ditemukan');
        }
        throw error;
      }
    },

    async listCertifications(seekerId) {
      const rows = await getPrisma().certification.findMany({ where: { seekerId } });
      return rows.map(toCertificationRecord);
    },

    async findCertificationById(id) {
      const row = await getPrisma().certification.findUnique({ where: { id } });
      return row ? toCertificationRecord(row) : null;
    },

    async createCertification(seekerId, input: CertificationWriteData) {
      const row = await getPrisma().certification.create({
        data: {
          seekerId,
          name: input.name,
          issuer: input.issuer,
          issuedDate: input.issuedDate,
          expiryDate: input.expiryDate,
        },
      });
      return toCertificationRecord(row);
    },

    async updateCertification(id, input: CertificationWriteData) {
      try {
        const row = await getPrisma().certification.update({
          where: { id },
          data: {
            name: input.name,
            issuer: input.issuer,
            issuedDate: input.issuedDate,
            expiryDate: input.expiryDate,
          },
        });
        return toCertificationRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Sertifikasi tidak ditemukan');
        }
        throw error;
      }
    },

    async deleteCertification(id) {
      try {
        await getPrisma().certification.delete({ where: { id } });
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('Sertifikasi tidak ditemukan');
        }
        throw error;
      }
    },

    async searchSkills(query) {
      const prisma = getPrisma();
      const q = query.q?.trim();
      const where: Prisma.SkillWhereInput = q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { category: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {};
      const skip = (query.page - 1) * query.limit;
      const [rows, total] = await Promise.all([
        prisma.skill.findMany({
          where,
          orderBy: { name: 'asc' },
          skip,
          take: query.limit,
        }),
        prisma.skill.count({ where }),
      ]);
      return { data: rows.map(toSkillRecord), total };
    },

    async findSkillById(id) {
      const row = await getPrisma().skill.findUnique({ where: { id } });
      return row ? toSkillRecord(row) : null;
    },

    async findSkillByNameCaseInsensitive(name) {
      const row = await getPrisma().skill.findFirst({
        where: { name: { equals: name, mode: 'insensitive' } },
      });
      return row ? toSkillRecord(row) : null;
    },

    async findSkillsByIds(ids) {
      if (ids.length === 0) return [];
      const rows = await getPrisma().skill.findMany({ where: { id: { in: ids } } });
      return rows.map(toSkillRecord);
    },

    async createSkill(input: SkillCreateData) {
      try {
        const row = await getPrisma().skill.create({
          data: {
            name: input.name,
            category: input.category,
            learningResources: toSkillJsonInput(input.learningResources),
          },
        });
        return toSkillRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2002') {
          throw AppError.conflict('Nama skill sudah ada');
        }
        throw error;
      }
    },

    async updateSkill(id, input: SkillUpdateData) {
      const data: Prisma.SkillUpdateInput = { name: input.name };
      if (input.category !== undefined) {
        data.category = input.category;
      }
      if (input.learningResources !== undefined) {
        data.learningResources = toSkillJsonInput(input.learningResources);
      }
      try {
        const row = await getPrisma().skill.update({ where: { id }, data });
        return toSkillRecord(row);
      } catch (error) {
        const code = prismaErrorCode(error);
        if (code === 'P2002') {
          throw AppError.conflict('Nama skill sudah ada');
        }
        if (code === 'P2025') {
          throw AppError.notFound('Skill tidak ditemukan');
        }
        throw error;
      }
    },

    async deleteSkill(id) {
      try {
        await getPrisma().skill.delete({ where: { id } });
      } catch (error) {
        const code = prismaErrorCode(error);
        if (code === 'P2003') {
          throw AppError.conflict('Skill sedang digunakan dan tidak dapat dihapus');
        }
        if (code === 'P2025') {
          throw AppError.notFound('Skill tidak ditemukan');
        }
        throw error;
      }
    },

    async countSkillUsage(id) {
      const prisma = getPrisma();
      const [seekerCount, jobCount] = await Promise.all([
        prisma.seekerSkill.count({ where: { skillId: id } }),
        prisma.jobSkill.count({ where: { skillId: id } }),
      ]);
      return seekerCount + jobCount;
    },

    async listSeekerSkills(seekerId) {
      const rows = await getPrisma().seekerSkill.findMany({
        where: { seekerId },
        include: { skill: { select: { name: true } } },
      });
      return rows.map(toSeekerSkillRecord);
    },

    async replaceSeekerSkills(seekerId, items: SeekerSkillWriteData[]) {
      try {
        return await getPrisma().$transaction(async (tx) => {
          await tx.seekerSkill.deleteMany({ where: { seekerId } });
          if (items.length > 0) {
            await tx.seekerSkill.createMany({
              data: items.map((item) => ({
                seekerId,
                skillId: item.skillId,
                level: item.level,
                years: item.years,
              })),
            });
          }
          const rows = await tx.seekerSkill.findMany({
            where: { seekerId },
            include: { skill: { select: { name: true } } },
          });
          return rows.map(toSeekerSkillRecord);
        });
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
        throw error;
      }
    },

    async findCompanyByOwnerUserId(ownerUserId) {
      const row = await getPrisma().company.findUnique({
        where: { ownerUserId },
        include: { owner: { select: { email: true } } },
      });
      return row ? toCompanyRecord(row) : null;
    },

    async findCompanyById(id) {
      const row = await getPrisma().company.findUnique({
        where: { id },
        include: { owner: { select: { email: true } } },
      });
      return row ? toCompanyRecord(row) : null;
    },

    async upsertCompany(ownerUserId, input: CompanyWriteData, createdAt) {
      const row = await getPrisma().company.upsert({
        where: { ownerUserId },
        create: {
          ownerUserId,
          name: input.name,
          industry: input.industry,
          location: input.location,
          description: input.description,
          createdAt,
        },
        update: {
          name: input.name,
          industry: input.industry,
          location: input.location,
          description: input.description,
        },
        include: { owner: { select: { email: true } } },
      });
      return toCompanyRecord(row);
    },

    async updateCompanyLogo(ownerUserId, logoUrl, updatedAt) {
      try {
        const row = await getPrisma().company.update({
          where: { ownerUserId },
          data: { logoUrl, updatedAt },
          include: { owner: { select: { email: true } } },
        });
        return toCompanyRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') return null;
        throw error;
      }
    },

    async updateCompanyVerification(id, input) {
      const row = await getPrisma().company.update({
        where: { id },
        data: {
          verificationStatus: input.status,
          verificationReason: input.reason,
        },
        include: { owner: { select: { email: true } } },
      });
      return toCompanyRecord(row);
    },

    async listCompanies(filter) {
      const prisma = getPrisma();
      const where: Prisma.CompanyWhereInput = filter.status
        ? { verificationStatus: filter.status }
        : {};
      const skip = (filter.page - 1) * filter.limit;
      const [rows, total] = await Promise.all([
        prisma.company.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          skip,
          take: filter.limit,
          include: { owner: { select: { email: true } } },
        }),
        prisma.company.count({ where }),
      ]);
      return { data: rows.map(toCompanyRecord), total };
    },

    async hasSeekerAppliedToCompanyJob(seekerProfileId, hrUserId) {
      const count = await getPrisma().application.count({
        where: {
          seekerId: seekerProfileId,
          job: { company: { ownerUserId: hrUserId } },
        },
      });
      return count > 0;
    },
  };
}
