import { describe, expect, it, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { loadConfig } from '@bridge/config';
import {
  createAuthService,
  hashPassword,
  type AuthRepository,
  type AuthService,
  type CreatePasswordResetTokenInput,
  type CreateRefreshTokenInput,
  type PasswordResetTokenRecord,
  type PublicUser,
  type RefreshTokenRecord,
  type ResetPasswordWithTokenInput,
  type RotateRefreshTokenInput,
  type UserRecord,
  type UserRole,
} from '@bridge/auth';
import { createApp } from '../src/app.js';
import { requestIdMiddleware } from '../src/http/middleware/request-id.js';
import { notFoundHandler } from '../src/http/middleware/not-found.js';
import { errorHandler } from '../src/http/middleware/error-handler.js';
import { createAuthenticate } from '../src/http/middleware/authenticate.js';
import { requireRole } from '../src/http/middleware/require-role.js';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from '../src/modules/auth/cookies.js';

class InMemoryAuthRepository implements AuthRepository {
  users: UserRecord[] = [];
  tokens: RefreshTokenRecord[] = [];
  resetTokens: PasswordResetTokenRecord[] = [];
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

  async createPasswordResetToken(
    input: CreatePasswordResetTokenInput,
  ): Promise<PasswordResetTokenRecord> {
    const token: PasswordResetTokenRecord = {
      id: this.nextId('prt'),
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      usedAt: null,
      createdAt: new Date('2026-12-27T10:00:00.000Z'),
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

const TEST_ENV = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
  ACCESS_TOKEN_TTL_SECONDS: '900',
  REFRESH_TOKEN_TTL_SECONDS: '604800',
});

function setCookiesFrom(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function findSetCookie(setCookies: string[], name: string): string | undefined {
  return setCookies.find((cookie) => cookie.startsWith(`${name}=`));
}

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function cookieHeaderFrom(setCookies: string[]): string {
  return setCookies
    .filter((cookie) => /^bridge_(access|refresh|csrf)=/.test(cookie))
    .map((cookie) => {
      const [pair] = cookie.split(';');
      return pair;
    })
    .join('; ');
}

describe('T-ARC-05 autentikasi JWT cookie, refresh rotation, CSRF, RBAC', () => {
  let repo: InMemoryAuthRepository;
  let currentTime: Date;
  let authService: AuthService;
  let app: express.Express;

  beforeEach(() => {
    repo = new InMemoryAuthRepository();
    currentTime = new Date('2026-12-27T10:00:00.000Z');
    authService = createAuthService(repo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      now: () => currentTime,
    });
    app = createApp(TEST_ENV, { authService });
  });

  async function registerUser(email: string, role: 'seeker' | 'employer' = 'seeker') {
    return request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Rahasia123',
      role,
      consent: true,
    });
  }

  async function login(email: string, password = 'Rahasia123') {
    return request(app).post('/api/v1/auth/login').send({ email, password });
  }

  it('registrasi: menyimpan hash argon2id, menolak email duplikat case-insensitive, menolak consent false', async () => {
    const res = await registerUser('Budi@Example.com');
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'budi@example.com', role: 'seeker' });
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const stored = repo.users[0];
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored.passwordHash).not.toContain('Rahasia123');

    const duplicate = await registerUser('BUDI@EXAMPLE.COM');
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    const invalidConsent = await request(app).post('/api/v1/auth/register').send({
      email: 'citra@example.com',
      password: 'Rahasia123',
      role: 'seeker',
      consent: false,
    });
    expect(invalidConsent.status).toBe(422);
    expect(invalidConsent.body.error.code).toBe('VALIDATION_ERROR');

    const invalidRole = await request(app).post('/api/v1/auth/register').send({
      email: 'admin@example.com',
      password: 'Rahasia123',
      role: 'admin',
      consent: true,
    });
    expect(invalidRole.status).toBe(422);
    expect(invalidRole.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('login menerbitkan cookie HttpOnly dengan atribut sesuai kontrak dan klaim JWT', async () => {
    await registerUser('budi@example.com');
    const res = await login('BUDI@example.com');

    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('budi@example.com');

    const setCookies = setCookiesFrom(res);
    const access = findSetCookie(setCookies, ACCESS_COOKIE);
    const refresh = findSetCookie(setCookies, REFRESH_COOKIE);
    const csrf = findSetCookie(setCookies, CSRF_COOKIE);

    expect(access).toBeDefined();
    expect(refresh).toBeDefined();
    expect(csrf).toBeDefined();

    expect(access).toMatch(/HttpOnly/);
    expect(access).toMatch(/Secure/);
    expect(access).toMatch(/SameSite=Lax/);
    expect(access).toMatch(/Path=\//);

    expect(refresh).toMatch(/HttpOnly/);
    expect(refresh).toMatch(/Secure/);
    expect(refresh).toMatch(/SameSite=Strict/);
    expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
    expect(refresh).toMatch(/Max-Age=604800/);

    expect(csrf).not.toMatch(/HttpOnly/);
    expect(csrf).toMatch(/Secure/);

    const payloadPart = cookieValue(access!).split('.')[1];
    const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    expect(claims).toMatchObject({ sub: repo.users[0].id, role: 'seeker' });
    expect(typeof claims.jti).toBe('string');
    expect(claims.exp - claims.iat).toBe(900);
  });

  it('login gagal (email/password salah) → 401 UNAUTHORIZED', async () => {
    await registerUser('budi@example.com');

    const wrongPassword = await login('budi@example.com', 'SalahSandi123');
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('UNAUTHORIZED');

    const unknownUser = await login('tidak-ada@example.com');
    expect(unknownUser.status).toBe(401);
    expect(unknownUser.body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /auth/me butuh access cookie; akun dengan deleted_at ditolak 401', async () => {
    await registerUser('budi@example.com');
    const loginRes = await login('budi@example.com');
    const cookieHeader = cookieHeaderFrom(setCookiesFrom(loginRes));

    const ok = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader);
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('budi@example.com');

    const noCookie = await request(app).get('/api/v1/auth/me');
    expect(noCookie.status).toBe(401);
    expect(noCookie.body.error.code).toBe('UNAUTHORIZED');

    repo.users[0].deletedAt = new Date();
    const deleted = await request(app).get('/api/v1/auth/me').set('Cookie', cookieHeader);
    expect(deleted.status).toBe(401);
    expect(deleted.body.error.code).toBe('UNAUTHORIZED');
  });

  it('refresh merotasi token: token lama dicabut, token baru berlaku, family sama', async () => {
    await registerUser('budi@example.com');
    const loginRes = await login('budi@example.com');
    const loginCookies = setCookiesFrom(loginRes);
    const oldRefresh = cookieValue(findSetCookie(loginCookies, REFRESH_COOKIE)!);
    const oldAccess = cookieValue(findSetCookie(loginCookies, ACCESS_COOKIE)!);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${oldRefresh}`);

    expect(refreshRes.status).toBe(200);
    const newCookies = setCookiesFrom(refreshRes);
    const newRefresh = cookieValue(findSetCookie(newCookies, REFRESH_COOKIE)!);
    const newAccess = cookieValue(findSetCookie(newCookies, ACCESS_COOKIE)!);
    expect(newRefresh).not.toBe(oldRefresh);
    expect(newAccess).not.toBe(oldAccess);

    expect(repo.tokens).toHaveLength(2);
    const [oldToken, newToken] = repo.tokens;
    expect(oldToken.revokedAt).not.toBeNull();
    expect(oldToken.replacedById).toBe(newToken.id);
    expect(newToken.revokedAt).toBeNull();
    expect(newToken.familyId).toBe(oldToken.familyId);

    // Token baru masih bisa di-refresh lagi.
    const secondRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${newRefresh}`);
    expect(secondRefresh.status).toBe(200);
  });

  it('reuse detection: memakai ulang refresh token lama mencabut seluruh family', async () => {
    await registerUser('budi@example.com');
    const loginRes = await login('budi@example.com');
    const oldRefresh = cookieValue(findSetCookie(setCookiesFrom(loginRes), REFRESH_COOKIE)!);

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${oldRefresh}`);
    expect(refreshRes.status).toBe(200);
    const newRefresh = cookieValue(findSetCookie(setCookiesFrom(refreshRes), REFRESH_COOKIE)!);

    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${oldRefresh}`);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('UNAUTHORIZED');

    // Semua token dalam family sudah dicabut, termasuk token terbaru.
    expect(repo.tokens.every((t) => t.revokedAt !== null)).toBe(true);

    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${newRefresh}`);
    expect(afterReuse.status).toBe(401);
  });

  it('refresh token kedaluwarsa → 401 dan dicabut', async () => {
    await registerUser('budi@example.com');
    const loginRes = await login('budi@example.com');
    const refreshToken = cookieValue(findSetCookie(setCookiesFrom(loginRes), REFRESH_COOKIE)!);

    currentTime = new Date(currentTime.getTime() + 604800 * 1000 + 10_000);
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${refreshToken}`);

    expect(res.status).toBe(401);
    expect(repo.tokens[0].revokedAt).not.toBeNull();
  });

  it('logout: wajib access cookie + CSRF, mencabut refresh token, dan menghapus cookie', async () => {
    await registerUser('budi@example.com');
    const loginRes = await login('budi@example.com');
    const setCookies = setCookiesFrom(loginRes);
    const cookieHeader = cookieHeaderFrom(setCookies);
    const csrf = cookieValue(findSetCookie(setCookies, CSRF_COOKIE)!);
    const refreshToken = cookieValue(findSetCookie(setCookies, REFRESH_COOKIE)!);

    const withoutCsrf = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader);
    expect(withoutCsrf.status).toBe(403);
    expect(withoutCsrf.body.error.code).toBe('FORBIDDEN');

    const mismatchCsrf = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', 'csrf-salah');
    expect(mismatchCsrf.status).toBe(403);

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrf);
    expect(logout.status).toBe(204);

    const cleared = setCookiesFrom(logout);
    expect(findSetCookie(cleared, ACCESS_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(findSetCookie(cleared, REFRESH_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);

    const afterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE}=${refreshToken}`);
    expect(afterLogout.status).toBe(401);

    const logoutNoAuth = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', `${CSRF_COOKIE}=${csrf}`)
      .set('X-CSRF-Token', csrf);
    expect(logoutNoAuth.status).toBe(401);
  });

  it('AC-03: requireRole menolak peran yang salah dengan 403 FORBIDDEN', async () => {
    await registerUser('seeker@example.com', 'seeker');
    await registerUser('employer@example.com', 'employer');
    // Admin dibuat lewat seed internal (bukan registrasi publik — FR-AUT-12).
    await repo.createUser({
      email: 'admin@example.com',
      passwordHash: await hashPassword('Rahasia123'),
      role: 'admin',
      consentAt: new Date(),
    });

    const mini = express();
    mini.use(requestIdMiddleware);
    mini.use(cookieParser());
    mini.get(
      '/employer-only',
      createAuthenticate(authService),
      requireRole('employer'),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    mini.use(notFoundHandler);
    mini.use(errorHandler);

    const seekerLogin = await login('seeker@example.com');
    const seekerAccess = cookieValue(findSetCookie(setCookiesFrom(seekerLogin), ACCESS_COOKIE)!);

    const seekerRes = await request(mini)
      .get('/employer-only')
      .set('Cookie', `${ACCESS_COOKIE}=${seekerAccess}`);
    expect(seekerRes.status).toBe(403);
    expect(seekerRes.body.error.code).toBe('FORBIDDEN');
    expect(seekerRes.body.error.request_id).toBe(seekerRes.headers['x-request-id']);

    const employerLogin = await login('employer@example.com');
    const employerAccess = cookieValue(findSetCookie(setCookiesFrom(employerLogin), ACCESS_COOKIE)!);
    const employerRes = await request(mini)
      .get('/employer-only')
      .set('Cookie', `${ACCESS_COOKIE}=${employerAccess}`);
    expect(employerRes.status).toBe(200);
    expect(employerRes.body).toEqual({ ok: true });

    const adminLogin = await login('admin@example.com');
    const adminAccess = cookieValue(findSetCookie(setCookiesFrom(adminLogin), ACCESS_COOKIE)!);
    const adminRes = await request(mini)
      .get('/employer-only')
      .set('Cookie', `${ACCESS_COOKIE}=${adminAccess}`);
    expect(adminRes.status).toBe(403);

    const unauth = await request(mini).get('/employer-only');
    expect(unauth.status).toBe(401);
  });

  it('access token tidak valid → 401 UNAUTHORIZED', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${ACCESS_COOKIE}=token.tidak.valid`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('Peran pengguna yang dikembalikan /auth/me bertipe PublicUser (tanpa passwordHash)', async () => {
    await registerUser('budi@example.com');
    const loginRes = await login('budi@example.com');
    const access = cookieValue(findSetCookie(setCookiesFrom(loginRes), ACCESS_COOKIE)!);

    const me = await request(app).get('/api/v1/auth/me').set('Cookie', `${ACCESS_COOKIE}=${access}`);
    const user = me.body.user as PublicUser;
    expect(user).toEqual({ id: expect.any(String), email: 'budi@example.com', role: 'seeker' });
  });
});
