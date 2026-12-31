import { describe, expect, it } from 'vitest';
import { JOB_NAMES } from '@bridge/queue';
import { createWorkerHandlers, extractCvText } from '../src/handlers.js';
import { InMemoryWorkerTaskRepository } from './helpers/in-memory-worker-repo.js';
import {
  FakeTaskQueue,
  createDocxBuffer,
  createFakeStorage,
  createMockAiClient,
  createPdfBuffer,
  makeContext,
  makeCv,
  makeJob,
  makeProfile,
  silentLogger,
} from './helpers/worker-handler-fixtures.js';

const NOW = new Date('2026-12-30T02:00:00.000Z');

function setupHandlers(options: {
  repo: InMemoryWorkerTaskRepository;
  ai?: ReturnType<typeof createMockAiClient>;
  storage?: ReturnType<typeof createFakeStorage>;
  queue?: FakeTaskQueue;
}) {
  const ai = options.ai ?? createMockAiClient([]);
  const queue = options.queue ?? new FakeTaskQueue();
  const storage =
    options.storage ??
    createFakeStorage(
      new Map([
        [
          'key-cv-1',
          createDocxBuffer([
            'Budi Santoso',
            'Jenis Kelamin: Laki-laki',
            'Backend Engineer dengan pengalaman TypeScript dan PostgreSQL',
          ]),
        ],
      ]),
    );
  return {
    handlers: createWorkerHandlers({
      repository: options.repo,
      aiClient: ai.aiClient,
      taskQueue: queue,
      storage,
      logger: silentLogger,
      now: () => NOW,
    }),
    ai,
    queue,
    storage,
  };
}

describe('handler worker: registri lengkap', () => {
  it('createWorkerHandlers mendaftarkan seluruh 12 jenis tugas', () => {
    const handlers = createWorkerHandlers();
    expect(Object.keys(handlers).sort()).toEqual([...JOB_NAMES].sort());
    for (const name of JOB_NAMES) {
      expect(typeof handlers[name]).toBe('function');
    }
  });
});

describe('ekstraksi teks CV lokal (PDF & DOCX)', () => {
  it('mengekstrak teks dari DOCX dan PDF berteks', () => {
    const docx = createDocxBuffer(['Budi Santoso', 'Backend Engineer', 'TypeScript & PostgreSQL']);
    expect(extractCvText(docx)).toContain('Budi Santoso');
    expect(extractCvText(docx)).toContain('TypeScript & PostgreSQL');

    const pdf = createPdfBuffer(['Curriculum Vitae', 'Budi Santoso', 'Backend Engineer']);
    const pdfText = extractCvText(pdf);
    expect(pdfText).toContain('Curriculum Vitae');
    expect(pdfText).toContain('Budi Santoso');
    expect(pdfText).toContain('Backend Engineer');
  });
});

describe('handler parse_cv (T-CV-03)', () => {
  it('mengunduh berkas, memanggil /internal/v1/cv/parse, menyimpan parsed_data & status success', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({
      id: 'cv-1',
      parseStatus: 'pending',
      parsedData: null,
      fileUrl: 'key-cv-1',
    });
    repo.cvs.set(cv.id, cv);
    const parsedData = makeCv().parsedData;
    const ai = createMockAiClient(() => ({
      body: { model_version: 'test:model/cv_parse@v1', data: parsedData },
    }));
    const { handlers, storage } = setupHandlers({ repo, ai });

    const context = makeContext('parse_cv');
    const result = await handlers.parse_cv!({ cvId: cv.id, fileKey: 'key-cv-1' }, context);

    expect(storage.downloads).toEqual(['key-cv-1']);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]).toMatchObject({
      url: 'http://ai.internal:8080/internal/v1/cv/parse',
      method: 'POST',
    });
    const body = ai.calls[0]!.body as { text: string };
    expect(body.text).toContain('Budi Santoso');
    // Baris atribut dilindungi disanitasi sebelum dikirim ke AI (FR-MAT-17).
    expect(body.text).not.toContain('Jenis Kelamin');
    expect(context.usages).toHaveLength(1);
    expect(context.usages[0]).toMatchObject({
      success: true,
      inputTokens: 100,
      outputTokens: 50,
      modelVersion: 'test:model/prompt@v1',
    });
    expect(repo.cvs.get(cv.id)?.parseStatus).toBe('success');
    expect(repo.cvs.get(cv.id)?.parsedData).toEqual(parsedData);
    expect(result).toMatchObject({
      cv_id: cv.id,
      parse_status: 'success',
      model_version: 'test:model/cv_parse@v1',
    });
  });

  it('gagal permanen (AI_OUTPUT_INVALID) menandai parse_status failed dan tidak retry', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({ id: 'cv-1', parseStatus: 'pending', parsedData: null });
    repo.cvs.set(cv.id, cv);
    const ai = createMockAiClient([
      {
        status: 422,
        body: { error: { code: 'AI_OUTPUT_INVALID', message: 'Skema tidak valid' } },
      },
    ]);
    const { handlers } = setupHandlers({ repo, ai });

    await expect(
      handlers.parse_cv!({ cvId: cv.id, fileKey: 'key-cv-1' }, makeContext('parse_cv')),
    ).rejects.toThrow(/skema.*valid/i);
    expect(repo.cvs.get(cv.id)?.parseStatus).toBe('failed');
  });

  it('galat transient tetap processing pada percobaan awal dan failed pada percobaan terakhir', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({ id: 'cv-1', parseStatus: 'pending', parsedData: null });
    repo.cvs.set(cv.id, cv);
    const ai = createMockAiClient(
      () => ({ status: 503, body: { error: { code: 'AI_UNAVAILABLE', message: 'down' } } }),
    );
    const { handlers } = setupHandlers({ repo, ai });

    await expect(
      handlers.parse_cv!(
        { cvId: cv.id, fileKey: 'key-cv-1' },
        makeContext('parse_cv', { attempt: 1, maxAttempts: 4 }),
      ),
    ).rejects.toThrow();
    expect(repo.cvs.get(cv.id)?.parseStatus).toBe('processing');

    await expect(
      handlers.parse_cv!(
        { cvId: cv.id, fileKey: 'key-cv-1' },
        makeContext('parse_cv', { attempt: 4, maxAttempts: 4 }),
      ),
    ).rejects.toThrow();
    expect(repo.cvs.get(cv.id)?.parseStatus).toBe('failed');
  });
});

describe('handler build_cv (T-CV-06)', () => {
  it('memanggil /internal/v1/cv/build dengan profil dan menyimpan draf parsed_data', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const profile = makeProfile({ id: 'seeker-1', fullName: 'Budi Santoso' });
    repo.profiles.set(profile.id, profile);
    const cv = makeCv({
      id: 'cv-builder',
      seekerId: profile.id,
      source: 'builder',
      parseStatus: 'pending',
      parsedData: null,
    });
    repo.cvs.set(cv.id, cv);

    const cvResult = {
      summary: 'Backend Engineer berpengalaman',
      sections: [{ heading: 'Pengalaman', content: 'PT Teknologi — Backend Engineer' }],
      missing_info: [],
    };
    const ai = createMockAiClient(() => ({
      body: { model_version: 'test:model/cv_build@v1', cv: cvResult },
    }));
    const { handlers } = setupHandlers({ repo, ai });

    const result = await handlers.build_cv!({ cvId: cv.id }, makeContext('build_cv'));

    expect(ai.calls[0]?.url).toBe('http://ai.internal:8080/internal/v1/cv/build');
    expect(ai.calls[0]?.body).toMatchObject({
      profile: { full_name: 'Budi Santoso', headline: 'Backend Engineer' },
    });
    expect(repo.cvs.get(cv.id)?.parseStatus).toBe('success');
    expect(repo.cvs.get(cv.id)?.parsedData).toEqual(cvResult);
    expect(result).toMatchObject({ cv_id: cv.id, parse_status: 'success' });
  });
});

describe('handler embed_cv & embed_job (T-LOW-04, T-CV-05)', () => {
  it('embed_cv menyimpan embedding dan meng-enqueue match cv_ready tanpa atribut dilindungi', async () => {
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
    const profile = makeProfile({ id: cv.seekerId, cvs: [
      {
        id: cv.id,
        parsedData: cv.parsedData,
        parseStatus: 'success',
        embeddingModelVersion: null,
        deletedAt: null,
        createdAt: cv.createdAt,
      },
    ] });
    repo.profiles.set(profile.id, profile);

    const ai = createMockAiClient(() => ({
      body: { model_version: 'embed-v1', dimension: 3, embedding: [0.1, 0.2, 0.3] },
    }));
    const queue = new FakeTaskQueue();
    const { handlers } = setupHandlers({ repo, ai, queue });

    const result = await handlers.embed_cv!({ cvId: cv.id }, makeContext('embed_cv'));

    const body = ai.calls[0]?.body as { purpose: string; text: string };
    expect(ai.calls[0]?.url).toBe('http://ai.internal:8080/internal/v1/embeddings');
    expect(body.purpose).toBe('cv');
    expect(body.text).toContain('Membangun REST API');
    expect(body.text).not.toContain('muslim');
    expect(repo.cvsEmbeddings.get(cv.id)).toEqual({
      embedding: [0.1, 0.2, 0.3],
      modelVersion: 'embed-v1',
    });
    expect(queue.enqueued).toHaveLength(1);
    expect(queue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: { seekerId: cv.seekerId, cvId: cv.id, trigger: 'cv_ready' },
    });
    expect(queue.enqueued[0]?.idempotencyKey).toContain(
      `match:seeker:${cv.seekerId}:cv_ready`,
    );
    expect(result).toMatchObject({ cv_id: cv.id, dimension: 3, model_version: 'embed-v1' });
  });

  it('embed_job menyimpan embedding dan memicu match + assess_job_risk; lowongan closed dilewati', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const job = makeJob({ id: 'job-1', status: 'open' });
    repo.jobs.set(job.id, job);
    const ai = createMockAiClient(() => ({
      body: { model_version: 'embed-job-v1', dimension: 2, embedding: [0.5, 0.6] },
    }));
    const queue = new FakeTaskQueue();
    const { handlers } = setupHandlers({ repo, ai, queue });

    const result = await handlers.embed_job!({ jobId: job.id }, makeContext('embed_job'));

    const body = ai.calls[0]?.body as { purpose: string; text: string };
    expect(body.purpose).toBe('job');
    expect(body.text).toContain('Backend Engineer');
    expect(body.text).toContain('TypeScript');
    expect(repo.jobsEmbeddings.get(job.id)).toEqual({
      embedding: [0.5, 0.6],
      modelVersion: 'embed-job-v1',
    });
    expect(queue.enqueued.map((task) => task.name)).toEqual(['match', 'assess_job_risk']);
    expect(queue.enqueued[0]).toMatchObject({
      name: 'match',
      payload: { jobId: job.id, trigger: 'job_published' },
    });
    expect(queue.enqueued[1]).toMatchObject({
      name: 'assess_job_risk',
      payload: { jobId: job.id, trigger: 'publish' },
    });
    expect(result).toMatchObject({ job_id: job.id, dimension: 2 });

    repo.jobs.set('job-closed', makeJob({ id: 'job-closed', status: 'closed' }));
    ai.calls.length = 0;
    queue.enqueued.length = 0;
    const skipped = await handlers.embed_job!(
      { jobId: 'job-closed' },
      makeContext('embed_job'),
    );
    expect(skipped).toMatchObject({ job_id: 'job-closed', skipped: 'job_closed' });
    expect(ai.calls).toHaveLength(0);
    expect(queue.enqueued).toHaveLength(0);
  });

  it('embed_job membatalkan penyimpanan dan pemicu bila lowongan ditutup saat panggilan AI berlangsung', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const job = makeJob({ id: 'job-closing', status: 'open' });
    repo.jobs.set(job.id, job);
    const ai = createMockAiClient(() => {
      // Lowongan ditutup di tengah panggilan embedding.
      repo.jobs.set(job.id, { ...job, status: 'closed' });
      return {
        body: { model_version: 'embed-job-v1', dimension: 2, embedding: [0.5, 0.6] },
      };
    });
    const queue = new FakeTaskQueue();
    const { handlers } = setupHandlers({ repo, ai, queue });

    const result = await handlers.embed_job!(
      { jobId: job.id },
      makeContext('embed_job'),
    );

    expect(result).toMatchObject({ job_id: job.id, skipped: 'job_closed' });
    expect(repo.jobsEmbeddings.has(job.id)).toBe(false);
    expect(queue.enqueued).toHaveLength(0);
  });

  it('re-embed saat model_version berubah menimpa vektor lama dan memicu match ulang (T-ORC-06)', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const cv = makeCv({ id: 'cv-reembed', parseStatus: 'success' });
    repo.cvs.set(cv.id, cv);
    repo.cvsEmbeddings.set(cv.id, { embedding: [9, 9], modelVersion: 'embed-v1' });
    const job = makeJob({ id: 'job-reembed', status: 'open' });
    repo.jobs.set(job.id, job);
    repo.jobsEmbeddings.set(job.id, { embedding: [9, 9], modelVersion: 'embed-v1' });

    const ai = createMockAiClient((_url, body) => ({
      body: {
        model_version: 'embed-v2',
        dimension: 2,
        embedding: (body as { purpose: string }).purpose === 'cv' ? [0.1, 0.2] : [0.3, 0.4],
      },
    }));
    const queue = new FakeTaskQueue();
    const { handlers } = setupHandlers({ repo, ai, queue });

    const cvResult = await handlers.embed_cv!(
      { cvId: cv.id },
      makeContext('embed_cv'),
    );
    const jobResult = await handlers.embed_job!(
      { jobId: job.id },
      makeContext('embed_job'),
    );

    expect(repo.cvsEmbeddings.get(cv.id)).toEqual({
      embedding: [0.1, 0.2],
      modelVersion: 'embed-v2',
    });
    expect(repo.jobsEmbeddings.get(job.id)).toEqual({
      embedding: [0.3, 0.4],
      modelVersion: 'embed-v2',
    });
    expect(cvResult).toMatchObject({ embedding_model_version: 'embed-v2' });
    expect(jobResult).toMatchObject({ embedding_model_version: 'embed-v2' });
    expect(queue.enqueued.map((task) => task.name)).toEqual([
      'match',
      'match',
      'assess_job_risk',
    ]);
    expect(queue.enqueued[0]?.payload).toMatchObject({
      trigger: 'cv_ready',
      triggerHash: 'embed-v2',
    });
    expect(queue.enqueued[1]?.payload).toMatchObject({
      trigger: 'job_published',
      triggerHash: 'embed-v2',
    });
  });
});

describe('handler analyze_job (T-LOW-05)', () => {
  it('mengembalikan usulan tanpa menimpa lowongan', async () => {
    const repo = new InMemoryWorkerTaskRepository();
    const job = makeJob({ id: 'job-1' });
    repo.jobs.set(job.id, job);

    const ai = createMockAiClient(() => ({
      body: {
        model_version: 'test:model/job_analysis@v1',
        cleaned_description: 'Deskripsi yang dirapikan.',
        suggested_indicators: [
          { type: 'skill', description: 'TypeScript', weight: 60, is_mandatory: true },
          { type: 'experience', description: 'Pengalaman backend', weight: 40, is_mandatory: false },
        ],
      },
    }));
    const { handlers } = setupHandlers({ repo, ai });

    const result = await handlers.analyze_job!({ jobId: job.id }, makeContext('analyze_job'));

    expect(ai.calls[0]?.url).toBe('http://ai.internal:8080/internal/v1/jobs/analyze');
    expect(ai.calls[0]?.body).toMatchObject({
      title: 'Backend Engineer',
      responsibilities: expect.stringContaining('Merancang'),
      qualifications: expect.stringContaining('Menguasai SQL'),
    });
    expect(result).toMatchObject({
      job_id: job.id,
      model_version: 'test:model/job_analysis@v1',
      cleaned_description: 'Deskripsi yang dirapikan.',
    });
    expect(repo.jobs.get(job.id)).toEqual(job);
  });
});
