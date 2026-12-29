import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import {
  PASSWORD_RESET_REQUEST_MESSAGE,
  PASSWORD_RESET_SUCCESS_MESSAGE,
  createAuthService,
  hashToken,
  type AuthService,
} from '@bridge/auth';
import {
  createNotificationService,
  EmailDeliveryError,
  type EmailProvider,
  type NotificationPort,
  type OutgoingEmail,
} from '@bridge/notifications';
import { createApp } from '../src/app.js';
import { InMemoryAuthRepository, TEST_PASSWORD, seedTestUser } from './helpers/in-memory-auth.js';
import {
  InMemoryNotificationRepository,
  createCapturingNotificationLogger,
  type CapturedNotificationLog,
} from './helpers/in-memory-notifications.js';

const TEST_ENV = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  FRONTEND_URL: 'https://app.bridge.id',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
  ACCESS_TOKEN_TTL_SECONDS: '900',
  REFRESH_TOKEN_TTL_SECONDS: '604800',
});

const FRONTEND_URL = 'https://app.bridge.id';
const RESET_TTL_SECONDS = 1800;

describe('T-AUT-06 lupa & reset kata sandi + email Brevo', () => {
  let repo: InMemoryAuthRepository;
  let notificationRepo: InMemoryNotificationRepository;
  let notificationLogs: CapturedNotificationLog[];
  let emailCalls: OutgoingEmail[];
  let currentTime: Date;
  let providerShouldFail: boolean;
  let authService: AuthService;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    currentTime = new Date('2026-12-28T12:00:00.000Z');
    repo = new InMemoryAuthRepository();
    notificationRepo = new InMemoryNotificationRepository();
    const captured = createCapturingNotificationLogger();
    notificationLogs = captured.logs;
    emailCalls = [];
    providerShouldFail = false;

    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push(message);
        if (providerShouldFail) {
          throw new EmailDeliveryError('Brevo API menolak email (HTTP 500)', {
            providerStatus: 500,
            retryable: true,
          });
        }
        return { providerMessageId: `<msg-${emailCalls.length}@brevo>` };
      },
    };

    const notificationService: NotificationPort = createNotificationService({
      provider,
      repository: notificationRepo,
      logger: captured.logger,
      now: () => currentTime,
    });

    authService = createAuthService(repo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      notifications: notificationService,
      frontendUrl: FRONTEND_URL,
      passwordResetTokenTtlSeconds: RESET_TTL_SECONDS,
      now: () => currentTime,
    });

    app = createApp(TEST_ENV, { authService });
  });

  function postForgot(email: string, requestId?: string) {
    const req = request(app).post('/api/v1/auth/password/forgot').send({ email });
    return requestId ? req.set('X-Request-ID', requestId) : req;
  }

  function postReset(token: string, newPassword: string) {
    return request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token, new_password: newPassword });
  }

  function extractResetToken(message: OutgoingEmail): string {
    const match = message.text.match(/\/reset-password\?token=([A-Za-z0-9_-]+)/);
    if (!match) {
      throw new Error('Token reset tidak ditemukan di email');
    }
    return decodeURIComponent(match[1]);
  }

  it('konfigurasi env FRONTEND_URL dan PASSWORD_RESET_TOKEN_TTL_SECONDS memiliki default & override', () => {
    const defaults = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
    });
    expect(defaults.FRONTEND_URL).toBe('http://localhost:5173');
    expect(defaults.PASSWORD_RESET_TOKEN_TTL_SECONDS).toBe(1800);

    const custom = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
      FRONTEND_URL: 'https://bridge.example',
      PASSWORD_RESET_TOKEN_TTL_SECONDS: '600',
    });
    expect(custom.FRONTEND_URL).toBe('https://bridge.example');
    expect(custom.PASSWORD_RESET_TOKEN_TTL_SECONDS).toBe(600);
  });

  it('forgot untuk pengguna aktif → 202 generik, token 32 byte di-hash & kedaluwarsa 30 menit, email Brevo terkirim tanpa token di DB/log', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');

    const res = await postForgot('BUDI@Example.com', 'req-forgot-1');

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ message: PASSWORD_RESET_REQUEST_MESSAGE });
    expect(repo.resetTokens).toHaveLength(1);

    const stored = repo.resetTokens[0];
    expect(stored).toMatchObject({
      userId: user.id,
      usedAt: null,
      expiresAt: new Date('2026-12-28T12:30:00.000Z'),
    });
    expect(stored.tokenHash).toMatch(/^[0-9a-f]{64}$/);

    expect(emailCalls).toHaveLength(1);
    const email = emailCalls[0];
    expect(email.to).toBe('budi@example.com');
    expect(email.template).toBe('password_reset');

    const rawToken = extractResetToken(email);
    expect(rawToken.length).toBeGreaterThanOrEqual(43);
    expect(stored.tokenHash).toBe(hashToken(rawToken));
    expect(stored.tokenHash).not.toBe(rawToken);
    expect(email.text).toContain(`${FRONTEND_URL}/reset-password?token=${rawToken}`);
    expect(email.html).toContain(`${FRONTEND_URL}/reset-password?token=${rawToken}`);
    expect(email.text).toContain('30 menit');

    expect(notificationRepo.records).toHaveLength(1);
    expect(notificationRepo.records[0]).toMatchObject({
      userId: user.id,
      type: 'auth.password_reset',
      channel: 'email',
      status: 'sent',
    });
    expect(JSON.stringify(notificationRepo.records)).not.toContain(rawToken);
    expect(JSON.stringify(notificationLogs)).not.toContain(rawToken);
    expect(JSON.stringify(notificationLogs)).toContain('req-forgot-1');
  });

  it('respons forgot selalu generik untuk email terdaftar, tidak dikenal, dan akun terhapus', async () => {
    await seedTestUser(repo, 'budi@example.com', 'seeker');
    const deleted = await seedTestUser(repo, 'terhapus@example.com', 'seeker');
    deleted.deletedAt = new Date('2026-12-27T00:00:00.000Z');

    const known = await postForgot('budi@example.com');
    const unknown = await postForgot('tidak-ada@example.com');
    const removed = await postForgot('terhapus@example.com');

    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(removed.status).toBe(202);
    expect(unknown.body).toEqual({ message: PASSWORD_RESET_REQUEST_MESSAGE });
    expect(removed.body).toEqual(unknown.body);
    expect(known.body).toEqual(unknown.body);

    // Hanya email pengguna aktif yang membuat token & mengirim email.
    expect(repo.resetTokens).toHaveLength(1);
    expect(repo.resetTokens[0].userId).toBe(repo.users[0].id);
    expect(emailCalls).toHaveLength(1);
    expect(emailCalls[0].to).toBe('budi@example.com');
  });

  it('forgot dengan format email tidak valid → 422 VALIDATION_ERROR tanpa token/email', async () => {
    const res = await postForgot('bukan-email');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      res.body.error.details.some((detail: { field?: string }) => detail.field === 'body.email'),
    ).toBe(true);
    expect(repo.resetTokens).toHaveLength(0);
    expect(emailCalls).toHaveLength(0);
  });

  it('reset token valid → 200, password diubah argon2id, token terpakai, refresh token dicabut, email konfirmasi terkirim', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    const oldSession = await authService.login({
      email: user.email,
      password: TEST_PASSWORD,
    });
    expect(repo.tokens).toHaveLength(1);
    expect(repo.tokens[0].revokedAt).toBeNull();

    const forgotRes = await postForgot(user.email, 'req-forgot-2');
    expect(forgotRes.status).toBe(202);
    const rawToken = extractResetToken(emailCalls[0]);
    const newPassword = 'SandiBaru456';

    const res = await postReset(rawToken, newPassword);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: PASSWORD_RESET_SUCCESS_MESSAGE });
    expect(repo.resetTokens[0].usedAt).toEqual(currentTime);
    expect(repo.users[0].passwordHash).toMatch(/^\$argon2id\$/);
    expect(repo.users[0].passwordHash).not.toContain(newPassword);
    expect(repo.tokens[0].revokedAt).toEqual(currentTime);

    // Password lama gagal, password baru berhasil; refresh token lama dicabut.
    await expect(
      authService.login({ email: user.email, password: TEST_PASSWORD }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    const newSession = await authService.login({ email: user.email, password: newPassword });
    expect(newSession.user).toEqual({ id: user.id, email: user.email, role: 'seeker' });
    await expect(authService.refresh(oldSession.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });

    // Email konfirmasi terkirim tanpa token.
    expect(emailCalls).toHaveLength(2);
    const confirmation = emailCalls[1];
    expect(confirmation.to).toBe(user.email);
    expect(confirmation.template).toBe('password_reset_confirmation');
    expect(confirmation.text).toContain('berhasil diperbarui');
    expect(confirmation.text).not.toContain(rawToken);
    expect(notificationRepo.records).toHaveLength(2);
    expect(notificationRepo.records[1]).toMatchObject({
      userId: user.id,
      type: 'auth.password_reset_confirmed',
      channel: 'email',
      status: 'sent',
    });
    expect(JSON.stringify(notificationRepo.records)).not.toContain(rawToken);
  });

  it('token sekali pakai: penggunaan ulang token yang sama ditolak 422 tanpa mengubah password', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    await postForgot(user.email);
    const rawToken = extractResetToken(emailCalls[0]);

    expect((await postReset(rawToken, 'SandiBaru456')).status).toBe(200);
    const hashAfterFirstReset = repo.users[0].passwordHash;

    const second = await postReset(rawToken, 'SandiLain789');
    expect(second.status).toBe(422);
    expect(second.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      second.body.error.details.some((detail: { field?: string }) => detail.field === 'token'),
    ).toBe(true);
    expect(repo.users[0].passwordHash).toBe(hashAfterFirstReset);
    await expect(
      authService.login({ email: user.email, password: 'SandiLain789' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(emailCalls).toHaveLength(2);
  });

  it('token kedaluwarsa (> 30 menit) ditolak 422 dan password tidak berubah', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    await postForgot(user.email);
    const rawToken = extractResetToken(emailCalls[0]);

    currentTime = new Date(currentTime.getTime() + RESET_TTL_SECONDS * 1000 + 1);

    const res = await postReset(rawToken, 'SandiBaru456');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(repo.resetTokens[0].usedAt).toBeNull();

    const session = await authService.login({ email: user.email, password: TEST_PASSWORD });
    expect(session.user.id).toBe(user.id);
    expect(emailCalls).toHaveLength(1);
  });

  it('token tidak dikenal/kosong, password lemah, dan akun terhapus ditolak 422 VALIDATION_ERROR', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    await postForgot(user.email);
    const rawToken = extractResetToken(emailCalls[0]);

    const unknown = await postReset('token-tidak-dikenal', 'SandiBaru456');
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      unknown.body.error.details.some((detail: { field?: string }) => detail.field === 'token'),
    ).toBe(true);

    const empty = await postReset('', 'SandiBaru456');
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const weak = await postReset(rawToken, 'lemah');
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');
    expect(
      weak.body.error.details.some((detail: { field?: string }) => detail.field === 'body.new_password'),
    ).toBe(true);
    expect(repo.resetTokens[0].usedAt).toBeNull();

    user.deletedAt = new Date('2026-12-27T00:00:00.000Z');
    const deleted = await postReset(rawToken, 'SandiBaru456');
    expect(deleted.status).toBe(422);
    expect(deleted.body.error.code).toBe('VALIDATION_ERROR');
    expect(repo.resetTokens[0].usedAt).toBeNull();
    expect(emailCalls).toHaveLength(1);
  });

  it('reset dengan salah satu dari dua token forgot menginvalidasi token lainnya', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    await postForgot(user.email);
    await postForgot(user.email);
    expect(emailCalls).toHaveLength(2);
    const firstToken = extractResetToken(emailCalls[0]);
    const secondToken = extractResetToken(emailCalls[1]);

    const res = await postReset(secondToken, 'SandiBaru456');
    expect(res.status).toBe(200);
    expect(repo.resetTokens.every((token) => token.usedAt !== null)).toBe(true);

    const withFirst = await postReset(firstToken, 'SandiLain789');
    expect(withFirst.status).toBe(422);
    expect(withFirst.body.error.code).toBe('VALIDATION_ERROR');

    const session = await authService.login({ email: user.email, password: 'SandiBaru456' });
    expect(session.user.id).toBe(user.id);
  });

  it('kegagalan email Brevo tidak menggagalkan forgot/reset dan tetap tercatat failed', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    providerShouldFail = true;

    const forgotRes = await postForgot(user.email, 'req-fail-email');
    expect(forgotRes.status).toBe(202);
    expect(forgotRes.body).toEqual({ message: PASSWORD_RESET_REQUEST_MESSAGE });
    expect(repo.resetTokens).toHaveLength(1);
    expect(notificationRepo.records[0]).toMatchObject({
      type: 'auth.password_reset',
      status: 'failed',
    });

    const rawToken = extractResetToken(emailCalls[0]);
    const resetRes = await postReset(rawToken, 'SandiBaru456');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body).toEqual({ message: PASSWORD_RESET_SUCCESS_MESSAGE });
    expect(notificationRepo.records[1]).toMatchObject({
      type: 'auth.password_reset_confirmed',
      status: 'failed',
    });

    const session = await authService.login({ email: user.email, password: 'SandiBaru456' });
    expect(session.user.id).toBe(user.id);
  });

  it('NotificationPort yang melempar error pun tidak menggagalkan forgot/reset', async () => {
    const user = await seedTestUser(repo, 'budi@example.com', 'seeker');
    const capturing: OutgoingEmail[] = [];
    const throwingPort: NotificationPort = {
      async notifyInApp() {
        throw new Error('notif in-app boom');
      },
      async sendEmail(input) {
        throw new Error(`notif boom ${input.to}`);
      },
    };
    const throwingService = createAuthService(repo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      notifications: throwingPort,
      frontendUrl: FRONTEND_URL,
      now: () => currentTime,
    });
    const throwingApp = createApp(TEST_ENV, { authService: throwingService });

    const forgotRes = await request(throwingApp)
      .post('/api/v1/auth/password/forgot')
      .send({ email: user.email });
    expect(forgotRes.status).toBe(202);
    expect(capturing).toHaveLength(0);
    expect(repo.resetTokens).toHaveLength(1);

    // Ambil token langsung dari hash tidak mungkin; buat token baru lewat service dengan repo yang sama
    // dan pastikan reset tetap berhasil meski port notifikasi melempar.
    const rawToken = 'token-uji-port-melempar';
    await repo.createPasswordResetToken({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(currentTime.getTime() + 60_000),
    });
    const resetRes = await request(throwingApp)
      .post('/api/v1/auth/password/reset')
      .send({ token: rawToken, new_password: 'SandiBaru456' });
    expect(resetRes.status).toBe(200);
    const session = await throwingService.login({ email: user.email, password: 'SandiBaru456' });
    expect(session.user.id).toBe(user.id);
  });
});
