import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createAuthService } from '@bridge/auth';
import { createAuditService } from '@bridge/core/audit';
import {
  AI_DISCLAIMER,
  createAssistantService,
  getAiQuotaDateKey,
  getAiQuotaResetAt,
  type ApiAiUsageEvent,
  type AssistantCvRecord,
  type AssistantJobRecord,
  type AssistantProfileRecord,
  type AssistantRepository,
  type AssistantSeekerSkill,
} from '@bridge/core/assistant';
import {
  AiUnavailableError,
  AlertManager,
  MetricsRegistry,
  type AiClient,
  type AiResponse,
  type AlertEvent,
} from '@bridge/shared';
import { createApp } from '../src/app.js';
import { createInMemoryAiQuota } from '../src/modules/assistant/in-memory-ai-quota.js';
import { createApiAiUsageRecorder } from '../src/modules/assistant/usage-recorder.js';
import { InMemoryAuthRepository, seedTestUser } from './helpers/in-memory-auth.js';
import { InMemoryAuditRepository, loginTestUser } from './helpers/in-memory-profiles.js';
import { RecordingTaskQueue } from './helpers/in-memory-jobs.js';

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

class InMemoryAssistantRepository implements AssistantRepository {
  profiles: AssistantProfileRecord[] = [];
  skills: AssistantSeekerSkill[] = [];
  cvs: AssistantCvRecord[] = [];
  jobs: AssistantJobRecord[] = [];
  applications: Array<{ seekerProfileId: string; jobId: string }> = [];

  async findSeekerProfileByUserId(userId: string) {
    return this.profiles.find((profile) => profile.userId === userId) ?? null;
  }

  async listSeekerSkills(seekerId: string) {
    return this.skills.filter((skill) => this.skillOwner.get(skill.skillId) === seekerId);
  }

  skillOwner = new Map<string, string>();

  async findCvForSeeker(userId: string, cvId: string) {
    const profile = this.profiles.find((item) => item.userId === userId);
    if (!profile) return null;
    const cv = this.cvs.find(
      (item) => item.id === cvId && item.seekerId === profile.id && item.deletedAt === null,
    );
    return cv ?? null;
  }

  async findJobById(jobId: string) {
    return this.jobs.find((job) => job.id === jobId) ?? null;
  }

  async hasApplicationToJob(seekerProfileId: string, jobId: string) {
    return this.applications.some(
      (app) => app.seekerProfileId === seekerProfileId && app.jobId === jobId,
    );
  }

  async findLatestParsedCv(seekerId: string) {
    return (
      this.cvs.find(
        (cv) => cv.seekerId === seekerId && cv.deletedAt === null && cv.parseStatus === 'success',
      ) ?? null
    );
  }
}

interface FakeAiCall {
  path: string;
  body: unknown;
  options: unknown;
}

function createFakeAi() {
  const calls: FakeAiCall[] = [];
  let handler: (
    path: string,
    body: unknown,
    options: unknown,
  ) => Promise<AiResponse<unknown>> = async () => {
    throw new Error('handler belum diatur');
  };

  const client: Pick<AiClient, 'post'> = {
    async post<T>(
      path: string,
      body: unknown,
      options?: Parameters<AiClient['post']>[2],
    ): Promise<AiResponse<T>> {
      calls.push({ path, body, options });
      return (await handler(path, body, options)) as AiResponse<T>;
    },
  };

  return {
    calls,
    client,
    setHandler(
      next: (path: string, body: unknown, options: unknown) => Promise<AiResponse<unknown>>,
    ) {
      handler = next;
    },
  };
}

function aiResponse<T>(data: T, options: {
  requestId?: string;
  usage?: AiResponse<T>['usage'];
  durationMs?: number;
} = {}): AiResponse<T> {
  return {
    status: 200,
    data,
    requestId: options.requestId ?? 'req-ai-1',
    responseRequestId: null,
    usage: options.usage ?? {},
    durationMs: options.durationMs ?? 25,
    headers: new Headers(),
  };
}

describe('T-AST-01..05 / T-ORC-09 asisten karier & kuota AI', () => {
  let authRepo: InMemoryAuthRepository;
  let auditRepo: InMemoryAuditRepository;
  let assistantRepo: InMemoryAssistantRepository;
  let fakeAi: ReturnType<typeof createFakeAi>;
  let taskQueue: RecordingTaskQueue;
  let alerts: AlertEvent[];
  let usageLogs: Array<Record<string, unknown>>;
  let usageEvents: ApiAiUsageEvent[];
  let now: Date;
  let app: ReturnType<typeof createApp>;
  let seeker: { id: string; email: string };
  let seekerProfileId: string;
  let seekerAuth: Awaited<ReturnType<typeof loginTestUser>>;
  let employerAuth: Awaited<ReturnType<typeof loginTestUser>>;
  let adminAuth: Awaited<ReturnType<typeof loginTestUser>>;
  let job: AssistantJobRecord;
  let skill1: string;
  let skill2: string;
  let skill3: string;
  let parsedCvId: string;
  let pendingCvId: string;

  function buildApp(options: { quotaLimit?: number } = {}) {
    const auditService = createAuditService(auditRepo);
    const authService = createAuthService(authRepo, {
      jwtSecret: TEST_ENV.JWT_SECRET,
      accessTokenTtlSeconds: TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
      now: () => now,
    });
    const quota = createInMemoryAiQuota({
      limit: options.quotaLimit ?? 20,
      now: () => now,
    });
    const alertManager = new AlertManager({
      service: 'bridge-api',
      thresholds: { llmCostThresholdUsd: 0.01, cooldownMs: 0 },
      sinks: [
        {
          send(alert) {
            alerts.push(alert);
          },
        },
      ],
    });
    const metricsRegistry = new MetricsRegistry({ service: 'bridge-api' });
    const logger = {
      info(data: Record<string, unknown>) {
        usageLogs.push(data);
      },
    } as unknown as Logger;
    const recorder = createApiAiUsageRecorder({
      logger,
      alertManager,
      metricsRegistry,
      serviceName: 'bridge-api',
    });
    const assistantService = createAssistantService({
      repository: assistantRepo,
      aiClient: fakeAi.client,
      quota,
      taskQueue,
      onAiUsage: (event) => {
        usageEvents.push(event);
        recorder(event);
      },
      now: () => now,
    });
    return createApp(TEST_ENV, {
      authService,
      auditService,
      assistantService,
      taskQueue,
      alertManager,
      metricsRegistry,
    });
  }

  beforeEach(async () => {
    now = new Date('2026-12-30T16:30:00.000Z'); // 23:30 UTC+7
    authRepo = new InMemoryAuthRepository();
    auditRepo = new InMemoryAuditRepository(() => now);
    assistantRepo = new InMemoryAssistantRepository();
    fakeAi = createFakeAi();
    taskQueue = new RecordingTaskQueue();
    alerts = [];
    usageLogs = [];
    usageEvents = [];
    app = buildApp();

    const seekerUser = await seedTestUser(authRepo, 'seeker@example.com', 'seeker');
    const emp = await seedTestUser(authRepo, 'emp@example.com', 'employer');
    const adm = await seedTestUser(authRepo, 'admin@example.com', 'admin');
    void emp;
    void adm;
    seeker = { id: seekerUser.id, email: seekerUser.email };
    seekerProfileId = randomUUID();
    assistantRepo.profiles.push({
      id: seekerProfileId,
      userId: seeker.id,
      fullName: 'Budi Santoso',
      phone: '+628123456789',
      location: 'Jakarta',
      preferredJobType: 'full_time',
      expectedSalary: 15000000,
      headline: 'Saya adalah muslim dan backend engineer.',
    });

    skill1 = randomUUID();
    skill2 = randomUUID();
    skill3 = randomUUID();
    assistantRepo.skills.push(
      { skillId: skill1, skillName: 'TypeScript', level: 2, years: 1 },
      { skillId: skill3, skillName: 'Git', level: 3, years: 2 },
    );
    assistantRepo.skillOwner.set(skill1, seekerProfileId);
    assistantRepo.skillOwner.set(skill3, seekerProfileId);

    job = {
      id: randomUUID(),
      title: 'Backend Engineer',
      responsibilities: 'Kandidat harus beragama Islam. Membangun REST API dengan Node.js.',
      qualifications: 'Menguasai TypeScript dan PostgreSQL.',
      location: 'Jakarta',
      jobType: 'full_time',
      status: 'open',
      skills: [
        {
          skillId: skill1,
          name: 'TypeScript',
          isRequired: true,
          minLevel: 4,
          learningResources: [{ title: 'Kursus TypeScript Lanjut', url: 'https://learn.test/ts', type: 'course' }],
        },
        { skillId: skill2, name: 'Node.js', isRequired: true, minLevel: 3, learningResources: null },
        { skillId: skill3, name: 'Git', isRequired: false, minLevel: 1, learningResources: null },
      ],
    };
    assistantRepo.jobs.push(job);

    parsedCvId = randomUUID();
    pendingCvId = randomUUID();
    assistantRepo.cvs.push(
      {
        id: parsedCvId,
        seekerId: seekerProfileId,
        parseStatus: 'success',
        deletedAt: null,
        parsedData: {
          religion: 'Islam',
          gender: 'pria',
          summary: 'Backend engineer. Saya adalah muslim.',
          skills: ['TypeScript'],
        },
      },
      {
        id: pendingCvId,
        seekerId: seekerProfileId,
        parseStatus: 'pending',
        deletedAt: null,
        parsedData: null,
      },
    );

    seekerAuth = await loginTestUser(app, seeker.email);
    employerAuth = await loginTestUser(app, 'emp@example.com');
    adminAuth = await loginTestUser(app, 'admin@example.com');
  });

  it('T-AST-01: skill gap deterministik tanpa LLM & tanpa kuota, urutan wajib dulu + saran belajar', async () => {
    const res = await request(app)
      .post('/api/v1/assistant/skill-gap')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: job.id });

    expect(res.status).toBe(200);
    expect(fakeAi.calls).toHaveLength(0);
    expect(res.body).toMatchObject({
      job_id: job.id,
      summary: { total_required: 2, missing_required: 2, matched: 1 },
    });
    expect(res.body.gaps.map((gap: { name: string }) => gap.name)).toEqual([
      'TypeScript',
      'Node.js',
    ]);
    expect(res.body.gaps[0]).toMatchObject({
      skill_id: skill1,
      name: 'TypeScript',
      gap_type: 'level_below_min',
      is_required: true,
      min_level: 4,
      user_level: 2,
      learning_suggestions: [
        { title: 'Kursus TypeScript Lanjut', url: 'https://learn.test/ts', type: 'course' },
      ],
    });
    expect(res.body.gaps[1]).toMatchObject({
      skill_id: skill2,
      gap_type: 'missing',
      user_level: null,
      learning_suggestions: [{ title: expect.stringContaining('Node.js') }],
    });

    // Skill gap tidak memakai kuota: chat berikutnya tetap remaining 19.
    fakeAi.setHandler(async () => aiResponse({ model_version: 'm/c@1', answer: 'Saran karier' }));
    const chat = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ message: 'Apa saran karier saya?' });
    expect(chat.status).toBe(200);
    expect(chat.body.quota).toEqual({
      limit: 20,
      remaining: 19,
      reset_at: '2026-12-30T17:00:00.000Z',
    });
  });

  it('skill gap: job closed hanya boleh bila terkait lamaran; job tidak ada → 404', async () => {
    assistantRepo.jobs.push({
      ...job,
      id: randomUUID(),
      title: 'Closed Job',
      status: 'closed',
      skills: [],
    });
    const closedId = assistantRepo.jobs[assistantRepo.jobs.length - 1]!.id;
    const closed = await request(app)
      .post('/api/v1/assistant/skill-gap')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: closedId });
    expect(closed.status).toBe(404);

    assistantRepo.applications.push({ seekerProfileId, jobId: closedId });
    const applied = await request(app)
      .post('/api/v1/assistant/skill-gap')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: closedId });
    expect(applied.status).toBe(200);
    expect(applied.body.gaps).toEqual([]);

    const missing = await request(app)
      .post('/api/v1/assistant/skill-gap')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: randomUUID() });
    expect(missing.status).toBe(404);
  });

  it('T-AST-02: POST /assistant/cv-analysis memvalidasi CV, memakai kuota, dan enqueue analyze_cv (202)', async () => {
    const notReady = await request(app)
      .post('/api/v1/assistant/cv-analysis')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ cv_id: pendingCvId });
    expect(notReady.status).toBe(422);
    expect(notReady.body.error.code).toBe('VALIDATION_ERROR');

    const notOwned = await request(app)
      .post('/api/v1/assistant/cv-analysis')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ cv_id: randomUUID() });
    expect(notOwned.status).toBe(404);

    const res = await request(app)
      .post('/api/v1/assistant/cv-analysis')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ cv_id: parsedCvId });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ task_id: expect.any(String) });
    expect(taskQueue.enqueued).toHaveLength(1);
    expect(taskQueue.enqueued[0]).toMatchObject({
      name: 'analyze_cv',
      payload: { cvId: parsedCvId },
      userId: seeker.id,
      role: 'seeker',
    });
  });

  it('T-AST-03: interview questions/feedback memanggil backend-ai tersanitasi + penafian', async () => {
    fakeAi.setHandler(async () =>
      aiResponse({
        model_version: 'test:model/interview_questions@v1',
        questions: ['Jelaskan arsitektur REST API.', 'Bagaimana menangani konkurensi?'],
      }),
    );

    const qRes = await request(app)
      .post('/api/v1/assistant/interview/questions')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: job.id, position_title: 'Backend Engineer', count: 2 });
    expect(qRes.status).toBe(200);
    expect(qRes.body).toEqual({
      questions: ['Jelaskan arsitektur REST API.', 'Bagaimana menangani konkurensi?'],
      model_version: 'test:model/interview_questions@v1',
      disclaimer: AI_DISCLAIMER,
    });
    expect(fakeAi.calls[0]?.path).toBe('/internal/v1/assistant/interview/questions');
    const qBody = fakeAi.calls[0]?.body as { position: string; job_description: string; count: number };
    expect(qBody.position).toBe('Backend Engineer');
    expect(qBody.count).toBe(2);
    expect(qBody.job_description).toContain('Membangun REST API');
    expect(qBody.job_description).not.toMatch(/agama|islam/i);

    fakeAi.setHandler(async () =>
      aiResponse({
        model_version: 'test:model/interview_feedback@v1',
        feedback: 'Jawaban cukup baik.',
        strengths: ['Struktur jelas'],
        improvements: ['Tambahkan metrik'],
      }),
    );

    const fRes = await request(app)
      .post('/api/v1/assistant/interview/feedback')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({
        position_title: 'Backend Engineer',
        question: 'Ceritakan pengalaman Anda.',
        answer: 'Saya adalah muslim. Saya membangun API dengan TypeScript.',
      });
    expect(fRes.status).toBe(200);
    expect(fRes.body).toEqual({
      feedback: 'Jawaban cukup baik.',
      strengths: ['Struktur jelas'],
      improvements: ['Tambahkan metrik'],
      model_version: 'test:model/interview_feedback@v1',
      disclaimer: AI_DISCLAIMER,
    });
    expect(fakeAi.calls[1]?.path).toBe('/internal/v1/assistant/interview/feedback');
    const fBody = fakeAi.calls[1]?.body as { position: string; question: string; answer: string };
    expect(fBody.answer).toContain('TypeScript');
    expect(fBody.answer).not.toMatch(/muslim/i);
  });

  it('T-AST-04: chat stateless menyaring atribut dilindungi, mengembalikan disclaimer & info kuota', async () => {
    fakeAi.setHandler(async () =>
      aiResponse({
        model_version: 'test:model/career_chat@v1',
        answer: 'Fokus ke portofolio backend.',
      }),
    );

    const res = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({
        message: 'Halo, saya perempuan. Bagaimana memulai karier backend?',
        context: {
          target_role: 'Backend Engineer',
          religion: 'Islam',
          note: 'Saya adalah muslim.',
        },
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      answer: 'Fokus ke portofolio backend.',
      model_version: 'test:model/career_chat@v1',
      disclaimer: AI_DISCLAIMER,
      quota: {
        limit: 20,
        remaining: 19,
        reset_at: '2026-12-30T17:00:00.000Z',
      },
    });
    expect(fakeAi.calls[0]?.path).toBe('/internal/v1/assistant/chat');
    const body = fakeAi.calls[0]?.body as { message: string; profile_context: Record<string, unknown> };
    expect(body.message).not.toMatch(/perempuan/i);
    const serializedContext = JSON.stringify(body.profile_context);
    expect(serializedContext).not.toMatch(/muslim|religion|gender|islam|pria/i);
    expect(serializedContext).not.toContain('+628123456789');
    expect(serializedContext).not.toContain('seeker@example.com');
    expect(serializedContext).toContain('TypeScript');
    expect(
      (body.profile_context as { user_context?: Record<string, unknown> }).user_context,
    ).toMatchObject({ target_role: 'Backend Engineer' });
  });

  it('T-PRF-06: POST /me/profile/summary membuat ringkasan kompetensi AI tersanitasi, berlabel & berpenafian', async () => {
    fakeAi.setHandler(async () =>
      aiResponse({
        model_version: 'test:model/profile_summary@v1',
        answer: 'Backend engineer dengan pengalaman TypeScript.',
      }),
    );

    const res = await request(app)
      .post('/api/v1/me/profile/summary')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({});

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      task_id: expect.any(String),
      summary: 'Backend engineer dengan pengalaman TypeScript.',
      model_version: 'test:model/profile_summary@v1',
      disclaimer: AI_DISCLAIMER,
    });
    expect(fakeAi.calls[0]?.path).toBe('/internal/v1/assistant/chat');
    const body = fakeAi.calls[0]?.body as {
      message: string;
      profile_context: Record<string, unknown>;
    };
    expect(body.message.toLowerCase()).toContain('ringkasan');
    expect(JSON.stringify(body.profile_context)).not.toMatch(
      /muslim|religion|gender|islam|pria/i,
    );
    expect(JSON.stringify(body.profile_context)).toContain('TypeScript');

    const employer = await request(app)
      .post('/api/v1/me/profile/summary')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({});
    expect(employer.status).toBe(403);

    await seedTestUser(authRepo, 'empty-summary@example.com', 'seeker');
    const emptyAuth = await loginTestUser(app, 'empty-summary@example.com');
    const noProfile = await request(app)
      .post('/api/v1/me/profile/summary')
      .set('Cookie', emptyAuth.authedCookie)
      .set('X-CSRF-Token', emptyAuth.csrf)
      .send({});
    expect(noProfile.status).toBe(422);
    expect(noProfile.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('T-AST-05: kuota 20/hari → 429 RATE_LIMITED dengan reset_at & Retry-After, reset tengah malam UTC+7', async () => {
    app = buildApp({ quotaLimit: 1 });
    seekerAuth = await loginTestUser(app, seeker.email);
    fakeAi.setHandler(async () => aiResponse({ model_version: 'm/c@1', answer: 'ok' }));

    expect(getAiQuotaDateKey(new Date('2026-12-30T16:30:00.000Z'))).toBe('2026-12-30');
    expect(getAiQuotaResetAt(new Date('2026-12-30T16:30:00.000Z')).toISOString()).toBe(
      '2026-12-30T17:00:00.000Z',
    );

    const first = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ message: 'Pertanyaan pertama' });
    expect(first.status).toBe(200);
    expect(first.body.quota.remaining).toBe(0);

    const limited = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ message: 'Pertanyaan kedua' });
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeTruthy();
    expect(limited.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      details: [
        {
          field: 'quota',
          code: 'AI_QUOTA_EXCEEDED',
          reset_at: '2026-12-30T17:00:00.000Z',
        },
      ],
    });

    // Skill gap tidak dihitung kuota (tetap 200 meski kuota AI habis).
    const skillGap = await request(app)
      .post('/api/v1/assistant/skill-gap')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: job.id });
    expect(skillGap.status).toBe(200);

    // Setelah tengah malam UTC+7, kuota kembali tersedia.
    now = new Date('2026-12-30T17:05:00.000Z');
    const afterReset = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ message: 'Hari berikutnya' });
    expect(afterReset.status).toBe(200);
  });

  it('T-ORC-09: header X-AI-* dicatat ke log pemakaian, metrik, dan alert ambang biaya', async () => {
    fakeAi.setHandler(async () =>
      aiResponse(
        {
          model_version: 'test:model/interview_questions@v1',
          questions: ['Pertanyaan 1'],
        },
        {
          requestId: 'req-usage-1',
          durationMs: 120,
          usage: {
            modelVersion: 'test:model/interview_questions@v1',
            inputTokens: 100,
            outputTokens: 50,
            costUsd: 0.02,
          },
        },
      ),
    );

    const res = await request(app)
      .post('/api/v1/assistant/interview/questions')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .set('X-Request-ID', 'req-usage-1')
      .send({ position_title: 'Backend Engineer' });
    expect(res.status).toBe(200);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(alerts.some((alert) => alert.type === 'llm_cost')).toBe(true);
    const costAlert = alerts.find((alert) => alert.type === 'llm_cost')!;
    expect(costAlert.metric_value).toBe(0.02);
    expect(costAlert.labels?.task_name).toBe('interview_questions');

    const log = usageLogs.find((entry) => entry.event === 'ai_usage_recorded');
    expect(log).toMatchObject({
      event: 'ai_usage_recorded',
      task_name: 'interview_questions',
      request_id: 'req-usage-1',
      user_id: seeker.id,
      status: 'success',
      model_version: 'test:model/interview_questions@v1',
      input_tokens: 100,
      output_tokens: 50,
      cost_usd: 0.02,
    });
    expect(JSON.stringify(usageLogs)).not.toContain('Jawaban');
  });

  it('menangani output AI tidak valid (422), AI unavailable (503), validasi, CSRF, dan RBAC', async () => {
    fakeAi.setHandler(async () => aiResponse({ model_version: 'm/c@1' }));
    const invalid = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ message: 'Halo' });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error.code).toBe('AI_OUTPUT_INVALID');

    fakeAi.setHandler(async () => {
      throw new AiUnavailableError();
    });
    const unavailable = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ message: 'Halo' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.body.error.code).toBe('AI_UNAVAILABLE');

    const validation = await request(app)
      .post('/api/v1/assistant/interview/questions')
      .set('Cookie', seekerAuth.authedCookie)
      .set('X-CSRF-Token', seekerAuth.csrf)
      .send({ job_id: job.id, count: 11 });
    expect(validation.status).toBe(422);

    const noCsrf = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', seekerAuth.authedCookie)
      .send({ message: 'Halo' });
    expect(noCsrf.status).toBe(403);

    const employer = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', employerAuth.authedCookie)
      .set('X-CSRF-Token', employerAuth.csrf)
      .send({ message: 'Halo' });
    expect(employer.status).toBe(403);

    const admin = await request(app)
      .post('/api/v1/assistant/skill-gap')
      .set('Cookie', adminAuth.authedCookie)
      .set('X-CSRF-Token', adminAuth.csrf)
      .send({ job_id: job.id });
    expect(admin.status).toBe(403);

    const unauth = await request(app)
      .post('/api/v1/assistant/chat')
      .set('Cookie', 'bridge_csrf=csrf-test')
      .set('X-CSRF-Token', 'csrf-test')
      .send({ message: 'Halo' });
    expect(unauth.status).toBe(401);
  });
});
