import {
  createAuthService,
  hashPassword,
  type AuthRepository,
  type AuthService,
  type CreateRefreshTokenInput,
  type RefreshTokenRecord,
  type RotateRefreshTokenInput,
  type UserRecord,
  type UserRole,
} from '@bridge/auth';

export const TEST_PASSWORD = 'Rahasia123';

export class InMemoryAuthRepository implements AuthRepository {
  users: UserRecord[] = [];
  tokens: RefreshTokenRecord[] = [];
  private sequence = 1;

  private nextId(prefix: string): string {
    return `${prefix}-${this.sequence++}`;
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
      id: this.nextId('user'),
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
      id: this.nextId('rt'),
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
      id: this.nextId('rt'),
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
