import { AppError } from '@bridge/shared';
import { Prisma, type DatabaseClient } from '@bridge/database';
import type {
  CvCreateInput,
  CvRecord,
  CvRepository,
  CvSource,
  ParseStatus,
} from '@bridge/core/cv';

const cvSelect = {
  id: true,
  seekerId: true,
  source: true,
  fileUrl: true,
  fileName: true,
  parsedData: true,
  parseStatus: true,
  embeddingModelVersion: true,
  createdAt: true,
  deletedAt: true,
  seeker: {
    select: {
      userId: true,
    },
  },
} satisfies Prisma.CvSelect;

type PrismaCvRow = Prisma.CvGetPayload<{ select: typeof cvSelect }>;

function prismaErrorCode(error: unknown): string | undefined {
  return (error as { code?: string }).code;
}

function toCvRecord(row: PrismaCvRow): CvRecord {
  return {
    id: row.id,
    seekerId: row.seekerId,
    seekerUserId: row.seeker.userId,
    source: row.source as CvSource,
    fileUrl: row.fileUrl,
    fileName: row.fileName,
    parsedData: row.parsedData ?? null,
    parseStatus: row.parseStatus as ParseStatus,
    embeddingModelVersion: row.embeddingModelVersion,
    createdAt: row.createdAt,
    deletedAt: row.deletedAt,
  };
}

/**
 * Adapter Prisma untuk port `CvRepository` (T-CV-02).
 * Kolom `embedding` (pgvector) tidak pernah dipilih/diekspos ke API.
 */
export function createPrismaCvRepository(getPrisma: () => DatabaseClient): CvRepository {
  return {
    async ensureSeekerProfileId(userId: string): Promise<string> {
      const profile = await getPrisma().seekerProfile.upsert({
        where: { userId },
        update: {},
        create: { userId, fullName: '' },
        select: { id: true },
      });
      return profile.id;
    },

    async createCv(input: CvCreateInput): Promise<CvRecord> {
      const row = await getPrisma().cv.create({
        data: {
          seekerId: input.seekerId,
          source: input.source,
          parseStatus: input.parseStatus ?? 'pending',
          fileUrl: null,
          fileName: input.fileName ?? null,
          ...(input.createdAt ? { createdAt: input.createdAt } : {}),
        },
        select: cvSelect,
      });
      return toCvRecord(row);
    },

    async updateFileUrl(id: string, fileUrl: string): Promise<CvRecord> {
      try {
        const row = await getPrisma().cv.update({
          where: { id },
          data: { fileUrl },
          select: cvSelect,
        });
        return toCvRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('CV tidak ditemukan');
        }
        throw error;
      }
    },

    async updateParseStatus(id: string, parseStatus: ParseStatus): Promise<void> {
      try {
        await getPrisma().cv.update({
          where: { id },
          data: { parseStatus },
          select: { id: true },
        });
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') return;
        throw error;
      }
    },

    async saveParsedData(id: string, parsedData: unknown): Promise<CvRecord> {
      try {
        const row = await getPrisma().cv.update({
          where: { id },
          data: { parsedData: parsedData as Prisma.InputJsonValue },
          select: cvSelect,
        });
        return toCvRecord(row);
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') {
          throw AppError.notFound('CV tidak ditemukan');
        }
        throw error;
      }
    },

    async softDeleteCv(id: string, deletedAt: Date): Promise<void> {
      await getPrisma().cv.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt },
      });
    },

    async hasApplications(cvId: string): Promise<boolean> {
      const application = await getPrisma().application.findFirst({
        where: { cvId },
        select: { id: true },
      });
      return Boolean(application);
    },

    async listCvsBySeekerId(
      seekerId: string,
      query: { page: number; limit: number },
    ): Promise<{ data: CvRecord[]; total: number }> {
      const prisma = getPrisma();
      const where: Prisma.CvWhereInput = { seekerId, deletedAt: null };
      const skip = (query.page - 1) * query.limit;
      const [rows, total] = await Promise.all([
        prisma.cv.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip,
          take: query.limit,
          select: cvSelect,
        }),
        prisma.cv.count({ where }),
      ]);
      return {
        data: rows.map(toCvRecord),
        total,
      };
    },

    async deleteCv(id: string): Promise<void> {
      try {
        await getPrisma().cv.delete({ where: { id } });
      } catch (error) {
        if (prismaErrorCode(error) === 'P2025') return;
        throw error;
      }
    },

    async findCvById(id: string): Promise<CvRecord | null> {
      const row = await getPrisma().cv.findUnique({
        where: { id },
        select: cvSelect,
      });
      return row ? toCvRecord(row) : null;
    },

    async hasHrAccessToCv(hrUserId: string, cvId: string): Promise<boolean> {
      const application = await getPrisma().application.findFirst({
        where: {
          cvId,
          job: {
            company: {
              ownerUserId: hrUserId,
            },
          },
        },
        select: { id: true },
      });
      return Boolean(application);
    },
  };
}
