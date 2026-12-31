import { describe, expect, it } from 'vitest';
import type { WorkerEvidenceRequestDetail } from '../src/task-handlers/ports.js';
import { createWorkerHandlers } from '../src/handlers.js';
import { InMemoryWorkerTaskRepository } from './helpers/in-memory-worker-repo.js';
import {
  FakeEmailProvider,
  FakeTaskQueue,
  createFakeStorage,
  createMockAiClient,
  makeContext,
  makeCv,
  makeJob,
  makeProfile,
  silentLogger,
} from './helpers/worker-handler-fixtures.js';

const NOW = new Date('2026-12-30T02:00:00.000Z');

function setup(options: {
  repo: InMemoryWorkerTaskRepository;
  ai?: ReturnType<typeof createMockAiClient>;
  queue?: FakeTaskQueue;
  email?: FakeEmailProvider;
}) {
  const ai = options.ai ?? createMockAiClient([]);
  const queue = options.queue ?? new FakeTaskQueue();
  const email = options.email ?? new FakeEmailProvider();
  const handlers = createWorkerHandlers({
    repository: options.repo,
    aiClient: ai.aiClient,
    taskQueue: queue,
    storage: createFakeStorage(new Map()),
    emailProvider: email,
    logger: silentLogger,
    now: () => NOW,
  });
  return { handlers, ai, queue, email };
}

function seedEvidenceRequest(
  repo: InMemoryWorkerTaskRepository,
  overrides: Partial<WorkerEvidenceRequestDetail> = {},
): WorkerEvidenceRequestDetail {
  const request: WorkerEvidenceRequestDetail = {
    id: 'ev-1',
    claimId: 'claim-1',
    claim: {
      id: 'claim-1',
      claimText: 'Menguasai TypeScript',
      cvId: 'cv-1',
      cv: {
        id: 'cv-1',
        seekerId: 'seeker-1',
        seekerUserId: 'user-1',
        seekerName: 'Budi Santoso',
      },
    },
    referenceName: 'Andi Wijaya',
    referenceEmail: 'andi@example.com',
    message: 'Mohon konfirmasi pengalaman kerja',
    status: 'sent',
    tokenHash: null,
    expiresAt: null,
    sentAt: null,
    ...overrides,
  };
  repo.evidenceRequests.set(request.id, request);
  return request;
}

describe('handler draft_cover_letter (T-LAM-03)', () => {
  it('memanggil AI, mengembalikan usulan teks, dan memperbarui draf bila draft_id diberikan', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const profile = makeProfile({ id: 'seeker-1' });
    repo.profiles.set(profile.id, profile);
    const cv = makeCv({ id: 'cv-1', seekerId: 'seeker-1', parseStatus: 'success' });
    repo.cvs.set(cv.id, cv);
    const job = makeJob({ id: 'job-1', status: 'open' });
    repo.jobs.set(job.id, job);
    repo.applicationDrafts.set('draft-1', {
      id: 'draft-1',
      jobId: job.id,
      seekerId: profile.id,
      cvId: cv.id,
      status: 'approved',
      approvedAt: new Date('2026-12-29T00:00:00.000Z'),
      content: {},
      diff: [],
    });

    const ai = createMockAiClient(() => ({
      body: {
        model_version: 'test:model/cover_letter@v1',
        text: 'Kepada HR PT Contoh, saya tertarik melamar posisi Backend Engineer.',
      },
    }));
    const { handlers, queue, email } = setup({ repo, ai });

    const result = await handlers.draft_cover_letter!(
      { jobId: job.id, cvId: cv.id, draftId: 'draft-1' },
      makeContext('draft_cover_letter'),
    );

    expect(ai.calls[0]?.url).toBe(
      'http://ai.internal:8080/internal/v1/applications/cover-letter',
    );
    expect(ai.calls[0]?.body).toMatchObject({
      cv_summary: expect.stringContaining('Backend Engineer'),
      job: { title: 'Backend Engineer' },
    });
    expect(result).toMatchObject({
      job_id: job.id,
      cv_id: cv.id,
      draft_id: 'draft-1',
      text: expect.stringContaining('Backend Engineer'),
    });
    const draft = repo.applicationDrafts.get('draft-1');
    expect(draft?.status).toBe('pending_review');
    expect(draft?.approvedAt).toBeNull();
    expect(draft?.content).toMatchObject({
      cover_letter: { value: expect.stringContaining('Backend Engineer'), source: 'ai' },
    });
    // Surat lamaran tidak pernah terkirim otomatis.
    expect(queue.enqueued).toHaveLength(0);
    expect(email.messages).toHaveLength(0);
  });
});

describe('handler analyze_cv (T-AST-02)', () => {
  it('mengembalikan hasil analisis via task tanpa menyimpan permanen', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({
      id: 'cv-1',
      parseStatus: 'success',
      parsedData: {
        ...makeCv().parsedData,
        experience: [
          {
            company_name: 'PT Teknologi',
            position: 'Backend Engineer',
            description: 'Saya adalah muslim. Membangun REST API dengan Node.js.',
            start_date: '2020-09-01',
            end_date: null,
          },
        ],
      },
    });
    repo.cvs.set(cv.id, cv);

    const analysis = {
      strengths: ['Pengalaman backend relevan'],
      gaps: ['Sertifikasi belum tercantum'],
      suggestions: ['Tambahkan portofolio API'],
    };
    const ai = createMockAiClient(() => ({
      body: { model_version: 'test:model/cv_analysis@v1', analysis },
    }));
    const { handlers } = setup({ repo, ai });

    const context = makeContext('analyze_cv');
    const result = await handlers.analyze_cv!({ cvId: cv.id }, context);

    expect(ai.calls[0]?.url).toBe(
      'http://ai.internal:8080/internal/v1/assistant/cv-analysis',
    );
    const body = ai.calls[0]?.body as { cv_text: string };
    expect(body.cv_text).toContain('Membangun REST API');
    expect(body.cv_text).not.toContain('muslim');
    expect(context.usages).toHaveLength(1);
    expect(result).toEqual({
      cv_id: cv.id,
      model_version: 'test:model/cv_analysis@v1',
      analysis,
      disclaimer: 'Jawaban AI dapat keliru dan tidak menjamin hasil seleksi.',
    });
    expect(repo.cvs.get(cv.id)?.parsedData).toBe(cv.parsedData);
  });

  it('meneruskan score opsional hasil backend-ai bila disertakan', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({ id: 'cv-score', parseStatus: 'success' });
    repo.cvs.set(cv.id, cv);
    const ai = createMockAiClient(() => ({
      body: {
        model_version: 'test:model/cv_analysis@v1',
        score: 82,
        analysis: {
          strengths: ['Struktur jelas'],
          gaps: ['Metrik belum cukup'],
          suggestions: ['Tambahkan angka dampak'],
          score: 80,
        },
      },
    }));
    const { handlers } = setup({ repo, ai });
    const context = makeContext('analyze_cv');

    const result = await handlers.analyze_cv!({ cvId: cv.id }, context);

    expect(result).toMatchObject({
      cv_id: cv.id,
      model_version: 'test:model/cv_analysis@v1',
      score: 82,
      analysis: { score: 80 },
      disclaimer: 'Jawaban AI dapat keliru dan tidak menjamin hasil seleksi.',
    });
  });
});

describe('handler classify_claims (T-CLM-02)', () => {
  it('memaksa status UNVERIFIED_CLAIM, mengabaikan status LLM, dan menduplikasi klaim', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({ id: 'cv-1', parseStatus: 'success' });
    repo.cvs.set(cv.id, cv);
    repo.claims.set(cv.id, [
      {
        id: 'claim-lama',
        claimType: 'skill',
        claimText: 'TypeScript',
        status: 'PROOF_LINK',
      },
    ]);

    const ai = createMockAiClient(() => ({
      body: {
        model_version: 'test:model/claim_split@v1',
        claims: [
          {
            claim_type: 'skill',
            claim_text: 'TypeScript',
            source_quote: 'TypeScript',
            status: 'VERIFIED_CREDENTIAL',
          },
          {
            claim_type: 'experience',
            claim_text: 'Backend Engineer di PT Teknologi',
            source_quote: 'Backend Engineer di PT Teknologi',
            status: 'VERIFIED_CREDENTIAL',
          },
          {
            claim_type: 'experience',
            claim_text: '  backend engineer di   pt teknologi ',
            source_quote: 'Backend Engineer di PT Teknologi',
            status: 'VERIFIED_CREDENTIAL',
          },
        ],
      },
    }));
    const { handlers } = setup({ repo, ai });

    const result = await handlers.classify_claims!(
      { cvId: cv.id },
      makeContext('classify_claims'),
    );

    expect(ai.calls[0]?.url).toBe('http://ai.internal:8080/internal/v1/claims/split');
    expect(ai.calls[0]?.body).toMatchObject({ parsed_data: cv.parsedData });
    const claims = repo.claims.get(cv.id)!;
    expect(claims).toHaveLength(2);
    expect(claims[0]!.status).toBe('PROOF_LINK'); // klaim lama tidak diturunkan/ditimpa
    expect(claims[1]).toMatchObject({
      claimType: 'experience',
      claimText: 'Backend Engineer di PT Teknologi',
      status: 'UNVERIFIED_CLAIM',
      sourceQuote: 'Backend Engineer di PT Teknologi',
    });
    expect(result).toMatchObject({ total: 3, inserted: 1, skipped: 2 });
  });
});

describe('handler send_evidence_request (T-CLM-04)', () => {
  it('mengirim email ke referensi dengan token sekali pakai dan menyimpan hash/expiry', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    seedEvidenceRequest(repo);
    const email = new FakeEmailProvider();
    const { handlers } = setup({ repo, email });

    const result = await handlers.send_evidence_request!(
      { evidenceRequestId: 'ev-1' },
      makeContext('send_evidence_request'),
    );

    expect(email.messages).toHaveLength(1);
    const message = email.messages[0]!;
    expect(message.to).toBe('andi@example.com');
    expect(message.text).toContain('http://localhost:5173/evidence/');
    expect(message.html).toContain('/evidence/');
    expect(message.text).not.toContain('token-');
    const request = repo.evidenceRequests.get('ev-1')!;
    expect(request.status).toBe('sent');
    expect(request.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(request.sentAt).toEqual(NOW);
    expect(request.expiresAt).toEqual(new Date(NOW.getTime() + 7 * 86_400_000));
    expect(result).toMatchObject({
      evidence_request_id: 'ev-1',
      status: 'sent',
      skipped: false,
    });

    // Idempoten: status sudah dijawab → dilewati tanpa mengirim email baru.
    request.status = 'responded';
    const again = await handlers.send_evidence_request!(
      { evidenceRequestId: 'ev-1' },
      makeContext('send_evidence_request'),
    );
    expect(again).toMatchObject({ skipped: true, status: 'responded' });
    expect(email.messages).toHaveLength(1);
  });

  it('memakai token mentah dari approval API dan mempertahankan expiry yang sudah diset', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const expiresAt = new Date(NOW.getTime() + 7 * 86_400_000);
    const { createHash } = await import('node:crypto');
    const token = 'token-mentah-dari-api';
    seedEvidenceRequest(repo, {
      status: 'sent',
      tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
      expiresAt,
      sentAt: NOW,
    });
    const email = new FakeEmailProvider();
    const { handlers } = setup({ repo, email });

    const result = await handlers.send_evidence_request!(
      { evidenceRequestId: 'ev-1', token },
      makeContext('send_evidence_request'),
    );

    expect(email.messages).toHaveLength(1);
    expect(email.messages[0]?.text).toContain(`/evidence/${token}`);
    expect(email.messages[0]?.html).toContain(`/evidence/${token}`);
    const stored = repo.evidenceRequests.get('ev-1')!;
    expect(stored.expiresAt).toEqual(expiresAt);
    expect(stored.sentAt).toEqual(NOW);
    expect(stored.tokenHash).toBe(createHash('sha256').update(token, 'utf8').digest('hex'));
    expect(result).toMatchObject({ evidence_request_id: 'ev-1', status: 'sent', skipped: false });
  });
});

describe('handler agent_action (T-AGT-06)', () => {
  it('mengeksekusi send_evidence_request approved, mencatat audit, dan idempoten saat dipanggil ulang', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    seedEvidenceRequest(repo);
    repo.agentActions.set('action-1', {
      id: 'action-1',
      runId: 'run-1',
      toolName: 'send_evidence_request',
      riskClass: 'sensitive',
      arguments: { evidence_request_id: 'ev-1' },
      state: 'APPROVED',
      result: null,
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      run: { id: 'run-1', userId: 'user-1', purpose: 'evidence_flow' },
    });
    const email = new FakeEmailProvider();
    const { handlers } = setup({ repo, email });

    const result = await handlers.agent_action!(
      { actionId: 'action-1' },
      makeContext('agent_action'),
    );

    expect(result).toMatchObject({
      action_id: 'action-1',
      state: 'SUCCEEDED',
      result: { evidence_request_id: 'ev-1', status: 'sent' },
    });
    expect(repo.agentActions.get('action-1')?.state).toBe('SUCCEEDED');
    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0]).toMatchObject({
      userId: 'user-1',
      action: 'agent.action_executed',
      entity: 'agent_actions',
      entityId: 'action-1',
      metadata: { tool_name: 'send_evidence_request', outcome: 'succeeded' },
    });
    expect(email.messages).toHaveLength(1);

    const again = await handlers.agent_action!(
      { actionId: 'action-1' },
      makeContext('agent_action'),
    );
    expect(again).toMatchObject({ action_id: 'action-1', state: 'SUCCEEDED', skipped: true });
    expect(email.messages).toHaveLength(1);
    expect(repo.auditLogs).toHaveLength(1);
  });

  it('mengeksekusi send_application approved dan memicu match application_created', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const profile = makeProfile({ id: 'seeker-1', userId: 'user-1' });
    repo.profiles.set(profile.id, profile);
    const cv = makeCv({ id: 'cv-1', seekerId: profile.id, parseStatus: 'success' });
    repo.cvs.set(cv.id, cv);
    const job = makeJob({ id: 'job-1', status: 'open' });
    repo.jobs.set(job.id, job);
    repo.agentActions.set('action-2', {
      id: 'action-2',
      runId: 'run-2',
      toolName: 'send_application',
      riskClass: 'sensitive',
      arguments: { job_id: job.id, cv_id: cv.id, cover_letter: 'Saya tertarik.' },
      state: 'APPROVED',
      result: null,
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      run: { id: 'run-2', userId: 'user-1', purpose: 'apply_flow' },
    });
    const queue = new FakeTaskQueue();
    const { handlers } = setup({ repo, queue });

    const result = await handlers.agent_action!(
      { actionId: 'action-2' },
      makeContext('agent_action', { role: 'seeker' }),
    );

    expect(result).toMatchObject({
      action_id: 'action-2',
      state: 'SUCCEEDED',
      result: { application_status: 'submitted', job_id: job.id, cv_id: cv.id },
    });
    expect(repo.applications.size).toBe(1);
    expect(repo.applicationHistory).toHaveLength(1);
    expect(queue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: { jobId: job.id, seekerId: profile.id, trigger: 'application_created' },
    });
  });

  it('menolak alat terlarang dan aksi yang belum disetujui', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    repo.agentActions.set('action-forbidden', {
      id: 'action-forbidden',
      runId: 'run-1',
      toolName: 'change_application_status',
      riskClass: 'sensitive',
      arguments: {},
      state: 'APPROVED',
      result: null,
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      run: { id: 'run-1', userId: 'user-1', purpose: 'apply_flow' },
    });
    repo.agentActions.set('action-pending', {
      id: 'action-pending',
      runId: 'run-1',
      toolName: 'send_application',
      riskClass: 'sensitive',
      arguments: { job_id: 'job-1', cv_id: 'cv-1' },
      state: 'PENDING_APPROVAL',
      result: null,
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      run: { id: 'run-1', userId: 'user-1', purpose: 'apply_flow' },
    });
    const { handlers } = setup({ repo });

    await expect(
      handlers.agent_action!({ actionId: 'action-forbidden' }, makeContext('agent_action')),
    ).rejects.toThrow(/tidak diizinkan/i);
    expect(repo.agentActions.get('action-forbidden')?.state).toBe('FAILED');

    await expect(
      handlers.agent_action!({ actionId: 'action-pending' }, makeContext('agent_action')),
    ).rejects.toThrow(/tidak dapat dieksekusi/i);
    expect(repo.agentActions.get('action-pending')?.state).toBe('PENDING_APPROVAL');
  });

  it('menandai EXPIRED dan menolak 410 bila APPROVED sudah lewat masa berlaku', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    repo.agentActions.set('action-expired', {
      id: 'action-expired',
      runId: 'run-1',
      toolName: 'send_application',
      riskClass: 'sensitive',
      arguments: { job_id: 'job-1', cv_id: 'cv-1' },
      state: 'APPROVED',
      result: null,
      expiresAt: new Date(NOW.getTime() - 1000),
      run: { id: 'run-1', userId: 'user-1', purpose: 'apply_flow' },
    });
    const { handlers } = setup({ repo });

    await expect(
      handlers.agent_action!({ actionId: 'action-expired' }, makeContext('agent_action')),
    ).rejects.toMatchObject({ code: 'APPROVAL_EXPIRED', status: 410 });
    expect(repo.agentActions.get('action-expired')?.state).toBe('EXPIRED');
  });
});
