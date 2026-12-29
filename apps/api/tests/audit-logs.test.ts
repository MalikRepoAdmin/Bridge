import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  AuditLogListQuerySchema,
  ListAuditLogsQuerySchema,
  createAuditLogQueryService,
  createAuditService,
  type AuditLogQueryFilters,
  type AuditLogQueryRepository,
  type AuditLogQueryResult,
  type AuditLogRecord,
  type AuditRepository,
  type CreateAuditLogInput,
} from '@bridge/core/audit';
import {
  createProfilesTestContext,
  loginTestUser,
  seedProfilesTestUser,
  type ProfilesTestContext,
} from './helpers/in-memory-profiles.js';

describe('T-ANA-03 API GET /api/v1/admin/audit-logs (FR-ANA-05, FR-ANA-07)', () => {
  let ctx: ProfilesTestContext;

  beforeEach(() => {
    ctx = createProfilesTestContext();
  });

  async function seedActorsAndLogs() {
    const admin = await seedProfilesTestUser(ctx, 'audit.admin@example.com', 'admin');
    const seeker = await seedProfilesTestUser(ctx, 'audit.seeker@example.com', 'seeker');
    const employer = await seedProfilesTestUser(ctx, 'audit.employer@example.com', 'employer');
    const adminAuth = await loginTestUser(ctx.app, admin.email);
    const seekerAuth = await loginTestUser(ctx.app, seeker.email);
    const employerAuth = await loginTestUser(ctx.app, employer.email);

    const jobEntityId = randomUUID();
    const secondJobEntityId = randomUUID();

    const entries: AuditLogRecord[] = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        userId: seeker.id,
        action: 'auth.login',
        entity: 'users',
        entityId: seeker.id,
        metadata: null,
        createdAt: new Date('2026-12-28T08:00:00.000Z'),
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        userId: employer.id,
        action: 'job.published',
        entity: 'jobs',
        entityId: jobEntityId,
        metadata: { status_from: 'draft', status_to: 'open' },
        createdAt: new Date('2026-12-28T09:00:00.000Z'),
      },
      {
        id: '00000000-0000-4000-8000-000000000003',
        userId: admin.id,
        action: 'admin.user_disabled',
        entity: 'users',
        entityId: employer.id,
        metadata: { reason: 'pelanggaran ketentuan' },
        createdAt: new Date('2026-12-28T10:00:00.000Z'),
      },
      {
        id: '00000000-0000-4000-8000-000000000004',
        userId: seeker.id,
        action: 'auth.login',
        entity: 'users',
        entityId: seeker.id,
        metadata: null,
        createdAt: new Date('2026-12-28T11:00:00.000Z'),
      },
      {
        id: '00000000-0000-4000-8000-000000000005',
        userId: null,
        action: 'job.published',
        entity: 'jobs',
        entityId: secondJobEntityId,
        metadata: { source: 'system' },
        createdAt: new Date('2026-12-28T12:00:00.000Z'),
      },
    ];
    ctx.auditRepo.entries.push(...entries);

    return {
      admin,
      seeker,
      employer,
      adminAuth,
      seekerAuth,
      employerAuth,
      jobEntityId,
      secondJobEntityId,
      entries,
    };
  }

  it('mewajibkan autentikasi (401) dan hanya mengizinkan admin (403 untuk seeker/employer)', async () => {
    const { adminAuth, seekerAuth, employerAuth } = await seedActorsAndLogs();

    const anonymous = await request(ctx.app).get('/api/v1/admin/audit-logs');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('UNAUTHORIZED');

    const asSeeker = await request(ctx.app)
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', seekerAuth.accessCookie);
    expect(asSeeker.status).toBe(403);
    expect(asSeeker.body.error.code).toBe('FORBIDDEN');

    const asEmployer = await request(ctx.app)
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', employerAuth.accessCookie);
    expect(asEmployer.status).toBe(403);

    const asAdmin = await request(ctx.app)
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', adminAuth.accessCookie);
    expect(asAdmin.status).toBe(200);
  });

  it('mengembalikan daftar terurut created_at DESC dengan format respons OpenAPI dan paginasi default', async () => {
    const { adminAuth, seeker, admin, entries } = await seedActorsAndLogs();

    const res = await request(ctx.app)
      .get('/api/v1/admin/audit-logs')
      .set('Cookie', adminAuth.accessCookie);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 5 });
    expect(res.body.data.map((item: { id: string }) => item.id)).toEqual(
      [...entries].reverse().map((entry) => entry.id),
    );

    expect(res.body.data[0]).toMatchObject({
      id: '00000000-0000-4000-8000-000000000005',
      user_id: null,
      action: 'job.published',
      entity: 'jobs',
      entity_id: expect.any(String),
      metadata: { source: 'system' },
      created_at: '2026-12-28T12:00:00.000Z',
    });
    expect(res.body.data[1]).toMatchObject({
      id: '00000000-0000-4000-8000-000000000004',
      user_id: seeker.id,
      action: 'auth.login',
      entity: 'users',
      entity_id: seeker.id,
      metadata: null,
      created_at: '2026-12-28T11:00:00.000Z',
    });
    expect(res.body.data[2]).toMatchObject({
      id: '00000000-0000-4000-8000-000000000003',
      user_id: admin.id,
      action: 'admin.user_disabled',
      entity: 'users',
      metadata: { reason: 'pelanggaran ketentuan' },
      created_at: '2026-12-28T10:00:00.000Z',
    });
  });

  it('memfilter user_id, action (persis/prefix), entity, entity_id, rentang from/to, dan kombinasi', async () => {
    const { adminAuth, seeker, employer, jobEntityId, secondJobEntityId } =
      await seedActorsAndLogs();
    const get = (query: string) =>
      request(ctx.app)
        .get(`/api/v1/admin/audit-logs?${query}`)
        .set('Cookie', adminAuth.accessCookie);

    const byUser = await get(`user_id=${seeker.id}`);
    expect(byUser.status).toBe(200);
    expect(byUser.body.meta.total).toBe(2);
    expect(byUser.body.data.map((item: { id: string }) => item.id)).toEqual([
      '00000000-0000-4000-8000-000000000004',
      '00000000-0000-4000-8000-000000000001',
    ]);

    const byActionExact = await get('action=auth.login');
    expect(byActionExact.status).toBe(200);
    expect(byActionExact.body.meta.total).toBe(2);
    expect(
      byActionExact.body.data.every((item: { action: string }) => item.action === 'auth.login'),
    ).toBe(true);

    const byActionPrefix = await get('action=auth');
    expect(byActionPrefix.status).toBe(200);
    expect(byActionPrefix.body.meta.total).toBe(2);

    const byEntity = await get('entity=jobs');
    expect(byEntity.status).toBe(200);
    expect(byEntity.body.meta.total).toBe(2);
    expect(byEntity.body.data.map((item: { id: string }) => item.id)).toEqual([
      '00000000-0000-4000-8000-000000000005',
      '00000000-0000-4000-8000-000000000002',
    ]);

    const byEntityId = await get(`entity_id=${jobEntityId}`);
    expect(byEntityId.status).toBe(200);
    expect(byEntityId.body.meta.total).toBe(1);
    expect(byEntityId.body.data[0].id).toBe('00000000-0000-4000-8000-000000000002');
    expect(
      (await get(`entity_id=${secondJobEntityId}`)).body.data[0].id,
    ).toBe('00000000-0000-4000-8000-000000000005');

    // Rentang waktu inklusif batas from dan to.
    const fromInclusive = await get('from=2026-12-28T09:00:00.000Z');
    expect(fromInclusive.status).toBe(200);
    expect(fromInclusive.body.meta.total).toBe(4);

    const toInclusive = await get('to=2026-12-28T10:00:00.000Z');
    expect(toInclusive.status).toBe(200);
    expect(toInclusive.body.meta.total).toBe(3);

    const range = await get(
      'from=2026-12-28T09:00:00.000Z&to=2026-12-28T11:00:00.000Z',
    );
    expect(range.status).toBe(200);
    expect(range.body.data.map((item: { id: string }) => item.id)).toEqual([
      '00000000-0000-4000-8000-000000000004',
      '00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000002',
    ]);

    // Offset timezone diterima (ISO 8601).
    const offsetRange = await get(
      'from=2026-12-28T16:00:00%2B07:00&to=2026-12-28T19:00:00%2B07:00',
    );
    expect(offsetRange.status).toBe(200);
    expect(offsetRange.body.meta.total).toBe(4);

    const combined = await get(
      `user_id=${seeker.id}&entity=users&from=2026-12-28T10:00:00.000Z`,
    );
    expect(combined.status).toBe(200);
    expect(combined.body.meta.total).toBe(1);
    expect(combined.body.data[0].id).toBe('00000000-0000-4000-8000-000000000004');

    // Filter kosong diabaikan; employer tidak muncul saat filter admin.
    expect((await get(`user_id=${employer.id}`)).body.meta.total).toBe(1);
    expect((await get('action=&entity=')).body.meta.total).toBe(5);
  });

  it('melakukan paginasi page/limit dengan total terfilter', async () => {
    const { adminAuth } = await seedActorsAndLogs();
    const get = (query: string) =>
      request(ctx.app)
        .get(`/api/v1/admin/audit-logs?${query}`)
        .set('Cookie', adminAuth.accessCookie);

    const page1 = await get('page=1&limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.meta).toEqual({ page: 1, limit: 2, total: 5 });
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.data[0].id).toBe('00000000-0000-4000-8000-000000000005');

    const page2 = await get('page=2&limit=2');
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 5 });
    expect(page2.body.data.map((item: { id: string }) => item.id)).toEqual([
      '00000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000002',
    ]);

    const page3 = await get('page=3&limit=2');
    expect(page3.body.data.map((item: { id: string }) => item.id)).toEqual([
      '00000000-0000-4000-8000-000000000001',
    ]);
    expect(page3.body.meta.total).toBe(5);

    const beyond = await get('page=4&limit=2');
    expect(beyond.status).toBe(200);
    expect(beyond.body.data).toEqual([]);
    expect(beyond.body.meta).toEqual({ page: 4, limit: 2, total: 5 });

    const filteredPage = await get('entity=users&page=2&limit=2');
    expect(filteredPage.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(filteredPage.body.data).toHaveLength(1);

    expect((await get('limit=100')).status).toBe(200);
  });

  it('menolak query tidak valid dengan 422 VALIDATION_ERROR', async () => {
    const { adminAuth, seekerAuth } = await seedActorsAndLogs();
    const get = (query: string) =>
      request(ctx.app)
        .get(`/api/v1/admin/audit-logs?${query}`)
        .set('Cookie', adminAuth.accessCookie);

    for (const [query, field] of [
      ['user_id=bukan-uuid', 'query.user_id'],
      ['entity_id=bukan-uuid', 'query.entity_id'],
      ['from=bukan-tanggal', 'query.from'],
      ['to=2026-12-28T25:00:00Z', 'query.to'],
      ['from=2026-12-28T12:00:00Z&to=2026-12-28T08:00:00Z', 'query.to'],
      ['page=0', 'query.page'],
      ['page=abc', 'query.page'],
      ['limit=0', 'query.limit'],
      ['limit=101', 'query.limit'],
      [`action=${'a'.repeat(101)}`, 'query.action'],
      [`entity=${'b'.repeat(101)}`, 'query.entity'],
    ] as const) {
      const res = await get(query);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(
        res.body.error.details.some(
          (detail: { field: string }) => detail.field === field,
        ),
      ).toBe(true);
    }

    // Non-admin tetap 403 walaupun query tidak valid.
    const asSeeker = await request(ctx.app)
      .get('/api/v1/admin/audit-logs?limit=101')
      .set('Cookie', seekerAuth.accessCookie);
    expect(asSeeker.status).toBe(403);
  });

  it('FR-ANA-07: tidak menyediakan endpoint mutasi untuk audit_logs (hanya baca)', async () => {
    const { adminAuth } = await seedActorsAndLogs();

    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      const res = await request(ctx.app)
        [method]('/api/v1/admin/audit-logs')
        .set('Cookie', adminAuth.authedCookie)
        .set('X-CSRF-Token', adminAuth.csrf)
        .send({ action: 'tamper' });
      expect(res.status).toBe(404);
    }

    const deleteById = await request(ctx.app)
      .delete('/api/v1/admin/audit-logs/00000000-0000-4000-8000-000000000001')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf);
    expect(deleteById.status).toBe(404);
  });
});

describe('T-ANA-03 core audit query schema & service', () => {
  it('schema query menormalkan nilai kosong, mentransformasi ISO date, dan menolak input tidak valid', () => {
    expect(AuditLogListQuerySchema).toBe(ListAuditLogsQuerySchema);
    const parsed = ListAuditLogsQuerySchema.parse({
      user_id: randomUUID(),
      action: '  ',
      entity: ' jobs ',
      from: '2026-12-28T16:00:00+07:00',
      to: '2026-12-28T19:00:00+07:00',
    });
    expect(parsed.action).toBeUndefined();
    expect(parsed.entity).toBe('jobs');
    expect(parsed.page).toBe(1);
    expect(parsed.limit).toBe(20);
    expect(parsed.from).toBeInstanceOf(Date);
    expect(parsed.to).toBeInstanceOf(Date);

    expect(() => ListAuditLogsQuerySchema.parse({ from: 'bukan-tanggal' })).toThrow();
    expect(() =>
      ListAuditLogsQuerySchema.parse({
        from: '2026-12-28T12:00:00Z',
        to: '2026-12-28T08:00:00Z',
      }),
    ).toThrow();
    expect(() => ListAuditLogsQuerySchema.parse({ limit: 101 })).toThrow();
  });

  it('service memetakan filter ke repository dan respons snake_case tanpa menulis', async () => {
    const calls: AuditLogQueryFilters[] = [];
    const record: AuditLogRecord = {
      id: randomUUID(),
      userId: randomUUID(),
      action: 'auth.login',
      entity: 'users',
      entityId: randomUUID(),
      metadata: { role: 'admin' },
      createdAt: new Date('2026-12-28T12:00:00.000Z'),
    };
    const repository: AuditLogQueryRepository = {
      async list(filters): Promise<AuditLogQueryResult> {
        calls.push(filters);
        return { data: [record], total: 1 };
      },
    };
    const service = createAuditLogQueryService(repository);
    const query = ListAuditLogsQuerySchema.parse({
      user_id: record.userId,
      action: 'auth',
      entity: 'users',
      entity_id: record.entityId,
      from: '2026-12-28T00:00:00.000Z',
      to: '2026-12-29T00:00:00.000Z',
      page: 2,
      limit: 5,
    });

    const result = await service.list(query);
    expect(calls).toEqual([
      {
        userId: record.userId,
        action: 'auth',
        entity: 'users',
        entityId: record.entityId,
        from: new Date('2026-12-28T00:00:00.000Z'),
        to: new Date('2026-12-29T00:00:00.000Z'),
        page: 2,
        limit: 5,
      },
    ]);
    expect(result).toEqual({
      data: [
        {
          id: record.id,
          user_id: record.userId,
          action: 'auth.login',
          entity: 'users',
          entity_id: record.entityId,
          metadata: { role: 'admin' },
          created_at: '2026-12-28T12:00:00.000Z',
        },
      ],
      meta: { page: 2, limit: 5, total: 1 },
    });
  });

  it('createAuditService tetap kompatibel untuk repository tulis-saja dan menyediakan list bila repo mendukung baca', async () => {
    const baseRecord: AuditLogRecord = {
      id: randomUUID(),
      userId: null,
      action: 'auth.login',
      entity: 'users',
      entityId: null,
      metadata: null,
      createdAt: new Date('2026-12-28T12:00:00.000Z'),
    };
    const writeOnly: AuditRepository = {
      async create(input: CreateAuditLogInput) {
        return { ...baseRecord, ...input, id: baseRecord.id, createdAt: baseRecord.createdAt };
      },
    };
    const writeService = createAuditService(writeOnly);
    expect(writeService.list).toBeUndefined();
    await expect(
      writeService.record({ action: 'auth.login', entity: 'users' }),
    ).resolves.toMatchObject({ id: baseRecord.id });

    const readWrite: AuditRepository & AuditLogQueryRepository = {
      ...writeOnly,
      async list() {
        return { data: [baseRecord], total: 1 };
      },
    };
    const readWriteService = createAuditService(readWrite);
    expect(typeof readWriteService.list).toBe('function');
    const listed = await readWriteService.list!(
      ListAuditLogsQuerySchema.parse({}),
    );
    expect(listed.meta).toEqual({ page: 1, limit: 20, total: 1 });
    expect(listed.data[0].id).toBe(baseRecord.id);
  });
});
