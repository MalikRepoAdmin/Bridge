export type UserRole = 'seeker' | 'employer' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  role: UserRole;
}

/**
 * Antarmuka pembuatan profil kosong saat registrasi (TRD-01 §5.1 langkah 4).
 * Diimplementasikan modul `profiles` dan disambungkan di lapisan aplikasi agar
 * modul core tetap bebas ketergantungan adapter.
 */
export interface ProfileInitializer {
  initializeProfileForUser(user: {
    id: string;
    email: string;
    role: UserRole;
  }): Promise<void>;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  deletedAt: Date | null;
  /** Diisi admin saat akun dinonaktifkan (TRD-09, T-ADM-01). */
  disabledAt?: Date | null;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

export interface CreateRefreshTokenInput {
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

export interface CreatePasswordResetTokenInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface ResetPasswordWithTokenInput {
  tokenId: string;
  userId: string;
  passwordHash: string;
  usedAt: Date;
}

export interface RotateRefreshTokenInput {
  oldTokenId: string;
  oldRevokedAt: Date;
  next: CreateRefreshTokenInput;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findActiveUserById(id: string): Promise<UserRecord | null>;
  createUser(input: {
    email: string;
    passwordHash: string;
    role: UserRole;
    consentAt: Date;
  }): Promise<UserRecord>;
  createRefreshToken(input: CreateRefreshTokenInput): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /** Atomically klaim (revoke) token lama, buat token baru, dan isi replaced_by_id. Null bila token lama sudah tidak aktif. */
  rotateRefreshToken(input: RotateRefreshTokenInput): Promise<RefreshTokenRecord | null>;
  revokeRefreshTokenFamily(familyId: string, revokedAt: Date): Promise<void>;
  revokeRefreshToken(id: string, revokedAt: Date): Promise<void>;
  createPasswordResetToken(input: CreatePasswordResetTokenInput): Promise<PasswordResetTokenRecord>;
  findPasswordResetTokenByHash(tokenHash: string): Promise<PasswordResetTokenRecord | null>;
  /**
   * Atomically menandai token reset terpakai (belum dipakai & belum kedaluwarsa),
   * memperbarui hash kata sandi pengguna, mencabut seluruh refresh token pengguna,
   * dan menginvalidasi token reset lain yang belum terpakai. Mengembalikan false
   * bila token tidak valid/race/kedaluwarsa (tanpa mengubah data apa pun).
   */
  resetPasswordWithToken(input: ResetPasswordWithTokenInput): Promise<boolean>;
}

export interface AuthSession {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  refreshExpiresAt: Date;
}

export interface AccessTokenPayload {
  userId: string;
  role: UserRole;
  jti: string;
}
