import { randomUUID } from 'node:crypto';
import {
  createAuthService,
  hashPassword,
  type AuthRepository,
  type AuthService,
  type CreatePasswordResetTokenInput,
  type CreateRefreshTokenInput,
  type PasswordResetTokenRecord,
  type RefreshTokenRecord,
  type ResetPasswordWithTokenInput,
  type RotateRefreshTokenInput,
  type UserRecord,
  type UserRole,
} from '@bridge/auth';

export const TEST_PASSWORD = 'Rahasia123';

export class InMemoryAuthRepository implements AuthRepository {
  users: UserRecord[] = [];
  tokens: RefreshTokenRecord[] = [];
  resetTokens: PasswordResetTokenRecord[] = [];

  private nextId(): string {
    return randomUUID();
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return this.users.find((u) => u.email === email) ?? null;
  }

  async findActiveUserById(id: string): Promise<UserRecord | null> {
    return this.users.find((u) => u.id === id && u.deletedAt === null) ?? null;
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    role: UserRole;
    consentAt: Date;
  }): Promise<UserRecord> {
    const user: UserRecord = {
      id: this.nextId(),
      email: input.email,
      passwordHash: input.passwordHash,
      role: input.role,
      deletedAt: null,
    };
    this.users.push(user);
    return user;
  }

  async createRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord> {
    const token: RefreshTokenRecord = {
      id: this.nextId(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      familyId: input.familyId,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedById: null,
    };
    this.tokens.push(token);
    return token;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    return this.tokens.find((t) => t.tokenHash === tokenHash) ?? null;
  }

  async rotateRefreshToken(input: RotateRefreshTokenInput): Promise<RefreshTokenRecord | null> {
    const oldToken = this.tokens.find((t) => t.id === input.oldTokenId);
    if (!oldToken || oldToken.revokedAt !== null) return null;

    oldToken.revokedAt = input.oldRevokedAt;

    const nextToken: RefreshTokenRecord = {
      id: this.nextId(),
      userId: input.next.userId,
      tokenHash: input.next.tokenHash,
      familyId: input.next.familyId,
      expiresAt: input.next.expiresAt,
      revokedAt: null,
      replacedById: null,
    };
    this.tokens.push(nextToken);
    oldToken.replacedById = nextToken.id;

    return nextToken;
  }

  async revokeRefreshTokenFamily(familyId: string, revokedAt: Date): Promise<void> {
    for (const token of this.tokens) {
      if (token.familyId === familyId && token.revokedAt === null) {
        token.revokedAt = revokedAt;
      }
    }
  }

  async revokeRefreshToken(id: string, revokedAt: Date): Promise<void> {
    const token = this.tokens.find((t) => t.id === id);
    if (token && token.revokedAt === null) {
      token.revokedAt = revokedAt;
    }
  }

  async createPasswordResetToken(
    input: CreatePasswordResetTokenInput,
  ): Promise<PasswordResetTokenRecord> {
    const token: PasswordResetTokenRecord = {
      id: this.nextId(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date('2026-12-28T12:00:00.000Z'),
    };
    this.resetTokens.push(token);
    return token;
  }

  async findPasswordResetTokenByHash(tokenHash: string): Promise<PasswordResetTokenRecord | null> {
    return this.resetTokens.find((token) => token.tokenHash === tokenHash) ?? null;
  }

  async resetPasswordWithToken(input: ResetPasswordWithTokenInput): Promise<boolean> {
    const token = this.resetTokens.find(
      (item) =>
        item.id === input.tokenId &&
        item.userId === input.userId &&
        item.usedAt === null &&
        item.expiresAt.getTime() > input.usedAt.getTime(),
    );
    const user = this.users.find(
      (item) => item.id === input.userId && item.deletedAt === null,
    );
    if (!token || !user) return false;

    token.usedAt = input.usedAt;
    user.passwordHash = input.passwordHash;

    for (const refresh of this.tokens) {
      if (refresh.userId === input.userId && refresh.revokedAt === null) {
        refresh.revokedAt = input.usedAt;
      }
    }

    for (const reset of this.resetTokens) {
      if (reset.userId === input.userId && reset.usedAt === null) {
        reset.usedAt = input.usedAt;
      }
    }

    return true;
  }
}

export async function seedTestUser(
  repository: InMemoryAuthRepository,
  email: string,
  role: UserRole,
  password = TEST_PASSWORD,
): Promise<UserRecord> {
  const passwordHash = await hashPassword(password);
  return repository.createUser({
    email,
    passwordHash,
    role,
    consentAt: new Date('2026-12-27T10:00:00.000Z'),
  });
}

export function createTestAuthService(repository: InMemoryAuthRepository): AuthService {
  return createAuthService(repository, {
    jwtSecret: 'test-secret-yang-panjangnya-minimal-32-karakter',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 604800,
  });
}
