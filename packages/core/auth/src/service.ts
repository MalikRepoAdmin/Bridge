import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import { hashPassword, verifyPassword } from './passwords.js';
import type { LoginInput, RegisterInput } from './schemas.js';
import { hashToken } from './tokens.js';
import {
  generateCsrfToken,
  generateFamilyId,
  generateOpaqueToken,
  signAccessToken,
  verifyAccessToken,
} from './tokens.js';
import type { AuthRepository, AuthSession, PublicUser, UserRecord } from './types.js';

export interface AuthServiceConfig {
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  audit?: AuditRecorder;
  now?: () => Date;
}

export interface AuthService {
  register(input: RegisterInput): Promise<PublicUser>;
  login(input: LoginInput): Promise<AuthSession>;
  refresh(refreshToken: string): Promise<AuthSession>;
  logout(refreshToken?: string): Promise<void>;
  authenticate(accessToken: string): Promise<PublicUser>;
}

function toPublicUser(user: UserRecord): PublicUser {
  return { id: user.id, email: user.email, role: user.role };
}

export function createAuthService(repository: AuthRepository, config: AuthServiceConfig): AuthService {
  const now = config.now ?? (() => new Date());

  async function issueSession(user: UserRecord, familyId: string): Promise<AuthSession> {
    const issuedAt = now();
    const refreshExpiresAt = new Date(issuedAt.getTime() + config.refreshTokenTtlSeconds * 1000);
    const refreshToken = generateOpaqueToken();

    await repository.createRefreshToken({
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      familyId,
      expiresAt: refreshExpiresAt,
    });

    const accessToken = await signAccessToken({
      userId: user.id,
      role: user.role,
      secret: config.jwtSecret,
      ttlSeconds: config.accessTokenTtlSeconds,
    });

    return {
      user: toPublicUser(user),
      accessToken,
      refreshToken,
      csrfToken: generateCsrfToken(),
      refreshExpiresAt,
    };
  }

  return {
    async register(input: RegisterInput): Promise<PublicUser> {
      const email = input.email.trim().toLowerCase();
      const existing = await repository.findUserByEmail(email);
      if (existing) {
        throw AppError.conflict('Email sudah terdaftar');
      }

      const passwordHash = await hashPassword(input.password);
      const user = await repository.createUser({
        email,
        passwordHash,
        role: input.role,
        consentAt: now(),
      });

      return toPublicUser(user);
    },

    async login(input: LoginInput): Promise<AuthSession> {
      const email = input.email.trim().toLowerCase();
      const user = await repository.findUserByEmail(email);

      if (!user || user.deletedAt !== null) {
        throw AppError.unauthorized('Email atau kata sandi salah');
      }

      const valid = await verifyPassword(user.passwordHash, input.password);
      if (!valid) {
        throw AppError.unauthorized('Email atau kata sandi salah');
      }

      const session = await issueSession(user, generateFamilyId());

      if (config.audit) {
        await config.audit.record({
          userId: user.id,
          action: AUDIT_ACTIONS.AUTH_LOGIN,
          entity: 'users',
          entityId: user.id,
        });
      }

      return session;
    },

    async refresh(refreshToken: string): Promise<AuthSession> {
      if (!refreshToken) {
        throw AppError.unauthorized('Refresh token tidak ditemukan');
      }

      const tokenHash = hashToken(refreshToken);
      const stored = await repository.findRefreshTokenByHash(tokenHash);
      if (!stored) {
        throw AppError.unauthorized('Refresh token tidak valid');
      }

      const currentTime = now();

      // Reuse detection: token yang sudah dirotasi/dicabut dipakai lagi → cabut seluruh family.
      if (stored.revokedAt !== null) {
        await repository.revokeRefreshTokenFamily(stored.familyId, currentTime);
        throw AppError.unauthorized('Refresh token sudah tidak berlaku');
      }

      if (stored.expiresAt.getTime() <= currentTime.getTime()) {
        await repository.revokeRefreshTokenFamily(stored.familyId, currentTime);
        throw AppError.unauthorized('Refresh token sudah kedaluwarsa');
      }

      const user = await repository.findActiveUserById(stored.userId);
      if (!user) {
        await repository.revokeRefreshTokenFamily(stored.familyId, currentTime);
        throw AppError.unauthorized('Akun tidak lagi aktif');
      }

      const nextRefreshToken = generateOpaqueToken();
      const nextExpiresAt = new Date(currentTime.getTime() + config.refreshTokenTtlSeconds * 1000);

      const rotated = await repository.rotateRefreshToken({
        oldTokenId: stored.id,
        oldRevokedAt: currentTime,
        next: {
          userId: user.id,
          tokenHash: hashToken(nextRefreshToken),
          familyId: stored.familyId,
          expiresAt: nextExpiresAt,
        },
      });

      if (!rotated) {
        // Kalah balapan dengan refresh lain yang memakai token yang sama → anggap reuse.
        await repository.revokeRefreshTokenFamily(stored.familyId, currentTime);
        throw AppError.unauthorized('Refresh token sudah tidak berlaku');
      }

      const accessToken = await signAccessToken({
        userId: user.id,
        role: user.role,
        secret: config.jwtSecret,
        ttlSeconds: config.accessTokenTtlSeconds,
      });

      return {
        user: toPublicUser(user),
        accessToken,
        refreshToken: nextRefreshToken,
        csrfToken: generateCsrfToken(),
        refreshExpiresAt: nextExpiresAt,
      };
    },

    async logout(refreshToken?: string): Promise<void> {
      if (!refreshToken) return;

      const stored = await repository.findRefreshTokenByHash(hashToken(refreshToken));
      if (!stored) return;

      await repository.revokeRefreshTokenFamily(stored.familyId, now());
    },

    async authenticate(accessToken: string): Promise<PublicUser> {
      const payload = await verifyAccessToken(accessToken, config.jwtSecret);
      const user = await repository.findActiveUserById(payload.userId);

      if (!user) {
        throw AppError.unauthorized('Akun tidak ditemukan atau sudah dinonaktifkan');
      }

      return toPublicUser(user);
    },
  };
}
