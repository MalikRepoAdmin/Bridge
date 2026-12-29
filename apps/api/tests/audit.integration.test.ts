import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import { createApp } from '../src/app.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';
import { createRecordingNotificationPort } from './helpers/in-memory-notifications.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('T-ANA-02 integrasi audit auth.login terhadap PostgreSQL', () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `tana02.${suffix}@example.com`;
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user.deleteMany({ where: { email } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('login berhasil mencatat satu baris audit_logs auth.login tanpa PII/token mentah dan anonimisasi user_id berjalan', async () => {
    if (!databaseUrl) return;

    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      notificationService: createRecordingNotificationPort(),
    });

    const register = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Rahasia123',
      role: 'seeker',
      consent: true,
    });
    expect(register.status).toBe(201);
    const userId = register.body.user.id as string;
    expect(userId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: 'Rahasia123' });
    expect(login.status).toBe(200);

    const client = createDatabaseClient({ connectionString: databaseUrl });
    prisma = client;

    const logs = await client.auditLog.findMany({
      where: { action: 'auth.login', entity: 'users', entityId: userId },
    });
    expect(logs).toHaveLength(1);

    const log = logs[0];
    expect(log.userId).toBe(userId);
    expect(log.action).toBe('auth.login');
    expect(log.entity).toBe('users');
    expect(log.entityId).toBe(userId);
    expect(log.metadata).toBeNull();

    const serialized = JSON.stringify(log);
    expect(serialized).not.toContain(email);
    expect(serialized).not.toContain('Rahasia123');

    // NFR-PRV-04: user dihapus → audit_logs.user_id menjadi NULL, baris audit tetap utuh.
    await client.user.delete({ where: { id: userId } });
    const afterDelete = await client.auditLog.findUnique({ where: { id: log.id } });
    expect(afterDelete).not.toBeNull();
    expect(afterDelete?.userId).toBeNull();
    expect(afterDelete?.action).toBe('auth.login');
  });
});
