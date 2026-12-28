import { AppError } from '@bridge/shared';
import type { DatabaseClient } from '@bridge/database';
import type {
  AuthRepository,
  CreateRefreshTokenInput,
  RefreshTokenRecord,
  RotateRefreshTokenInput,
  UserRecord,
  UserRole,
} from '@bridge/auth';

interface PrismaUserShape {
  id: string;
  email: string;
  passwordHash: string;
  role: string;
  deletedAt: Date | null;
}

interface PrismaRefreshTokenShape {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

function toUserRecord(user: PrismaUserShape): UserRecord {
  return {
    id: user.id,
    email: user.email,
    passwordHash: user.passwordHash,
    role: user.role as UserRole,
    deletedAt: user.deletedAt ?? null,
  };
}

function toRefreshTokenRecord(token: PrismaRefreshTokenShape): RefreshTokenRecord {
  return {
    id: token.id,
    userId: token.userId,
    tokenHash: token.tokenHash,
    familyId: token.familyId,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt ?? null,
    replacedById: token.replacedById ?? null,
  };
}

/**
 * Adapter Prisma untuk port `AuthRepository` milik `packages/core/auth`.
 * Ditempatkan di `apps/api` sesuai SRS §2.7.4 #3: modul `core` tidak boleh
 * bergantung langsung pada layanan luar (database); aplikasi menyambungkan
 * adapter ke modul bisnis.
 */
export function createPrismaAuthRepository(prisma: DatabaseClient): AuthRepository {
  return {
    async findUserByEmail(email) {
      const user = await prisma.user.findUnique({ where: { email } });
      return user ? toUserRecord(user) : null;
    },

    async findActiveUserById(id) {
      const user = await prisma.user.findFirst({
        where: { id, deletedAt: null },
      });
      return user ? toUserRecord(user) : null;
    },

    async createUser(input) {
      try {
        const user = await prisma.user.create({
          data: {
            email: input.email,
            passwordHash: input.passwordHash,
            role: input.role,
            consentAt: input.consentAt,
          },
        });
        return toUserRecord(user);
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002') {
          throw AppError.conflict('Email sudah terdaftar');
        }
        throw err;
      }
    },

    async createRefreshToken(input: CreateRefreshTokenInput) {
      const token = await prisma.refreshToken.create({ data: input });
      return toRefreshTokenRecord(token);
    },

    async findRefreshTokenByHash(tokenHash) {
      const token = await prisma.refreshToken.findUnique({ where: { tokenHash } });
      return token ? toRefreshTokenRecord(token) : null;
    },

    async rotateRefreshToken(input: RotateRefreshTokenInput) {
      return prisma.$transaction(async (tx) => {
        const claimed = await tx.refreshToken.updateMany({
          where: { id: input.oldTokenId, revokedAt: null },
          data: { revokedAt: input.oldRevokedAt },
        });
        if (claimed.count === 0) return null;

        const created = await tx.refreshToken.create({ data: input.next });
        await tx.refreshToken.update({
          where: { id: input.oldTokenId },
          data: { replacedById: created.id },
        });
        return toRefreshTokenRecord(created);
      });
    },

    async revokeRefreshTokenFamily(familyId, revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt },
      });
    },

    async revokeRefreshToken(id, revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { id, revokedAt: null },
        data: { revokedAt },
      });
    },
  };
}
