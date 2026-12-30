import { describe, expect, it } from 'vitest';
import { createWorkerHandlers } from '../src/handlers.js';
import { InMemoryWorkerTaskRepository } from './helpers/in-memory-worker-repo.js';
import {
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
const DAY_MS = 86_400_000;

function buildHandlers(
  repo: InMemoryWorkerTaskRepository,
  ai = createMockAiClient([]),
) {
  return {
    handlers: createWorkerHandlers({
      repository: repo,
      aiClient: ai.aiClient,
      taskQueue: new FakeTaskQueue(),
      storage: createFakeStorage(new Map()),
      logger: silentLogger,
      now: () => NOW,
    }),
    ai,
  };
}

describe('handler assess_job_risk (T-GJR-03)', () => {
  it('menyimpan assessment deterministik tanpa memanggil AI atau menyentuh match_results', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const job = makeJob({
      id: 'job-1',
      createdAt: new Date(NOW.getTime() - 40 * DAY_MS),
      publishedAt: new Date(NOW.getTime() - 40 * DAY_MS),
      salaryMin: null,
      salaryMax: null,
      responsibilities: 'Pendek',
      qualifications: 'Pendek',
    });
    repo.jobs.set(job.id, job);
    repo.jobApplications.set(job.id, [
      {
        id: 'app-1',
        status: 'submitted',
        appliedAt: new Date(NOW.getTime() - 35 * DAY_MS),
      },
    ]);
    repo.jobReposts.set(job.id, 1);

    const { handlers, ai } = buildHandlers(repo);
    const result = await handlers.assess_job_risk!(
      { jobId: job.id, trigger: 'publish' },
      makeContext('assess_job_risk', { userId: 'employer-user-1', role: 'employer' }),
    );

    expect(ai.calls).toHaveLength(0);
    expect(repo.matchResults.size).toBe(0);
    expect(repo.riskAssessments).toHaveLength(1);
    const assessment = repo.riskAssessments[0]!;
    expect(assessment.jobId).toBe(job.id);
    expect(assessment.signals.map((signal) => signal.key)).toEqual([
      'posting_age',
      'repost_count',
      'stale_applicants',
      'missing_salary',
      'generic_description',
    ]);
    expect(assessment.riskLevel).toBe('high');
    expect(result).toMatchObject({
      job_id: job.id,
      assessment_id: assessment.id,
      risk_level: assessment.riskLevel,
      risk_score: assessment.riskScore,
      disclaimer: expect.stringContaining('bukan tuduhan'),
    });
  });

  it('lowongan baru tanpa riwayat dinilai insufficient_data (AC-20)', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const job = makeJob({
      id: 'job-new',
      createdAt: new Date(NOW.getTime() - 1 * DAY_MS),
      publishedAt: new Date(NOW.getTime() - 1 * DAY_MS),
    });
    repo.jobs.set(job.id, job);

    const { handlers } = buildHandlers(repo);
    const result = await handlers.assess_job_risk!(
      { jobId: job.id, trigger: 'scheduled' },
      makeContext('assess_job_risk'),
    );

    expect(repo.riskAssessments[0]).toMatchObject({
      riskScore: null,
      riskLevel: 'insufficient_data',
    });
    expect(result).toMatchObject({
      risk_score: null,
      risk_level: 'insufficient_data',
    });
  });
});

describe('handler match (T-MAT-07, T-ORC-05)', () => {
  function seedScorableJob(repo: InMemoryWorkerTaskRepository) {
    const job = makeJob({ id: 'job-1', status: 'open' });
    repo.jobs.set(job.id, job);
    repo.jobsEmbeddings.set(job.id, { embedding: [0.1, 0.2], modelVersion: 'embed-job-v1' });

    const profile = makeProfile({
      id: 'seeker-1',
      isSearchable: true,
      cvs: [
        {
          id: 'cv-1',
          parsedData: makeCv().parsedData,
          parseStatus: 'success',
          embeddingModelVersion: 'embed-cv-v1',
          deletedAt: null,
          createdAt: makeCv().createdAt,
        },
      ],
    });
    repo.profiles.set(profile.id, profile);
    repo.cvs.set('cv-1', makeCv({ id: 'cv-1', seekerId: profile.id }));
    return { job, profile };
  }

  it('menilai indikator, menghitung skor berbobot, menyimpan hasil, dan tidak mengirim bobot/atribut dilindungi ke AI', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const { job } = seedScorableJob(repo);
    const ai = createMockAiClient([
      {
        body: {
          model_version: 'test:model/indicator_scoring@v1',
          indicators: [
            {
              criterion_id: 'crit-1',
              score: 80,
              reason: 'Menguasai TypeScript dan Node.js',
              evidence: 'TypeScript',
            },
            {
              criterion_id: 'crit-2',
              score: 60,
              reason: 'Pengalaman backend relevan',
              evidence: 'Backend Engineer',
            },
            {
              criterion_id: 'crit-3',
              score: null,
              reason: 'CV tidak menyebut Docker',
              evidence: null,
            },
          ],
        },
      },
    ]);
    const { handlers } = buildHandlers(repo, ai);

    const context = makeContext('match');
    const result = await handlers.match!(
      { jobId: job.id, trigger: 'job_published' },
      context,
    );

    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]?.url).toBe(
      'http://ai.internal:8080/internal/v1/match/evaluate-indicators',
    );
    const body = ai.calls[0]?.body as {
      job_id: string;
      criteria: Array<Record<string, unknown>>;
      candidate: Record<string, unknown>;
    };
    expect(body.job_id).toBe(job.id);
    expect(body.criteria).toHaveLength(3);
    for (const criterion of body.criteria) {
      expect(criterion).not.toHaveProperty('weight');
      expect(Object.keys(criterion).sort()).toEqual([
        'criterion_id',
        'description',
        'is_mandatory',
        'type',
      ]);
    }
    expect(JSON.stringify(body)).not.toContain('"weight"');
    expect(body.candidate.cv_text).toContain('Backend Engineer');

    expect(context.usages).toHaveLength(1);
    expect(context.usages[0]).toMatchObject({ success: true, inputTokens: 100 });

    const matchResult = repo.matchResults.get('job-1:seeker-1');
    expect(matchResult).toBeDefined();
    // 50/30/20 dengan skor 80/60/null → total 72.5, coverage 80 (AC-10)
    expect(matchResult?.totalScore).toBe(72.5);
    expect(matchResult?.coverage).toBe(80);
    expect(matchResult?.mandatoryStatus).toBe('all_met');
    expect(matchResult?.missingInfo).toEqual([
      {
        criterion_id: 'crit-3',
        description: 'Penggunaan Docker dan CI/CD',
        reason: 'CV tidak menyebut Docker',
      },
    ]);
    expect(matchResult?.criteriaScores).toHaveLength(3);
    expect(result).toMatchObject({ trigger: 'job_published', pairs: 1, scored: 1, failed: 0 });
  });

  it('satu pasangan gagal invalid dicatat di match_failures tanpa menggagalkan pasangan lain', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    seedScorableJob(repo);
    const second = makeProfile({
      id: 'seeker-2',
      userId: 'user-2',
      fullName: 'Siti Aminah',
      isSearchable: true,
      cvs: [
        {
          id: 'cv-2',
          parsedData: { ...(makeCv().parsedData as object), skills: [{ name: 'Go', level: 3, years: 2 }] },
          parseStatus: 'success',
          embeddingModelVersion: null,
          deletedAt: null,
          createdAt: makeCv().createdAt,
        },
      ],
    });
    repo.profiles.set(second.id, second);
    repo.cvs.set('cv-2', makeCv({ id: 'cv-2', seekerId: 'seeker-2' }));

    const validResponse = {
      model_version: 'test:model/indicator_scoring@v1',
      indicators: [
        { criterion_id: 'crit-1', score: 50, reason: 'Cukup', evidence: null },
        { criterion_id: 'crit-2', score: 50, reason: 'Cukup', evidence: null },
        { criterion_id: 'crit-3', score: 50, reason: 'Cukup', evidence: null },
      ],
    };
    const ai = createMockAiClient((_url, _body, callIndex) =>
      callIndex === 0
        ? {
            status: 422,
            body: { error: { code: 'AI_OUTPUT_INVALID', message: 'Skema tidak valid' } },
          }
        : { body: validResponse },
    );
    const { handlers } = buildHandlers(repo, ai);

    const result = await handlers.match!(
      { jobId: 'job-1', trigger: 'job_published' },
      makeContext('match'),
    );

    expect(result).toMatchObject({ pairs: 2, scored: 1, failed: 1 });
    expect(repo.matchFailures.get('job-1:seeker-1')).toMatchObject({
      jobId: 'job-1',
      seekerId: 'seeker-1',
      errorCode: 'AI_OUTPUT_INVALID',
    });
    expect(repo.matchResults.has('job-1:seeker-1')).toBe(false);
    expect(repo.matchResults.has('job-1:seeker-2')).toBe(true);
  });

  it('galat transient dilempar agar job di-retry antrean', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    seedScorableJob(repo);
    const ai = createMockAiClient([
      { status: 503, body: { error: { code: 'AI_UNAVAILABLE', message: 'Layanan mati' } } },
    ]);
    const { handlers } = buildHandlers(repo, ai);

    await expect(
      handlers.match!(
        { jobId: 'job-1', trigger: 'job_published' },
        makeContext('match'),
      ),
    ).rejects.toThrow(/layanan mati/i);
    expect(repo.matchResults.size).toBe(0);
  });

  it('melewati scope lowongan bila embedding lowongan belum siap', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    seedScorableJob(repo);
    repo.jobEmbeddingReadyOverride.set('job-1', false);
    const ai = createMockAiClient([]);
    const { handlers } = buildHandlers(repo, ai);

    const result = await handlers.match!(
      { jobId: 'job-1', trigger: 'job_published' },
      makeContext('match'),
    );

    expect(result).toMatchObject({ skipped_reason: 'job_embedding_not_ready', pairs: 0 });
    expect(ai.calls).toHaveLength(0);
  });
});
