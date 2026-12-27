import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type express from 'express';
import { loadConfig } from '@bridge/config';
import type { TaskQueuePort, TaskRecord } from '@bridge/shared';
import type { UserRecord } from '@bridge/auth';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE } from '../src/modules/auth/cookies.js';
import {
  InMemoryAuthRepository,
  TEST_PASSWORD,
  createTestAuthService,
  seedTestUser,
} from './helpers/in-memory-auth.js';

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

class FakeTaskQueue implements TaskQueuePort {
  records = new Map<string, TaskRecord>();
  calls: string[] = [];

  async enqueue(): Promise<{ taskId: string }> {
    throw new Error('enqueue tidak dipakai di test route');
  }

  async getTask(taskId: string): Promise<TaskRecord | null> {
    this.calls.push(taskId);
    return this.records.get(taskId) ?? null;
  }

  async close(): Promise<void> {
    // tidak ada koneksi
  }
}

describe('T-ARC-06 GET /api/v1/tasks/{id} (kepemilikan & kontrak status)', () => {
  let repo: InMemoryAuthRepository;
  let owner: UserRecord;
  let other: UserRecord;
  let admin: UserRecord;
  let taskQueue: FakeTaskQueue;
  let app: express.Express;
  let ownerCookie: string;
  let otherCookie: string;
  let adminCookie: string;

  beforeEach(async () => {
    repo = new InMemoryAuthRepository();
    owner = await seedTestUser(repo, 'owner@example.com', 'seeker');
    other = await seedTestUser(repo, 'other@example.com', 'seeker');
    admin = await seedTestUser(repo, 'admin@example.com', 'admin');

    const authService = createTestAuthService(repo);
    taskQueue = new FakeTaskQueue();
    app = createApp(TEST_ENV, { authService, taskQueue });

    const ownerSession = await authService.login({ email: owner.email, password: TEST_PASSWORD });
    const otherSession = await authService.login({ email: other.email, password: TEST_PASSWORD });
    const adminSession = await authService.login({ email: admin.email, password: TEST_PASSWORD });

    ownerCookie = `${ACCESS_COOKIE}=${ownerSession.accessToken}`;
    otherCookie = `${ACCESS_COOKIE}=${otherSession.accessToken}`;
    adminCookie = `${ACCESS_COOKIE}=${adminSession.accessToken}`;
  });

  it('tanpa cookie autentikasi → 401 dengan format galat seragam', async () => {
    const res = await request(app)
      .get('/api/v1/tasks/11111111-1111-4111-8111-111111111111')
      .set('X-Request-ID', 'req-task-401');

    expect(res.status).toBe(401);
    expect(res.headers['x-request-id']).toBe('req-task-401');
    expect(res.body.error).toMatchObject({
      code: 'UNAUTHORIZED',
      request_id: 'req-task-401',
    });
    expect(taskQueue.calls).toHaveLength(0);
  });

  it('tugas tidak ditemukan → 404 NOT_FOUND', async () => {
    const res = await request(app)
      .get('/api/v1/tasks/11111111-1111-4111-8111-111111111111')
      .set('Cookie', ownerCookie);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(taskQueue.calls).toEqual(['11111111-1111-4111-8111-111111111111']);
  });

  it('pemilik melihat status tugasnya dalam format snake_case OpenAPI', async () => {
    const taskId = '22222222-2222-4222-8222-222222222222';
    taskQueue.records.set(taskId, {
      taskId,
      status: 'processing',
      owner: { userId: owner.id, role: 'seeker' },
      error: null,
    });

    const res = await request(app).get(`/api/v1/tasks/${taskId}`).set('Cookie', ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      task_id: taskId,
      status: 'processing',
      owner: { user_id: owner.id, role: 'seeker' },
      error: null,
    });
    expect(res.body.taskId).toBeUndefined();
    expect(res.body.result).toBeUndefined();
  });

  it('status success menyertakan result dan error null', async () => {
    const taskId = '33333333-3333-4333-8333-333333333333';
    taskQueue.records.set(taskId, {
      taskId,
      status: 'success',
      owner: { userId: owner.id, role: 'seeker' },
      result: { parsed: true },
      error: null,
    });

    const res = await request(app).get(`/api/v1/tasks/${taskId}`).set('Cookie', ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      task_id: taskId,
      status: 'success',
      owner: { user_id: owner.id, role: 'seeker' },
      result: { parsed: true },
      error: null,
    });
  });

  it('status failed menyertakan pesan error dan tanpa result', async () => {
    const taskId = '44444444-4444-4444-8444-444444444444';
    taskQueue.records.set(taskId, {
      taskId,
      status: 'failed',
      owner: { userId: owner.id, role: 'seeker' },
      error: 'AI provider down',
    });

    const res = await request(app).get(`/api/v1/tasks/${taskId}`).set('Cookie', ownerCookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      task_id: taskId,
      status: 'failed',
      owner: { user_id: owner.id, role: 'seeker' },
      error: 'AI provider down',
    });
    expect(res.body.result).toBeUndefined();
  });

  it('pengguna lain bukan pemilik → 403 FORBIDDEN', async () => {
    const taskId = '55555555-5555-4555-8555-555555555555';
    taskQueue.records.set(taskId, {
      taskId,
      status: 'pending',
      owner: { userId: owner.id, role: 'seeker' },
      error: null,
    });

    const res = await request(app).get(`/api/v1/tasks/${taskId}`).set('Cookie', otherCookie);

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('admin boleh melihat status tugas milik pengguna lain', async () => {
    const taskId = '66666666-6666-4666-8666-666666666666';
    taskQueue.records.set(taskId, {
      taskId,
      status: 'pending',
      owner: { userId: owner.id, role: 'seeker' },
      error: null,
    });

    const res = await request(app).get(`/api/v1/tasks/${taskId}`).set('Cookie', adminCookie);

    expect(res.status).toBe(200);
    expect(res.body.task_id).toBe(taskId);
    expect(res.body.owner).toEqual({ user_id: owner.id, role: 'seeker' });
  });

  it('memanggil port getTask dengan id dari path', async () => {
    const getSpy = vi.spyOn(taskQueue, 'getTask');
    const res = await request(app)
      .get('/api/v1/tasks/task-id-tidak-ada')
      .set('Cookie', ownerCookie);

    expect(res.status).toBe(404);
    expect(getSpy).toHaveBeenCalledWith('task-id-tidak-ada');
  });
});
