import { argon2id, hash, verify, type HashOptions } from 'argon2';
import type { DatabaseClient } from './client.js';

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Parameter argon2id mengikuti rekomendasi minimum OWASP yang juga dipakai
// packages/core/auth agar hash admin dapat diverifikasi oleh layanan login.
const ARGON2_OPTIONS: HashOptions = {
  type: argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export class AdminSeedValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminSeedValidationError';
  }
}

export class AdminSeedConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminSeedConflictError';
  }
}

export interface AdminSeedInput {
  email: string;
  password: string;
}

export interface StoredAdminSeedUser {
  id: string;
  email: string;
  role: string;
  passwordHash: string;
  deletedAt: Date | null;
}

export interface AdminSeedRepository {
  findByEmail(email: string): Promise<StoredAdminSeedUser | null>;
  createAdmin(input: {
    email: string;
    passwordHash: string;
    consentAt: Date;
  }): Promise<StoredAdminSeedUser>;
  updateAdmin(
    email: string,
    changes: { passwordHash?: string; deletedAt?: Date | null },
  ): Promise<StoredAdminSeedUser>;
}

export type AdminSeedAction = 'created' | 'updated' | 'unchanged';

export interface AdminSeedResult {
  action: AdminSeedAction;
  user: {
    id: string;
    email: string;
    role: 'admin';
  };
}

export interface SeedAdminOptions {
  hashPassword?: (password: string) => Promise<string>;
  verifyPassword?: (passwordHash: string, password: string) => Promise<boolean>;
  now?: () => Date;
}

async function defaultHashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

async function defaultVerifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

/** Validasi input env seed admin (FR-AUT-02 untuk aturan sandi, FR-AUT-12 peran admin). */
export function validateAdminSeedInput(input: {
  email: string | undefined;
  password: string | undefined;
}): AdminSeedInput {
  const rawEmail = input.email?.trim() ?? '';
  const password = input.password ?? '';

  if (!rawEmail || !EMAIL_PATTERN.test(rawEmail)) {
    throw new AdminSeedValidationError(
      'ADMIN_EMAIL wajib diisi dan berformat email yang valid.',
    );
  }

  if (password.length < PASSWORD_MIN_LENGTH || !PASSWORD_PATTERN.test(password)) {
    throw new AdminSeedValidationError(
      'ADMIN_PASSWORD minimal 8 karakter dan memuat huruf serta angka (FR-AUT-02).',
    );
  }

  return {
    email: rawEmail.toLowerCase(),
    password,
  };
}

/**
 * Seed akun admin secara idempoten (FR-AUT-12, T-ARC-12):
 * - Email selalu dinormalisasi lowercase + trim.
 * - Bila akun admin sudah ada dan sandi cocok serta aktif → `unchanged`.
 * - Bila akun admin ada namun sandi berbeda atau soft-deleted → `updated` (argon2id).
 * - Bila email sudah dipakai peran non-admin → ditolak (`AdminSeedConflictError`)
 *   tanpa mengubah data pengguna tersebut.
 * - Aman terhadap balapan dua proses seed (unique constraint P2002 ditangani).
 */
export async function seedAdmin(
  repository: AdminSeedRepository,
  rawInput: { email: string | undefined; password: string | undefined },
  options: SeedAdminOptions = {},
): Promise<AdminSeedResult> {
  const { email, password } = validateAdminSeedInput(rawInput);
  const hashPassword = options.hashPassword ?? defaultHashPassword;
  const verifyPassword = options.verifyPassword ?? defaultVerifyPassword;
  const now = options.now ?? (() => new Date());

  async function resolveExisting(existing: StoredAdminSeedUser): Promise<AdminSeedResult> {
    if (existing.role !== 'admin') {
      throw new AdminSeedConflictError(
        `Email ${email} sudah terdaftar dengan peran ${existing.role}; tidak dapat dijadikan admin.`,
      );
    }

    const passwordMatches = await verifyPassword(existing.passwordHash, password);
    if (passwordMatches && existing.deletedAt === null) {
      return {
        action: 'unchanged',
        user: { id: existing.id, email: existing.email, role: 'admin' },
      };
    }

    const changes: { passwordHash?: string; deletedAt?: Date | null } = {};
    if (!passwordMatches) {
      changes.passwordHash = await hashPassword(password);
    }
    if (existing.deletedAt !== null) {
      changes.deletedAt = null;
    }

    const updated = await repository.updateAdmin(email, changes);
    return {
      action: 'updated',
      user: { id: updated.id, email: updated.email, role: 'admin' },
    };
  }

  const existing = await repository.findByEmail(email);
  if (existing) {
    return resolveExisting(existing);
  }

  const passwordHash = await hashPassword(password);

  try {
    const created = await repository.createAdmin({
      email,
      passwordHash,
      consentAt: now(),
    });
    return {
      action: 'created',
      user: { id: created.id, email: created.email, role: 'admin' },
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const raced = await repository.findByEmail(email);
      if (raced) {
        return resolveExisting(raced);
      }
    }
    throw error;
  }
}

/** Adapter Prisma untuk repository seed admin (dipisah agar logika seed mudah diuji). */
export function createPrismaAdminSeedRepository(prisma: DatabaseClient): AdminSeedRepository {
  return {
    async findByEmail(email) {
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) return null;
      return {
        id: user.id,
        email: user.email,
        role: user.role,
        passwordHash: user.passwordHash,
        deletedAt: user.deletedAt,
      };
    },

    async createAdmin(input) {
      const user = await prisma.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          role: 'admin',
          consentAt: input.consentAt,
        },
      });
      return {
        id: user.id,
        email: user.email,
        role: user.role,
        passwordHash: user.passwordHash,
        deletedAt: user.deletedAt,
      };
    },

    async updateAdmin(email, changes) {
      const data: { passwordHash?: string; deletedAt?: Date | null } = {};
      if (changes.passwordHash !== undefined) {
        data.passwordHash = changes.passwordHash;
      }
      if (changes.deletedAt !== undefined) {
        data.deletedAt = changes.deletedAt;
      }

      const user = await prisma.user.update({
        where: { email },
        data,
      });
      return {
        id: user.id,
        email: user.email,
        role: user.role,
        passwordHash: user.passwordHash,
        deletedAt: user.deletedAt,
      };
    },
  };
}
