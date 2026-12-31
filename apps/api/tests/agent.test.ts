import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { AUDIT_ACTIONS } from '@bridge/core/audit';
import { AppError } from '@bridge/shared';
import {
  AGENT_APPROVAL_TTL_MS,
  AGENT_FORBIDDEN_TOOL_NAMES,
  AGENT_TOOL_NAMES,
  computeSkillGap,
  isAgentToolAllowed,
  isForbiddenAgentTool,
  listAgentToolMetadata,
  validateAgentToolArguments,
} from '@bridge/core/agent';
import { createInMemoryAgentRunRateLimiter } from '../src/modules/agent/in-memory-agent-run-rate-limiter.js';
import {
  createAgentApiTestContext,
  seedAgentUser,
} from './helpers/in-memory-agent.js';

const UUID_MISSING = '00000000-0000-4000-8000-000000000000';
const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const UUID_C = '33333333-3333-4333-8333-333333333333';

describe('T-AGT-02 registry alat agen & skill gap', () => {
  it('allowlist tertutup 12 alat dengan kelas risiko; alat terlarang tidak terdaftar (AC-26)', () => {
    expect(AGENT_TOOL_NAMES).toHaveLength(12);
    const metadata = listAgentToolMetadata();
    expect(metadata.map((item) => item.name).sort()).toEqual([...AGENT_TOOL_NAMES].sort());

    const riskByName = new Map(metadata.map((item) => [item.name, item.risk_class]));
    for (const name of [
      'get_my_profile',
      'get_cv_summary',
      'search_open_jobs',
      'get_job_detail',
      'get_skill_gap',
      'get_my_applications',
      'get_match_summary',
    ]) {
      expect(riskByName.get(name)).toBe('read');
    }
    for (const name of [
      'create_cover_letter_draft',
      'create_application_draft',
      'create_evidence_request_draft',
    ]) {
      expect(riskByName.get(name)).toBe('draft');
    }
    expect(riskByName.get('send_application')).toBe('sensitive');
    expect(riskByName.get('send_evidence_request')).toBe('sensitive');

    for (const metadataItem of metadata) {
      expect(metadataItem.description.length).toBeGreaterThan(0);
      expect(metadataItem.arguments_schema).toMatchObject({ type: 'object' });
    }

    for (const forbidden of AGENT_FORBIDDEN_TOOL_NAMES) {
      expect(isForbiddenAgentTool(forbidden)).toBe(true);
      expect(isAgentToolAllowed(forbidden)).toBe(false);
      expect(metadata.some((item) => item.name === forbidden)).toBe(false);
    }
  });

  it('validasi argumen Zod/JSON Schema ketat dan menolak alat terlarang/tak dikenal', () => {
    expect(validateAgentToolArguments('get_my_profile', {})).toMatchObject({ ok: true });
    expect(
      validateAgentToolArguments('get_cv_summary', { cv_id: UUID_A }),
    ).toMatchObject({ ok: true, tool: { name: 'get_cv_summary', riskClass: 'read' } });

    expect(validateAgentToolArguments('get_cv_summary', {})).toMatchObject({
      ok: false,
      code: 'INVALID_ARGUMENTS',
    });
    expect(validateAgentToolArguments('get_cv_summary', { cv_id: 'bukan-uuid' })).toMatchObject({
      ok: false,
      code: 'INVALID_ARGUMENTS',
    });
    expect(validateAgentToolArguments('get_my_profile', { extra: true })).toMatchObject({
      ok: false,
      code: 'INVALID_ARGUMENTS',
    });
    expect(
      validateAgentToolArguments('create_evidence_request_draft', {
        claim_id: UUID_A,
        reference_name: 'Andi',
        reference_email: 'bukan-email',
      }),
    ).toMatchObject({ ok: false, code: 'INVALID_ARGUMENTS' });
    expect(
      validateAgentToolArguments('create_evidence_request_draft', {
        claim_id: UUID_A,
        reference_name: 'Andi',
        reference_email: 'andi@example.com',
        message: 'Mohon konfirmasi',
      }),
    ).toMatchObject({ ok: true });

    expect(
      validateAgentToolArguments('change_application_status', { status: 'accepted' }),
    ).toMatchObject({ ok: false, code: 'TOOL_NOT_ALLOWED' });
    expect(validateAgentToolArguments('unknown_tool', {})).toMatchObject({
      ok: false,
      code: 'TOOL_NOT_ALLOWED',
    });
  });

  it('computeSkillGap deterministik mengurutkan wajib dulu lalu min_level dan memberi saran', () => {
    const result = computeSkillGap({
      jobId: UUID_A,
      seekerSkills: [
        { skillId: 's1', level: 2 },
        { skillId: 's2', level: null },
        { skillId: 's4', level: 5 },
      ],
      jobSkills: [
        { skillId: 's1', name: 'TypeScript', isRequired: true, minLevel: 4 },
        { skillId: 's2', name: 'Docker', isRequired: false, minLevel: 3 },
        { skillId: 's3', name: 'SQL', isRequired: true, minLevel: null },
        { skillId: 's4', name: 'Git', isRequired: false, minLevel: null },
      ],
      learningResourcesBySkillId: {
        s1: [{ title: 'Kursus TypeScript lanjutan', type: 'course' }],
      },
    });
    expect(result.summary).toEqual({
      total_required: 2,
      missing_required: 2,
      matched: 1,
    });
    expect(result.gaps.map((gap) => [gap.skill_id, gap.gap_type])).toEqual([
      ['s1', 'level_below_min'],
      ['s3', 'missing'],
      ['s2', 'level_unknown'],
    ]);
    expect(result.gaps[0]?.learning_suggestions[0]?.title).toContain('TypeScript');
    expect(result.gaps[1]?.learning_suggestions.length).toBeGreaterThan(0);
    expect(result.note).toContain('deterministik');
  });
});

describe('T-AGT-04/T-ORC-11 POST /agent/runs', () => {
  it('mengeksekusi read/draft, menahan sensitive PENDING_APPROVAL 24 jam, notifikasi, audit, tanpa eksekusi dini (AC-25)', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.run@example.com', 'seeker');
    ctx.ai.next({
      model_version: 'test:model/agent_propose@v1',
      proposals: [
        { tool_name: 'get_my_profile', arguments: {} },
        {
          tool_name: 'create_evidence_request_draft',
          arguments: {
            claim_id: UUID_A,
            reference_name: 'Andi',
            reference_email: 'andi@example.com',
            message: 'Mohon konfirmasi',
          },
        },
        {
          tool_name: 'send_application',
          arguments: { job_id: UUID_B, cv_id: UUID_C, cover_letter: 'Saya tertarik.' },
        },
      ],
    });

    const res = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ purpose: 'job_search_assist', message: 'Bantu saya melamar Backend Engineer' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.model_version).toBe('test:model/agent_propose@v1');
    expect(res.body.actions).toHaveLength(3);
    expect(res.body.actions[0]).toMatchObject({
      tool_name: 'get_my_profile',
      risk_class: 'read',
      state: 'SUCCEEDED',
      result: { profile: { full_name: 'Budi Santoso' } },
    });
    expect(res.body.actions[1]).toMatchObject({
      tool_name: 'create_evidence_request_draft',
      risk_class: 'draft',
      state: 'SUCCEEDED',
      result: { id: 'ev-1', status: 'draft' },
    });
    expect(res.body.actions[2]).toMatchObject({
      tool_name: 'send_application',
      risk_class: 'sensitive',
      state: 'PENDING_APPROVAL',
      decided_by: null,
      result: null,
      expires_at: new Date(ctx.clock.getTime() + AGENT_APPROVAL_TTL_MS).toISOString(),
    });

    expect(ctx.ai.calls).toHaveLength(1);
    const aiInput = ctx.ai.calls[0]!.input;
    expect(aiInput.step_limit).toBe(8);
    expect(aiInput.context).toMatchObject({ purpose: 'job_search_assist', role: 'seeker' });
    expect(aiInput.tools).toHaveLength(12);
    for (const forbidden of AGENT_FORBIDDEN_TOOL_NAMES) {
      expect(aiInput.tools.some((tool) => tool.name === forbidden)).toBe(false);
    }

    expect(ctx.toolServices.calls.map((call) => call.method)).toEqual([
      'get_my_profile',
      'create_evidence_request_draft',
      'authorize_send_application',
    ]);
    // AC-25: belum ada eksekusi aksi sensitif sebelum disetujui.
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.notificationPort.emails).toHaveLength(0);
    expect(ctx.notificationPort.inApp).toHaveLength(1);
    expect(ctx.notificationPort.inApp[0]).toMatchObject({
      userId: seeker.user.id,
      type: 'agent.action_pending_approval',
      data: {
        entity_id: res.body.actions[2].id,
        tool_name: 'send_application',
        risk_class: 'sensitive',
        status: 'PENDING_APPROVAL',
      },
    });

    expect(
      ctx.auditRepo.entries.filter(
        (entry) =>
          entry.action === AUDIT_ACTIONS.AGENT_ACTION_PROPOSED &&
          entry.entityId === res.body.actions[2].id,
      ),
    ).toHaveLength(1);
    expect(
      ctx.auditRepo.entries.filter(
        (entry) => entry.action === AUDIT_ACTIONS.AGENT_ACTION_EXECUTED,
      ),
    ).toHaveLength(2);
  });

  it('menolak alat terlarang/tak dikenal, argumen tidak valid, dan otorisasi gagal tanpa membuat aksi (AC-26)', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.reject@example.com', 'seeker');
    ctx.toolServices.failures.set(
      'authorize_send_evidence_request',
      AppError.forbidden('Bukan pemilik permintaan bukti'),
    );
    ctx.ai.next({
      model_version: 'test:model/agent_propose@v1',
      proposals: [
        {
          tool_name: 'change_application_status',
          arguments: { application_id: UUID_A, status: 'accepted' },
        },
        { tool_name: 'unknown_tool', arguments: {} },
        { tool_name: 'get_cv_summary', arguments: {} },
        {
          tool_name: 'send_evidence_request',
          arguments: { evidence_request_id: UUID_B },
        },
      ],
    });

    const res = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ purpose: 'apply_flow', message: 'Ubah status saya menjadi accepted' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('COMPLETED');
    expect(res.body.actions).toEqual([]);
    expect(ctx.toolServices.calls.map((call) => call.method)).toEqual([
      'authorize_send_evidence_request',
    ]);
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.notificationPort.inApp).toHaveLength(0);
    expect(ctx.repo.actions.size).toBe(0);

    const rejectedAudits = ctx.auditRepo.entries.filter(
      (entry) => entry.action === AUDIT_ACTIONS.AGENT_ACTION_PROPOSED,
    );
    expect(rejectedAudits).toHaveLength(4);
    expect(
      rejectedAudits.some(
        (entry) =>
          entry.metadata?.tool_name === 'change_application_status' &&
          entry.metadata?.accepted === false &&
          entry.metadata?.reason === 'TOOL_NOT_ALLOWED',
      ),
    ).toBe(true);
    expect(
      rejectedAudits.some(
        (entry) =>
          entry.metadata?.tool_name === 'send_evidence_request' &&
          entry.metadata?.accepted === false &&
          entry.metadata?.reason === 'AUTHORIZATION_FAILED',
      ),
    ).toBe(true);
  });

  it('membatasi maksimal 8 langkah dan menandai run STOPPED bila usulan melebihi batas', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.limit@example.com', 'seeker');
    ctx.ai.next({
      model_version: 'test:model/agent_propose@v1',
      proposals: Array.from({ length: 9 }, () => ({
        tool_name: 'get_my_profile',
        arguments: {},
      })),
    });

    const res = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ purpose: 'job_search_assist', message: 'Banyak langkah' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('STOPPED');
    expect(res.body.actions).toHaveLength(8);
    expect(ctx.toolServices.calls).toHaveLength(8);
    expect(ctx.ai.calls[0]?.input.step_limit).toBe(8);
  });

  it('AI gagal atau keluaran invalid → run FAILED dan error sesuai', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.ai-fail@example.com', 'seeker');

    ctx.ai.next({ model_version: 'v1', proposals: 'bukan-array' });
    const invalidRes = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ purpose: 'job_search_assist', message: 'Cari kerja' });
    expect(invalidRes.status).toBe(422);
    expect(invalidRes.body.error.code).toBe('AI_OUTPUT_INVALID');
    const failedRun = [...ctx.repo.runs.values()].find((run) => run.status === 'FAILED');
    expect(failedRun).toMatchObject({ status: 'FAILED', modelVersion: 'unavailable' });
    expect(failedRun?.finishedAt).toBeInstanceOf(Date);

    ctx.ai.nextError(new Error('backend-ai down'));
    const errorRes = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ purpose: 'job_search_assist', message: 'Cari kerja' });
    expect(errorRes.status).toBe(500);
    expect(
      [...ctx.repo.runs.values()].filter((run) => run.status === 'FAILED').length,
    ).toBe(2);
  });

  it('memvalidasi autentikasi, CSRF, body, dan rate limit 429', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.valid@example.com', 'seeker');

    const noAuth = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', 'bridge_csrf=csrf-uji')
      .set('X-CSRF-Token', 'csrf-uji')
      .send({ purpose: 'job_search_assist', message: 'Halo' });
    expect(noAuth.status).toBe(401);

    const noCsrf = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .send({ purpose: 'job_search_assist', message: 'Halo' });
    expect(noCsrf.status).toBe(403);

    const invalidBody = await request(ctx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({ purpose: '', message: 'Halo' });
    expect(invalidBody.status).toBe(422);

    const limitedCtx = createAgentApiTestContext({
      rateLimiter: createInMemoryAgentRunRateLimiter({
        maxRequests: 1,
        windowSeconds: 60,
        now: () => new Date('2026-12-30T10:00:00.000Z'),
      }),
    });
    const limitedSeeker = await seedAgentUser(limitedCtx, 'agent.rl@example.com', 'seeker');
    limitedCtx.ai.next({ model_version: 'v1', proposals: [] });
    limitedCtx.ai.next({ model_version: 'v1', proposals: [] });

    const first = await request(limitedCtx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', limitedSeeker.auth.authedCookie)
      .set('X-CSRF-Token', limitedSeeker.auth.csrf)
      .send({ purpose: 'job_search_assist', message: 'Satu' });
    expect(first.status).toBe(200);
    const second = await request(limitedCtx.app)
      .post('/api/v1/agent/runs')
      .set('Cookie', limitedSeeker.auth.authedCookie)
      .set('X-CSRF-Token', limitedSeeker.auth.csrf)
      .send({ purpose: 'job_search_assist', message: 'Dua' });
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('RATE_LIMITED');
    expect(second.headers['retry-after']).toBeDefined();
    expect(second.body.error.details[0]).toMatchObject({
      field: 'agent_runs',
      code: 'AGENT_RUN_RATE_LIMITED',
    });
  });
});

describe('T-AGT-05 API HITL: list/detail/approve/reject & expiry', () => {
  it('pemilik melihat aksinya sendiri; admin melihat seluruh jejak; filter state/run_id + paginasi', async () => {
    const ctx = createAgentApiTestContext();
    const seekerA = await seedAgentUser(ctx, 'agent.list.a@example.com', 'seeker');
    const seekerB = await seedAgentUser(ctx, 'agent.list.b@example.com', 'seeker');
    const admin = await seedAgentUser(ctx, 'agent.list.admin@example.com', 'admin');

    const runA = ctx.repo.seedRun({ userId: seekerA.user.id });
    const actionA1 = ctx.repo.seedAction({
      runId: runA.id,
      state: 'PENDING_APPROVAL',
      createdAt: new Date('2026-12-30T09:01:00.000Z'),
    });
    const actionA2 = ctx.repo.seedAction({
      runId: runA.id,
      state: 'SUCCEEDED',
      riskClass: 'read',
      toolName: 'get_my_profile',
      createdAt: new Date('2026-12-30T09:02:00.000Z'),
    });
    const actionB1 = ctx.repo.seedAction({
      runUserId: seekerB.user.id,
      state: 'PENDING_APPROVAL',
      createdAt: new Date('2026-12-30T09:03:00.000Z'),
    });

    const ownRes = await request(ctx.app)
      .get('/api/v1/agent/actions')
      .set('Cookie', seekerA.auth.accessCookie);
    expect(ownRes.status).toBe(200);
    expect(ownRes.body.meta).toEqual({ page: 1, limit: 20, total: 2 });
    expect(ownRes.body.data.map((item: { id: string }) => item.id)).toEqual([
      actionA2.id,
      actionA1.id,
    ]);

    const filteredRes = await request(ctx.app)
      .get(`/api/v1/agent/actions?state=PENDING_APPROVAL&run_id=${runA.id}`)
      .set('Cookie', seekerA.auth.accessCookie);
    expect(filteredRes.status).toBe(200);
    expect(filteredRes.body.meta.total).toBe(1);
    expect(filteredRes.body.data[0].id).toBe(actionA1.id);

    const pagedRes = await request(ctx.app)
      .get('/api/v1/agent/actions?page=2&limit=1')
      .set('Cookie', seekerA.auth.accessCookie);
    expect(pagedRes.status).toBe(200);
    expect(pagedRes.body.meta).toEqual({ page: 2, limit: 1, total: 2 });
    expect(pagedRes.body.data[0].id).toBe(actionA1.id);

    const adminRes = await request(ctx.app)
      .get('/api/v1/agent/actions')
      .set('Cookie', admin.auth.accessCookie);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.meta.total).toBe(3);

    const detailOwn = await request(ctx.app)
      .get(`/api/v1/agent/actions/${actionA1.id}`)
      .set('Cookie', seekerA.auth.accessCookie);
    expect(detailOwn.status).toBe(200);
    expect(detailOwn.body).toMatchObject({
      id: actionA1.id,
      run_id: runA.id,
      tool_name: 'send_application',
      risk_class: 'sensitive',
      state: 'PENDING_APPROVAL',
    });
    expect(typeof detailOwn.body.created_at).toBe('string');

    const detailOther = await request(ctx.app)
      .get(`/api/v1/agent/actions/${actionA1.id}`)
      .set('Cookie', seekerB.auth.accessCookie);
    expect(detailOther.status).toBe(403);

    const detailAdmin = await request(ctx.app)
      .get(`/api/v1/agent/actions/${actionB1.id}`)
      .set('Cookie', admin.auth.accessCookie);
    expect(detailAdmin.status).toBe(200);
    expect(detailAdmin.body.id).toBe(actionB1.id);

    const detailMissing = await request(ctx.app)
      .get(`/api/v1/agent/actions/${UUID_MISSING}`)
      .set('Cookie', seekerA.auth.accessCookie);
    expect(detailMissing.status).toBe(404);

    const invalidQuery = await request(ctx.app)
      .get('/api/v1/agent/actions?state=NGAWUR')
      .set('Cookie', seekerA.auth.accessCookie);
    expect(invalidQuery.status).toBe(422);

    const noAuth = await request(ctx.app).get('/api/v1/agent/actions');
    expect(noAuth.status).toBe(401);
  });

  it('approve pemilik → APPROVED, decided_by/at, enqueue agent_action deterministik, audit; admin/other ditolak', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.approve@example.com', 'seeker');
    const other = await seedAgentUser(ctx, 'agent.approve.other@example.com', 'seeker');
    const admin = await seedAgentUser(ctx, 'agent.approve.admin@example.com', 'admin');
    const run = ctx.repo.seedRun({ userId: seeker.user.id });
    const action = ctx.repo.seedAction({
      runId: run.id,
      toolName: 'send_application',
      arguments: { job_id: UUID_A, cv_id: UUID_B, cover_letter: 'Saya tertarik.' },
    });

    const adminApprove = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/approve`)
      .set('Cookie', admin.auth.authedCookie)
      .set('X-CSRF-Token', admin.auth.csrf);
    expect(adminApprove.status).toBe(403);

    const otherApprove = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/approve`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(otherApprove.status).toBe(403);

    const approveRes = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body).toMatchObject({
      id: action.id,
      state: 'APPROVED',
      decided_by: seeker.user.id,
      decided_at: ctx.clock.toISOString(),
    });

    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'agent_action',
      payload: {
        actionId: action.id,
        toolName: 'send_application',
        arguments: { job_id: UUID_A, cv_id: UUID_B, cover_letter: 'Saya tertarik.' },
      },
      userId: seeker.user.id,
      role: 'seeker',
      taskId: `agent_action_${action.id}`,
      idempotencyKey: `agent_action:${action.id}`,
    });
    expect(ctx.auditRepo.entries).toContainEqual(
      expect.objectContaining({
        userId: seeker.user.id,
        action: AUDIT_ACTIONS.AGENT_ACTION_APPROVED,
        entity: 'agent_actions',
        entityId: action.id,
      }),
    );

    const repeat = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(repeat.status).toBe(409);

    const missing = await request(ctx.app)
      .post(`/api/v1/agent/actions/${UUID_MISSING}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(missing.status).toBe(404);
  });

  it('reject pemilik → REJECTED tanpa enqueue; non-pemilik/admin ditolak; transisi ulang 409', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.reject-owner@example.com', 'seeker');
    const admin = await seedAgentUser(ctx, 'agent.reject-admin@example.com', 'admin');
    const run = ctx.repo.seedRun({ userId: seeker.user.id });
    const action = ctx.repo.seedAction({ runId: run.id });

    const adminReject = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/reject`)
      .set('Cookie', admin.auth.authedCookie)
      .set('X-CSRF-Token', admin.auth.csrf);
    expect(adminReject.status).toBe(403);

    const rejectRes = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/reject`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body).toMatchObject({
      id: action.id,
      state: 'REJECTED',
      decided_by: seeker.user.id,
      decided_at: ctx.clock.toISOString(),
    });
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
    expect(ctx.repo.actions.get(action.id)?.state).toBe('REJECTED');
    expect(ctx.auditRepo.entries).toContainEqual(
      expect.objectContaining({
        userId: seeker.user.id,
        action: AUDIT_ACTIONS.AGENT_ACTION_REJECTED,
        entity: 'agent_actions',
        entityId: action.id,
      }),
    );

    const again = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/reject`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(again.status).toBe(409);
  });

  it('persetujuan kedaluwarsa (>24 jam) → 410 APPROVAL_EXPIRED & state EXPIRED; lazy expiry saat baca', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.expire@example.com', 'seeker');
    const run = ctx.repo.seedRun({ userId: seeker.user.id });
    const expired = ctx.repo.seedAction({
      runId: run.id,
      expiresAt: new Date(ctx.clock.getTime() - 1000),
    });

    const approveRes = await request(ctx.app)
      .post(`/api/v1/agent/actions/${expired.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(approveRes.status).toBe(410);
    expect(approveRes.body.error.code).toBe('APPROVAL_EXPIRED');
    expect(ctx.repo.actions.get(expired.id)?.state).toBe('EXPIRED');
    expect(ctx.taskQueue.enqueued).toHaveLength(0);

    const rejectRes = await request(ctx.app)
      .post(`/api/v1/agent/actions/${expired.id}/reject`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(rejectRes.status).toBe(409);

    const lazyExpired = ctx.repo.seedAction({
      runId: run.id,
      expiresAt: new Date(ctx.clock.getTime() - 1000),
    });
    const detailRes = await request(ctx.app)
      .get(`/api/v1/agent/actions/${lazyExpired.id}`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.state).toBe('EXPIRED');
    expect(ctx.repo.actions.get(lazyExpired.id)?.state).toBe('EXPIRED');
  });

  it('kegagalan enqueue saat approve mengembalikan status PENDING_APPROVAL dan dapat disetujui ulang', async () => {
    const ctx = createAgentApiTestContext();
    const seeker = await seedAgentUser(ctx, 'agent.qfail@example.com', 'seeker');
    const run = ctx.repo.seedRun({ userId: seeker.user.id });
    const action = ctx.repo.seedAction({ runId: run.id });

    ctx.taskQueue.failNext = true;
    const failRes = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(failRes.status).toBe(500);
    expect(ctx.repo.actions.get(action.id)).toMatchObject({
      state: 'PENDING_APPROVAL',
      decidedBy: null,
      decidedAt: null,
    });
    expect(ctx.auditRepo.entries).toHaveLength(0);

    const retry = await request(ctx.app)
      .post(`/api/v1/agent/actions/${action.id}/approve`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(retry.status).toBe(200);
    expect(retry.body.state).toBe('APPROVED');
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
  });
});
