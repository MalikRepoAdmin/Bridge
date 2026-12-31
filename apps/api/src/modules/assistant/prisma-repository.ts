import type { DatabaseClient } from '@bridge/database';
import type { SkillResourceSuggestion } from '@bridge/core/agent';
import type {
  AssistantCertificationRecord,
  AssistantCvRecord,
  AssistantEducationRecord,
  AssistantExperienceRecord,
  AssistantJobRecord,
  AssistantProfileRecord,
  AssistantRepository,
  AssistantSeekerSkill,
} from '@bridge/core/assistant';

function dateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function toSkillResources(value: unknown): SkillResourceSuggestion[] | null {
  if (!Array.isArray(value)) return null;
  const resources: SkillResourceSuggestion[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.title !== 'string' || record.title.trim().length === 0) continue;
    resources.push({
      title: record.title,
      ...(typeof record.url === 'string' ? { url: record.url } : {}),
      ...(typeof record.type === 'string' ? { type: record.type } : {}),
    });
  }
  return resources.length > 0 ? resources : null;
}

function toCvRecord(row: {
  id: string;
  seekerId: string;
  parseStatus: string;
  deletedAt: Date | null;
  parsedData: unknown;
}): AssistantCvRecord {
  return {
    id: row.id,
    seekerId: row.seekerId,
    parseStatus: row.parseStatus as AssistantCvRecord['parseStatus'],
    deletedAt: row.deletedAt ?? null,
    parsedData: row.parsedData ?? null,
  };
}

export function createPrismaAssistantRepository(
  getPrisma: () => DatabaseClient,
): AssistantRepository {
  return {
    async findSeekerProfileByUserId(userId): Promise<AssistantProfileRecord | null> {
      const row = await getPrisma().seekerProfile.findUnique({ where: { userId } });
      if (!row) return null;
      return {
        id: row.id,
        userId: row.userId,
        fullName: row.fullName,
        phone: row.phone,
        location: row.location,
        preferredJobType: row.preferredJobType,
        expectedSalary: row.expectedSalary,
        headline: row.headline,
      };
    },

    async listSeekerSkills(seekerId): Promise<AssistantSeekerSkill[]> {
      const rows = await getPrisma().seekerSkill.findMany({
        where: { seekerId },
        include: { skill: { select: { name: true } } },
      });
      return rows.map((row) => ({
        skillId: row.skillId,
        skillName: row.skill.name,
        level: row.level,
        years: row.years === null ? null : Number(row.years),
      }));
    },

    async findCvForSeeker(userId, cvId) {
      const row = await getPrisma().cv.findFirst({
        where: {
          id: cvId,
          deletedAt: null,
          seeker: { userId },
        },
        select: {
          id: true,
          seekerId: true,
          parseStatus: true,
          deletedAt: true,
          parsedData: true,
        },
      });
      return row ? toCvRecord(row) : null;
    },

    async findJobById(jobId): Promise<AssistantJobRecord | null> {
      const row = await getPrisma().job.findUnique({
        where: { id: jobId },
        include: {
          skills: {
            include: {
              skill: { select: { name: true, learningResources: true } },
            },
          },
        },
      });
      if (!row) return null;
      return {
        id: row.id,
        title: row.title,
        responsibilities: row.responsibilities,
        qualifications: row.qualifications,
        location: row.location,
        jobType: row.jobType,
        status: row.status as AssistantJobRecord['status'],
        skills: row.skills.map((item) => ({
          skillId: item.skillId,
          name: item.skill.name,
          isRequired: item.isRequired,
          minLevel: item.minLevel,
          learningResources: toSkillResources(item.skill.learningResources),
        })),
      };
    },

    async hasApplicationToJob(seekerProfileId, jobId) {
      const count = await getPrisma().application.count({
        where: { seekerId: seekerProfileId, jobId },
      });
      return count > 0;
    },

    async findLatestParsedCv(seekerId) {
      const row = await getPrisma().cv.findFirst({
        where: { seekerId, deletedAt: null, parseStatus: 'success' },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          seekerId: true,
          parseStatus: true,
          deletedAt: true,
          parsedData: true,
        },
      });
      return row ? toCvRecord(row) : null;
    },

    async listEducations(seekerId): Promise<AssistantEducationRecord[]> {
      const rows = await getPrisma().education.findMany({
        where: { seekerId },
        orderBy: [{ startDate: 'desc' }],
      });
      return rows.map((row) => ({
        institution: row.institution,
        degree: row.degree,
        major: row.major,
        startDate: dateOnly(row.startDate),
        endDate: dateOnly(row.endDate),
      }));
    },

    async listExperiences(seekerId): Promise<AssistantExperienceRecord[]> {
      const rows = await getPrisma().experience.findMany({
        where: { seekerId },
        orderBy: [{ startDate: 'desc' }],
      });
      return rows.map((row) => ({
        companyName: row.companyName,
        position: row.position,
        description: row.description,
        startDate: dateOnly(row.startDate) ?? '',
        endDate: dateOnly(row.endDate),
      }));
    },

    async listCertifications(seekerId): Promise<AssistantCertificationRecord[]> {
      const rows = await getPrisma().certification.findMany({
        where: { seekerId },
        orderBy: [{ issuedDate: 'desc' }],
      });
      return rows.map((row) => ({
        name: row.name,
        issuer: row.issuer,
        issuedDate: dateOnly(row.issuedDate),
        expiryDate: dateOnly(row.expiryDate),
      }));
    },
  };
}
