import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { hashPassword } from '@bridge/auth';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import { createApp } from '../src/app.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';
import { createRecordingNotificationPort } from './helpers/in-memory-notifications.js';
import { TEST_PASSWORD } from './helpers/in-memory-auth.js';
import { loginTestUser } from './helpers/in-memory-profiles.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('T-ANA-03 integrasi GET /admin/audit-logs PostgreSQL', () => {
  const suffix = randomUUID().slice(0, 8);
  const adminEmail = `tana03.admin.${suffix}@example.com`;
  const seekerEmail = `tana03.seeker.${suffix}@example.com`;
  const entity = `tana03_audit_${suffix}`;
  const actionPrefix = `test.tana03.${suffix}`;
  let prisma: DatabaseClient | undefined;
  let adminId: string | undefined;
  let seekerId: string | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    if (adminId) {
      await prisma.user.deleteMany({ where: { id: adminId } }).catch(() => undefined);
    }
    if (seekerId) {
      await prisma.user.deleteMany({ where: { id: seekerId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it('admin dapat memfilter, memaginasi, dan mengurutkan log dari DB; non-admin ditolak 403; tidak ada endpoint mutasi', async () => {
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
    const client = createDatabaseClient({ connectionString: databaseUrl });
    prisma = client;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const admin = await client.user.create({
      data: {
        email: adminEmail,
        passwordHash,
        role: 'admin',
        consentAt: new Date('2026-12-30T00:00:00.000Z'),
      },
    });
    adminId = admin.id;
    const seeker = await client.user.create({
      data: {
        email: seekerEmail,
        passwordHash,
        role: 'seeker',
        consentAt: new Date('2026-12-30T00:00:00.000Z'),
      },
    });
    seekerId = seeker.id;

    const entityId1 = randomUUID();
    const entityId2 = randomUUID();
    const seeded = [
      await client.auditLog.create({
        data: {
          userId: admin.id,
          action: `${actionPrefix}.first`,
          entity,
          entityId: entityId1,
          metadata: { step: 1 },
          createdAt: new Date('2026-12-28T08:00:00.000Z'),
        },
      }),
      await client.auditLog.create({
        data: {
          userId: seeker.id,
          action: `${actionPrefix}.second`,
          entity,
          entityId: entityId2,
          metadata: { step: 2 },
          createdAt: new Date('2026-12-28T09:00:00.000Z'),
        },
      }),
      await client.auditLog.create({
        data: {
          userId: admin.id,
          action: `${actionPrefix}.third`,
          entity,
          entityId: entityId1,
          metadata: null,
          createdAt: new Date('2026-12-28T10:00:00.000Z'),
        },
      }),
    ];

    const adminAuth = await loginTestUser(app, adminEmail);
    const seekerAuth = await loginTestUser(app, seekerEmail);

    const forbidden = await request(app)
      .get(`/api/v1/admin/audit-logs?entity=${entity}`)
      .set('Cookie', seekerAuth.accessCookie);
    expect(forbidden.status).toBe(403);

    const page1 = await request(app)
      .get(`/api/v1/admin/audit-logs?entity=${entity}&limit=2&page=1`)
      .set('Cookie', adminAuth.accessCookie);
    expect(page1.status).toBe(200);
    expect(page1.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
    expect(page1.body.data.map((item: { id: string }) => item.id)).toEqual([
      seeded[2].id,
      seeded[1].id,
    ]);
    expect(page1.body.data[0]).toMatchObject({
      user_id: admin.id,
      action: `${actionPrefix}.third`,
      entity,
      entity_id: entityId1,
      metadata: null,
      created_at: '2026-12-28T10:00:00.000Z',
    });

    const page2 = await request(app)
      .get(`/api/v1/admin/audit-logs?entity=${entity}&limit=2&page=2`)
      .set('Cookie', adminAuth.accessCookie);
    expect(page2.status).toBe(200);
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(page2.body.data.map((item: { id: string }) => item.id)).toEqual([
      seeded[0].id,
    ]);

    const prefixFilter = await request(app)
      .get(
        `/api/v1/admin/audit-logs?entity=${entity}&action=${encodeURIComponent(`${actionPrefix}.s`)}`,
      )
      .set('Cookie', adminAuth.accessCookie);
    expect(prefixFilter.status).toBe(200);
    expect(prefixFilter.body.meta.total).toBe(1);
    expect(prefixFilter.body.data[0].id).toBe(seeded[1].id);

    const combined = await request(app)
      .get(
        `/api/v1/admin/audit-logs?entity=${entity}&user_id=${seeker.id}&entity_id=${entityId2}&from=2026-12-28T09:00:00.000Z&to=2026-12-28T09:00:00.000Z`,
      )
      .set('Cookie', adminAuth.accessCookie);
    expect(combined.status).toBe(200);
    expect(combined.body.meta.total).toBe(1);
    expect(combined.body.data[0].id).toBe(seeded[1].id);

    const invalid = await request(app)
      .get('/api/v1/admin/audit-logs?from=bukan-tanggal')
      .set('Cookie', adminAuth.accessCookie);
    expect(invalid.status).toBe(422);

    const mutation = await request(app)
      .delete('/api/v1/admin/audit-logs')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(mutation.status).toBe(404);
  });
});
