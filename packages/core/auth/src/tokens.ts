import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { AppError } from '@bridge/shared';
import type { AccessTokenPayload, UserRole } from './types.js';

const VALID_ROLES: readonly UserRole[] = ['seeker', 'employer', 'admin'];
const encoder = new TextEncoder();

function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (VALID_ROLES as readonly string[]).includes(value);
}

export async function signAccessToken(input: {
  userId: string;
  role: UserRole;
  secret: string;
  ttlSeconds: number;
  jti?: string;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);

  return new SignJWT({ role: input.role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(input.userId)
    .setJti(input.jti ?? randomUUID())
    .setIssuedAt(now)
    .setExpirationTime(now + input.ttlSeconds)
    .sign(encoder.encode(input.secret));
}

export async function verifyAccessToken(token: string, secret: string): Promise<AccessTokenPayload> {
  try {
    const { payload } = await jwtVerify(token, encoder.encode(secret), {
      algorithms: ['HS256'],
    });

    if (typeof payload.sub !== 'string' || !isUserRole(payload.role) || typeof payload.jti !== 'string') {
      throw new Error('Klaim token tidak lengkap');
    }

    return {
      userId: payload.sub,
      role: payload.role,
      jti: payload.jti,
    };
  } catch {
    throw AppError.unauthorized('Token akses tidak valid atau sudah kedaluwarsa');
  }
}

export function generateOpaqueToken(byteLength = 48): string {
  return randomBytes(byteLength).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

export function generateFamilyId(): string {
  return randomUUID();
}
