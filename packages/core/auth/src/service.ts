import { AppError, type NotificationPort, type SendEmailInput } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  buildLoginFailureKey,
  type LoginContext,
  type LoginRateLimitBlock,
  type LoginRateLimiter,
} from './rate-limiter.js';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from './schemas.js';
import { hashToken } from './tokens.js';
import {
  generateCsrfToken,
  generateFamilyId,
  generateOpaqueToken,
  signAccessToken,
  verifyAccessToken,
} from './tokens.js';
import type {
  AuthRepository,
  AuthSession,
  ProfileInitializer,
  PublicUser,
  UserRecord,
} from './types.js';

export const DEFAULT_FRONTEND_URL = 'http://localhost:5173';
export const DEFAULT_PASSWORD_RESET_TOKEN_TTL_SECONDS = 1800;
export const PASSWORD_RESET_REQUEST_MESSAGE =
  'Jika email terdaftar, tautan atur ulang kata sandi telah dikirim.';
export const PASSWORD_RESET_SUCCESS_MESSAGE = 'Kata sandi berhasil diperbarui.';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NEW_PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).+$/;

export interface AuthServiceConfig {
  jwtSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  audit?: AuditRecorder;
  rateLimiter?: LoginRateLimiter;
  notifications?: NotificationPort;
  profileInitializer?: ProfileInitializer;
  frontendUrl?: string;
  passwordResetTokenTtlSeconds?: number;
  now?: () => Date;
}

export interface PasswordResetContext {
  requestId?: string;
}

export interface RegistrationContext {
  requestId?: string;
}

export interface AuthService {
  register(input: RegisterInput, context?: RegistrationContext): Promise<PublicUser>;
  login(input: LoginInput, context?: LoginContext): Promise<AuthSession>;
  refresh(refreshToken: string): Promise<AuthSession>;
  logout(refreshToken?: string): Promise<void>;
  authenticate(accessToken: string): Promise<PublicUser>;
  forgotPassword(
    input: ForgotPasswordInput,
    context?: PasswordResetContext,
  ): Promise<{ message: string }>;
  resetPassword(
    input: ResetPasswordInput,
    context?: PasswordResetContext,
  ): Promise<{ message: string }>;
}

function toPublicUser(user: UserRecord): PublicUser {
  return { id: user.id, email: user.email, role: user.role };
}

function isDisabled(user: UserRecord): boolean {
  return user.disabledAt !== undefined && user.disabledAt !== null;
}

function accountDisabledError(): AppError {
  return new AppError('ACCOUNT_DISABLED', 'Akun Anda telah dinonaktifkan', {
    status: 403,
    details: [
      {
        field: 'account',
        code: 'ACCOUNT_DISABLED',
        message: 'Akun telah dinonaktifkan oleh administrator',
      },
    ],
  });
}

function invalidResetTokenError(): AppError {
  return AppError.validation('Token atur ulang kata sandi tidak valid atau sudah kedaluwarsa', [
    {
      field: 'token',
      code: 'INVALID_RESET_TOKEN',
      message: 'Token tidak valid, sudah dipakai, atau sudah kedaluwarsa',
    },
  ]);
}

function validateForgotEmail(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw AppError.validation('Validasi input gagal', [
      { field: 'email', code: 'invalid_email', message: 'Format email tidak valid' },
    ]);
  }
  const email = value.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw AppError.validation('Validasi input gagal', [
      { field: 'email', code: 'invalid_email', message: 'Format email tidak valid' },
    ]);
  }
  return email;
}

function validateNewPassword(value: unknown): void {
  if (typeof value !== 'string' || value.length < 8 || !NEW_PASSWORD_PATTERN.test(value)) {
    throw AppError.validation('Validasi input gagal', [
      {
        field: 'new_password',
        code: 'invalid_password',
        message: 'Kata sandi minimal 8 karakter dan harus memuat huruf dan angka',
      },
    ]);
  }
}

function loginRateLimitedError(block: LoginRateLimitBlock): AppError {
  const retryAfterSeconds = Math.max(1, Math.ceil(block.retryAfterSeconds));
  const resetAt = block.resetAt.toISOString();
  return AppError.rateLimited(
    'Terlalu banyak percobaan login gagal. Silakan coba lagi nanti.',
    [
      {
        field: 'login',
        code: 'LOGIN_RATE_LIMITED',
        message: `Coba lagi setelah ${resetAt}`,
        reset_at: resetAt,
      },
    ],
    retryAfterSeconds,
  );
}

export function createAuthService(repository: AuthRepository, config: AuthServiceConfig): AuthService {
  const now = config.now ?? (() => new Date());

  async function sendNotificationSafely(input: SendEmailInput): Promise<void> {
    if (!config.notifications) return;
    try {
      await config.notifications.sendEmail(input);
    } catch {
      // Kegagalan email tidak boleh menggagalkan aksi utama (TRD-01 §5.4).
    }
  }

  async function failLogin(rateLimitKey: string | null): Promise<never> {
    if (config.rateLimiter && rateLimitKey) {
      await config.rateLimiter.recordFailure(rateLimitKey);
    }
    // 5 percobaan gagal pertama tetap dibalas 401; percobaan berikutnya
    // diblokir 429 oleh checkBlocked (TRD-01 §4: login gagal > 5x/15 menit).
    throw AppError.unauthorized('Email atau kata sandi salah');
  }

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
    async register(
      input: RegisterInput,
      context: RegistrationContext = {},
    ): Promise<PublicUser> {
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

      if (config.profileInitializer) {
        try {
          await config.profileInitializer.initializeProfileForUser({
            id: user.id,
            email: user.email,
            role: user.role,
          });
        } catch {
          // Pembuatan profil kosong tidak boleh menggagalkan registrasi akun (TRD-01 §5.1).
        }
      }

      const baseUrl = (config.frontendUrl ?? DEFAULT_FRONTEND_URL).replace(/\/+$/, '');
      await sendNotificationSafely({
        to: user.email,
        template: 'registration_confirmation',
        params: {
          role: user.role,
          loginUrl: `${baseUrl}/login`,
        },
        userId: user.id,
        type: 'auth.registration_confirmation',
        entityId: user.id,
        idempotencyKey: `auth.registration_confirmation:${user.id}:${user.email}`,
        ...(context.requestId ? { requestId: context.requestId } : {}),
      });

      return toPublicUser(user);
    },

    async forgotPassword(
      input: ForgotPasswordInput,
      context: PasswordResetContext = {},
    ): Promise<{ message: string }> {
      const email = validateForgotEmail(input?.email);
      const user = await repository.findUserByEmail(email);

      if (user && user.deletedAt === null && !isDisabled(user)) {
        const ttlSeconds =
          config.passwordResetTokenTtlSeconds ?? DEFAULT_PASSWORD_RESET_TOKEN_TTL_SECONDS;
        const issuedAt = now();
        const rawToken = generateOpaqueToken(32);
        const expiresAt = new Date(issuedAt.getTime() + ttlSeconds * 1000);

        await repository.createPasswordResetToken({
          userId: user.id,
          tokenHash: hashToken(rawToken),
          expiresAt,
        });

        const baseUrl = (config.frontendUrl ?? DEFAULT_FRONTEND_URL).replace(/\/+$/, '');
        const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

        await sendNotificationSafely({
          to: user.email,
          template: 'password_reset',
          params: {
            resetUrl,
            expiresMinutes: Math.max(1, Math.round(ttlSeconds / 60)),
          },
          userId: user.id,
          type: 'auth.password_reset',
          entityId: user.id,
          idempotencyKey: `auth.password_reset:${user.id}:${expiresAt.getTime()}`,
          ...(context.requestId ? { requestId: context.requestId } : {}),
        });
      }

      return { message: PASSWORD_RESET_REQUEST_MESSAGE };
    },

    async resetPassword(
      input: ResetPasswordInput,
      context: PasswordResetContext = {},
    ): Promise<{ message: string }> {
      const rawToken = typeof input?.token === 'string' ? input.token.trim() : '';
      if (!rawToken) {
        throw invalidResetTokenError();
      }
      validateNewPassword(input.new_password);

      const stored = await repository.findPasswordResetTokenByHash(hashToken(rawToken));
      const currentTime = now();

      if (!stored || stored.usedAt !== null || stored.expiresAt.getTime() <= currentTime.getTime()) {
        throw invalidResetTokenError();
      }

      const user = await repository.findActiveUserById(stored.userId);
      if (!user || isDisabled(user)) {
        throw invalidResetTokenError();
      }

      const passwordHash = await hashPassword(input.new_password);
      const updated = await repository.resetPasswordWithToken({
        tokenId: stored.id,
        userId: user.id,
        passwordHash,
        usedAt: currentTime,
      });

      if (!updated) {
        throw invalidResetTokenError();
      }

      await sendNotificationSafely({
        to: user.email,
        template: 'password_reset_confirmation',
        params: {},
        userId: user.id,
        type: 'auth.password_reset_confirmed',
        entityId: user.id,
        idempotencyKey: `auth.password_reset_confirmation:${stored.id}`,
        ...(context.requestId ? { requestId: context.requestId } : {}),
      });

      return { message: PASSWORD_RESET_SUCCESS_MESSAGE };
    },

    async login(input: LoginInput, context: LoginContext = {}): Promise<AuthSession> {
      const email = input.email.trim().toLowerCase();
      const rateLimitKey = config.rateLimiter
        ? buildLoginFailureKey(email, context.ipAddress ?? 'unknown')
        : null;

      if (config.rateLimiter && rateLimitKey) {
        const blocked = await config.rateLimiter.checkBlocked(rateLimitKey);
        if (blocked) {
          throw loginRateLimitedError(blocked);
        }
      }

      const user = await repository.findUserByEmail(email);

      if (!user || user.deletedAt !== null) {
        return failLogin(rateLimitKey);
      }

      const valid = await verifyPassword(user.passwordHash, input.password);
      if (!valid) {
        return failLogin(rateLimitKey);
      }

      if (isDisabled(user)) {
        throw accountDisabledError();
      }

      if (config.rateLimiter && rateLimitKey) {
        await config.rateLimiter.resetFailures(rateLimitKey);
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
      if (isDisabled(user)) {
        await repository.revokeRefreshTokenFamily(stored.familyId, currentTime);
        throw accountDisabledError();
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
      if (isDisabled(user)) {
        throw accountDisabledError();
      }

      return toPublicUser(user);
    },
  };
}
