import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  AppError,
  type EnqueueTaskInput,
  type EnqueueTaskResult,
  type TaskQueuePort,
} from '@bridge/shared';
import {
  DEFAULT_MANDATORY_THRESHOLD,
  MATCH_TRIGGERS,
  PROTECTED_ATTRIBUTE_CONFIG,
  PROTECTED_ATTRIBUTE_KEYS,
  buildIndicatorScoringPayload,
  buildMatchEnqueueInput,
  buildMatchSummary,
  computeWeightedScore,
  containsProtectedAttributeText,
  createMatchingService,
  enqueueMatchTrigger,
  findProtectedAttributeTerms,
  resolveMatchScope,
  sanitizeCandidateForAi,
  sanitizeTextForAi,
  type MatchTriggerPayload,
  type ScoreInput,
} from '@bridge/core/matching';
import { InMemoryMatchingRepository } from './helpers/in-memory-matching.js';
import {
  createJobsTestContext,
  seedJobsEmployer,
} from './helpers/in-memory-jobs.js';

describe('T-MAT-02 pemicu & cakupan 5.1 (FR-MAT-01..04)', () => {
  it('resolveMatchScope memetakan kelima pemicu ke cakupan yang benar dan menolak payload tidak sah', () => {
    expect(MATCH_TRIGGERS).toEqual([
      'cv_ready',
      'job_published',
      'application_created',
      'seeker_request',
      'hr_request',
    ]);

    expect(resolveMatchScope({ trigger: 'cv_ready', seekerId: 'seeker-1' })).toEqual({
      kind: 'candidate_open_jobs',
      trigger: 'cv_ready',
      seekerId: 'seeker-1',
    });
    expect(resolveMatchScope({ trigger: 'seeker_request', seekerId: 'seeker-1' })).toEqual({
      kind: 'candidate_open_jobs',
      trigger: 'seeker_request',
      seekerId: 'seeker-1',
    });
    expect(resolveMatchScope({ trigger: 'job_published', jobId: 'job-1' })).toEqual({
      kind: 'job_eligible_candidates',
      trigger: 'job_published',
      jobId: 'job-1',
    });
    expect(resolveMatchScope({ trigger: 'hr_request', jobId: 'job-1' })).toEqual({
      kind: 'job_eligible_candidates',
      trigger: 'hr_request',
      jobId: 'job-1',
    });
    expect(
      resolveMatchScope({
        trigger: 'application_created',
        jobId: 'job-1',
        seekerId: 'seeker-1',
      }),
    ).toEqual({
      kind: 'single_pair',
      trigger: 'application_created',
      jobId: 'job-1',
      seekerId: 'seeker-1',
    });

    for (const [payload, field, code] of [
      [{ seekerId: 's' }, 'trigger', 'invalid_match_trigger'],
      [{ trigger: 'tidak_ada', jobId: 'j' }, 'trigger', 'invalid_match_trigger'],
      [{ trigger: 'cv_ready' }, 'seekerId', 'missing_seeker_id'],
      [{ trigger: 'job_published' }, 'jobId', 'missing_job_id'],
      [{ trigger: 'application_created', jobId: 'j' }, 'seekerId', 'missing_seeker_id'],
      [{ trigger: 'application_created', seekerId: 's' }, 'jobId', 'missing_job_id'],
    ] as const) {
      try {
        resolveMatchScope(payload as MatchTriggerPayload);
        throw new Error('Seharusnya melempar AppError');
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).status).toBe(422);
        expect((error as AppError).code).toBe('VALIDATION_ERROR');
        expect((error as AppError).details[0]).toMatchObject({ field, code });
      }
    }
  });

  it('buildMatchEnqueueInput/enqueueMatchTrigger menghasilkan job match deterministik untuk semua pemicu', async () => {
    const actor = { userId: 'user-1', role: 'seeker', requestId: 'req-match-1' };
    const cases: Array<{
      payload: MatchTriggerPayload;
      expectedPayload: Record<string, unknown>;
      expectedKeyPart: string;
    }> = [
      {
        payload: { trigger: 'cv_ready', seekerId: 's-1', cvId: 'cv-1', triggerHash: 'h1' },
        expectedPayload: {
          seekerId: 's-1',
          trigger: 'cv_ready',
          cvId: 'cv-1',
          triggerHash: 'h1',
        },
        expectedKeyPart: 'match:seeker:s-1:cv_ready:h1',
      },
      {
        payload: { trigger: 'seeker_request', seekerId: 's-1', triggerHash: 'h2' },
        expectedPayload: { seekerId: 's-1', trigger: 'seeker_request', triggerHash: 'h2' },
        expectedKeyPart: 'match:seeker:s-1:seeker_request:h2',
      },
      {
        payload: { trigger: 'job_published', jobId: 'j-1', triggerHash: 'h3' },
        expectedPayload: { jobId: 'j-1', trigger: 'job_published', triggerHash: 'h3' },
        expectedKeyPart: 'match:j-1:job_published:h3',
      },
      {
        payload: { trigger: 'hr_request', jobId: 'j-1', triggerHash: 'h4' },
        expectedPayload: { jobId: 'j-1', trigger: 'hr_request', triggerHash: 'h4' },
        expectedKeyPart: 'match:j-1:hr_request:h4',
      },
      {
        payload: {
          trigger: 'application_created',
          jobId: 'j-1',
          seekerId: 's-1',
          triggerHash: 'h5',
        },
        expectedPayload: {
          jobId: 'j-1',
          seekerId: 's-1',
          trigger: 'application_created',
          triggerHash: 'h5',
        },
        expectedKeyPart: 'match:j-1:s-1:application_created:h5',
      },
    ];

    for (const testCase of cases) {
      const input = buildMatchEnqueueInput(testCase.payload, actor);
      expect(input).toMatchObject({
        name: 'match',
        payload: testCase.expectedPayload,
        userId: 'user-1',
        role: 'seeker',
        requestId: 'req-match-1',
        idempotencyKey: expect.stringContaining(testCase.expectedKeyPart),
      });
      expect(buildMatchEnqueueInput(testCase.payload, actor).idempotencyKey).toBe(
        input.idempotencyKey,
      );
    }

    const enqueued: EnqueueTaskInput[] = [];
    const queue: TaskQueuePort = {
      enqueue: vi.fn(async (input: EnqueueTaskInput): Promise<EnqueueTaskResult> => {
        enqueued.push(input);
        return { taskId: 'task-match-1' };
      }),
      getTask: vi.fn(async () => null),
    };
    const result = await enqueueMatchTrigger(
      queue,
      { trigger: 'hr_request', jobId: 'job-9' },
      { userId: 'user-2', role: 'employer', requestId: 'req-hr' },
    );
    expect(result).toEqual({ taskId: 'task-match-1' });
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0]).toMatchObject({
      name: 'match',
      payload: { jobId: 'job-9', trigger: 'hr_request', triggerHash: 'v1' },
      userId: 'user-2',
      role: 'employer',
      requestId: 'req-hr',
    });
  });

  it('selectPairs lowongan: hanya status open dan hanya kandidat berhak (pelamar ATAU searchable + CV success)', async () => {
    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-open', 'open');
    repo.seedJob('job-draft', 'draft');
    repo.seedJob('job-closed', 'closed');

    repo.seedSeeker('s-applicant-only', {
      isSearchable: false,
      hasSuccessfulCv: false,
      appliedJobIds: ['job-open'],
    });
    repo.seedSeeker('s-searchable-cv', {
      isSearchable: true,
      hasSuccessfulCv: true,
    });
    repo.seedSeeker('s-searchable-no-cv', {
      isSearchable: true,
      hasSuccessfulCv: false,
    });
    repo.seedSeeker('s-private-cv', {
      isSearchable: false,
      hasSuccessfulCv: true,
    });
    repo.seedSeeker('s-both', {
      isSearchable: true,
      hasSuccessfulCv: true,
      appliedJobIds: ['job-open'],
    });

    const service = createMatchingService(repo);

    const published = await service.selectPairs({
      trigger: 'job_published',
      jobId: 'job-open',
    });
    expect(published).toMatchObject({
      trigger: 'job_published',
      scope: { kind: 'job_eligible_candidates', jobId: 'job-open' },
      pairs: [
        { jobId: 'job-open', seekerId: 's-applicant-only', isApplicant: true },
        { jobId: 'job-open', seekerId: 's-both', isApplicant: true },
        { jobId: 'job-open', seekerId: 's-searchable-cv', isApplicant: false },
      ],
    });
    for (const pair of published.pairs) {
      expect(['s-searchable-no-cv', 's-private-cv']).not.toContain(pair.seekerId);
    }

    // hr_request memiliki cakupan sama dengan job_published.
    const hrRequest = await service.selectPairs({ trigger: 'hr_request', jobId: 'job-open' });
    expect(hrRequest.pairs).toEqual(published.pairs);

    // FR-MAT-03: draf/closed tidak pernah dinilai.
    const draft = await service.selectPairs({
      trigger: 'job_published',
      jobId: 'job-draft',
    });
    expect(draft.pairs).toEqual([]);
    expect(draft.skippedReason).toBe('job_not_open');
    const closed = await service.selectPairs({ trigger: 'hr_request', jobId: 'job-closed' });
    expect(closed.pairs).toEqual([]);
    expect(closed.skippedReason).toBe('job_not_open');
    const missing = await service.selectPairs({ trigger: 'hr_request', jobId: 'job-none' });
    expect(missing.pairs).toEqual([]);
    expect(missing.skippedReason).toBe('job_not_found');
  });

  it('selectPairs kandidat (cv_ready/seeker_request) & application_created memakai cakupan tepat dan dedupe', async () => {
    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-open-1', 'open');
    repo.seedJob('job-open-2', 'open');
    repo.seedJob('job-draft', 'draft');
    repo.seedSeeker('s-searchable', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeeker('s-applicant', {
      isSearchable: false,
      hasSuccessfulCv: false,
      appliedJobIds: ['job-open-1'],
    });
    repo.seedSeeker('s-private-cv', { isSearchable: false, hasSuccessfulCv: true });

    const service = createMatchingService(repo);

    const cvReady = await service.selectPairs({ trigger: 'cv_ready', seekerId: 's-searchable' });
    expect(cvReady.pairs).toEqual([
      { jobId: 'job-open-1', seekerId: 's-searchable', isApplicant: false },
      { jobId: 'job-open-2', seekerId: 's-searchable', isApplicant: false },
    ]);
    const seekerRequest = await service.selectPairs({
      trigger: 'seeker_request',
      seekerId: 's-searchable',
    });
    expect(seekerRequest.pairs).toEqual(cvReady.pairs);

    // Non-searchable tanpa lamaran tidak mendapat pasangan; yang melamar tetap eligible di lowongannya.
    const applicantPairs = await service.selectPairs({
      trigger: 'cv_ready',
      seekerId: 's-applicant',
    });
    expect(applicantPairs.pairs).toEqual([
      { jobId: 'job-open-1', seekerId: 's-applicant', isApplicant: true },
    ]);
    expect(
      (await service.selectPairs({ trigger: 'seeker_request', seekerId: 's-private-cv' })).pairs,
    ).toEqual([]);
    const missingSeeker = await service.selectPairs({
      trigger: 'seeker_request',
      seekerId: 's-missing',
    });
    expect(missingSeeker.pairs).toEqual([]);
    expect(missingSeeker.skippedReason).toBe('candidate_not_found');

    // AC-04: kandidat belum searchable & belum melamar tidak muncul di peringkat HR.
    repo.seekers.get('s-private-cv')!.appliedJobIds.add('job-open-2');
    repo.seekers.get('s-private-cv')!.isSearchable = false;
    const jobPairs = await service.selectPairs({
      trigger: 'job_published',
      jobId: 'job-open-2',
    });
    expect(jobPairs.pairs).toEqual([
      { jobId: 'job-open-2', seekerId: 's-private-cv', isApplicant: true },
      { jobId: 'job-open-2', seekerId: 's-searchable', isApplicant: false },
    ]);

    // application_created: hanya pasangan pelamar–lowongan itu.
    const pair = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-open-1',
      seekerId: 's-applicant',
    });
    expect(pair.pairs).toEqual([
      { jobId: 'job-open-1', seekerId: 's-applicant', isApplicant: true },
    ]);
    const pairSearchable = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-open-1',
      seekerId: 's-searchable',
    });
    expect(pairSearchable.pairs).toEqual([
      { jobId: 'job-open-1', seekerId: 's-searchable', isApplicant: false },
    ]);
    const pairNotEligible = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-open-1',
      seekerId: 's-private-cv',
    });
    expect(pairNotEligible.pairs).toEqual([]);
    const pairDraft = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-draft',
      seekerId: 's-applicant',
    });
    expect(pairDraft.pairs).toEqual([]);
    expect(pairDraft.skippedReason).toBe('job_not_open');
  });
});

describe('T-MAT-05 sanitasi atribut dilindungi & payload AI (FR-MAT-17, AC-16)', () => {
  it('daftar atribut terkonfigurasi mencakup 7 kategori yang dilindungi', () => {
    expect(Object.keys(PROTECTED_ATTRIBUTE_CONFIG).sort()).toEqual([
      'age',
      'birthDate',
      'disability',
      'ethnicity',
      'gender',
      'maritalStatus',
      'photo',
      'religion',
    ]);
    for (const expected of [
      'gender',
      'agama',
      'suku',
      'tanggal_lahir',
      'usia',
      'status_pernikahan',
      'foto',
      'disabilitas',
    ]) {
      expect(PROTECTED_ATTRIBUTE_KEYS).toContain(expected);
    }
  });

  it('sanitizeCandidateForAi membuang field terlarang dari objek & teks CV (AC-16) tanpa mutasi input', () => {
    const candidate = {
      education: [{ institution: 'Universitas Indonesia', degree: 's1' }],
      experiences: [
        {
          company_name: 'PT Maju',
          position: 'Backend Engineer',
          description: 'Membangun REST API',
          age: 35,
          religion: 'Islam',
        },
      ],
      skills: [{ name: 'Node.js' }],
      certifications: [],
      gender: 'Perempuan',
      religion: 'Islam',
      birth_date: '1990-01-01',
      age: 35,
      marital_status: 'Menikah',
      photo_url: 'https://foto.example/a.jpg',
      disability: 'Tidak ada',
      cv_text:
        'Jenis Kelamin: Perempuan\nAgama: Islam\nTanggal Lahir: 1990-01-01\nSaya perempuan. Saya beragama Islam. Saya lahir pada 1 Januari 1990. Saya membangun REST API Laravel.',
    };

    const sanitized = sanitizeCandidateForAi(candidate);
    const serialized = JSON.stringify(sanitized);

    for (const forbidden of [
      'gender',
      '"religion"',
      'birth_date',
      '"age"',
      'marital_status',
      'photo_url',
      'disability',
      'Perempuan',
      'Islam',
      '1990-01-01',
      'Jenis Kelamin',
      'Agama:',
      'Tanggal Lahir',
      'Saya perempuan',
      'beragama Islam',
      '1 Januari 1990',
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(serialized).toContain('Membangun REST API');
    expect(serialized).toContain('Saya membangun REST API Laravel.');
    expect(sanitized.education).toEqual(candidate.education);
    expect(sanitized.experiences[0]).toMatchObject({
      company_name: 'PT Maju',
      position: 'Backend Engineer',
      description: 'Membangun REST API',
    });
    expect(sanitized.experiences[0]).not.toHaveProperty('age');
    expect(sanitized.experiences[0]).not.toHaveProperty('religion');

    // Input asli tidak termutasi.
    expect(candidate.gender).toBe('Perempuan');
    expect(candidate.experiences[0].age).toBe(35);
    expect(candidate.cv_text).toContain('Jenis Kelamin: Perempuan');
  });

  it('sanitizeTextForAi, batas panjang cv_text, daftar kustom, dan deteksi istilah untuk job criteria', () => {
    expect(
      sanitizeTextForAi(
        'Gender: Pria\nSaya suka fotografi produk. Saya laki-laki. Pengalaman 3 tahun di backend.',
      ),
    ).toBe('Saya suka fotografi produk. Pengalaman 3 tahun di backend.');
    expect(
      sanitizeTextForAi('Date of Birth: 1995-05-05\nBorn on 5 May 1995. Saya membangun API.'),
    ).toBe('Saya membangun API.');

    const longText = 'a'.repeat(25_000);
    const truncated = sanitizeCandidateForAi({ cv_text: longText, full_name: 'Budi' });
    expect(truncated.cv_text).toHaveLength(20_000);
    expect(truncated.full_name).toBe('Budi');
    expect(
      sanitizeCandidateForAi(
        { cv_text: 'abcdef', keep: 'ok' },
        { maxTextChars: 3 },
      ),
    ).toEqual({ cv_text: 'abc', keep: 'ok' });

    const custom = sanitizeCandidateForAi(
      { custom_secret: 'hapus', gender: 'Perempuan', name: 'Siti' },
      { protectedKeys: ['custom_secret'] },
    );
    expect(custom).toEqual({ gender: 'Perempuan', name: 'Siti' });

    for (const forbidden of [
      'Jenis kelamin: Perempuan',
      'Usia minimal 25 tahun',
      'Tanggal lahir kandidat',
      'Status pernikahan wajib lajang',
      'Penyandang disabilitas',
      'Foto formal',
    ]) {
      expect(containsProtectedAttributeText(forbidden)).toBe(true);
    }
    for (const allowed of [
      'Menguasai PostgreSQL dan TypeScript',
      'Pengalaman 3 tahun sebagai backend engineer',
      'Fotografi produk untuk katalog',
    ]) {
      expect(containsProtectedAttributeText(allowed)).toBe(false);
    }
    expect(findProtectedAttributeTerms('Agama dan Usia')).toEqual(['agama', 'usia']);
  });

  it('buildIndicatorScoringPayload tidak pernah mengirim bobot atau atribut dilindungi', () => {
    const payload = buildIndicatorScoringPayload({
      jobId: 'job-1',
      criteria: [
        {
          criterionId: 'crit-1',
          type: 'skill',
          description: 'Menguasai Node.js',
          isMandatory: true,
          weight: 80,
        },
        {
          criterionId: 'crit-2',
          type: 'experience',
          description: 'Pengalaman 3 tahun',
          isMandatory: false,
          weight: 20,
        },
      ],
      candidate: {
        gender: 'Perempuan',
        religion: 'Islam',
        birth_date: '1990-01-01',
        experiences: [{ description: 'Membangun REST API', age: 35 }],
        cv_text:
          'Jenis Kelamin: Perempuan\nAgama: Islam\nSaya membangun REST API.'.repeat(400),
      },
    });

    expect(payload).toEqual({
      job_id: 'job-1',
      criteria: [
        {
          criterion_id: 'crit-1',
          type: 'skill',
          description: 'Menguasai Node.js',
          is_mandatory: true,
        },
        {
          criterion_id: 'crit-2',
          type: 'experience',
          description: 'Pengalaman 3 tahun',
          is_mandatory: false,
        },
      ],
      candidate: {
        experiences: [{ description: 'Membangun REST API' }],
        cv_text: expect.any(String),
      },
    });
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('"weight"');
    expect(serialized).not.toContain('gender');
    expect(serialized).not.toContain('religion');
    expect(serialized).not.toContain('Perempuan');
    expect(serialized).not.toContain('Islam');
    expect(typeof payload.candidate.cv_text).toBe('string');
    expect((payload.candidate.cv_text as string).length).toBeLessThanOrEqual(20_000);
  });

  it('PUT /jobs/{id}/criteria menolak indikator yang memakai atribut dilindungi', async () => {
    const ctx = createJobsTestContext();
    const { auth } = await seedJobsEmployer(ctx, 'matching.criteria@example.com');

    const created = await request(ctx.app)
      .post('/api/v1/jobs')
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({ title: 'Data Analyst', job_type: 'full_time' });
    expect(created.status).toBe(201);
    const jobId = created.body.id as string;

    const rejected = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/criteria`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({
        criteria: [
          {
            type: 'special',
            description: 'Kandidat perempuan berusia di bawah 30 tahun',
            weight: 100,
            is_mandatory: true,
          },
        ],
      });
    expect(rejected.status).toBe(422);
    expect(rejected.body.error.code).toBe('VALIDATION_ERROR');
    expect(rejected.body.error.details[0]).toMatchObject({
      field: 'criteria.0.description',
      code: 'protected_attribute_not_allowed',
    });

    const accepted = await request(ctx.app)
      .put(`/api/v1/jobs/${jobId}/criteria`)
      .set('Cookie', auth.authedCookie)
      .set('X-CSRF-Token', auth.csrf)
      .send({
        criteria: [
          {
            type: 'special',
            description: 'Kemampuan analisis data menggunakan SQL',
            weight: 100,
            is_mandatory: true,
          },
        ],
      });
    expect(accepted.status).toBe(200);
  });
});

describe('T-MAT-06 computeWeightedScore, coverage, mandatory_status, upsert (FR-MAT-09..12)', () => {
  const baseItems = (): ScoreInput[] => [
    {
      criterionId: 'c-1',
      description: 'Skill backend',
      weight: 50,
      isMandatory: true,
      score: 80,
      reason: 'Menguasai Node.js',
      evidence: 'Backend Engineer 3 tahun',
    },
    {
      criterionId: 'c-2',
      description: 'Pengalaman',
      weight: 30,
      isMandatory: false,
      score: 60,
      reason: 'Pengalaman relevan',
      evidence: 'PT Maju 2022-2025',
    },
    {
      criterionId: 'c-3',
      description: 'Sertifikasi',
      weight: 20,
      isMandatory: false,
      score: null,
      reason: 'CV tidak menyebut sertifikasi.',
      evidence: null,
    },
  ];

  it('AC-10: bobot 50/30/20 skor 80/60/null → total 72,5, coverage 80%, ketiga masuk missing_info', () => {
    const result = computeWeightedScore(baseItems());
    expect(result).toEqual({
      totalScore: 72.5,
      coverage: 80,
      mandatoryStatus: 'all_met',
      missingInfo: [
        {
          criterion_id: 'c-3',
          description: 'Sertifikasi',
          reason: 'CV tidak menyebut sertifikasi.',
        },
      ],
    });
    expect(DEFAULT_MANDATORY_THRESHOLD).toBe(50);
  });

  it('membedakan nol vs null dan menangani semua null/kosong/desimal', () => {
    const zeroAndNull = computeWeightedScore([
      { ...baseItems()[0]!, score: 0, weight: 50 },
      { ...baseItems()[1]!, score: 80, weight: 30 },
      { ...baseItems()[2]!, score: null, weight: 20 },
    ]);
    // (0*50 + 80*30) / 80 = 30; nol tetap dihitung, null dikeluarkan.
    expect(zeroAndNull.totalScore).toBe(30);
    expect(zeroAndNull.coverage).toBe(80);
    expect(zeroAndNull.missingInfo).toHaveLength(1);

    const allNull = computeWeightedScore(
      baseItems().map((item) => ({ ...item, score: null, reason: 'tidak ada data' })),
    );
    expect(allNull).toMatchObject({
      totalScore: 0,
      coverage: 0,
      mandatoryStatus: 'unknown',
    });
    expect(allNull.missingInfo).toHaveLength(3);

    const allNullOptional = computeWeightedScore(
      baseItems().map((item) => ({ ...item, score: null, isMandatory: false })),
    );
    expect(allNullOptional).toMatchObject({
      totalScore: 0,
      coverage: 0,
      mandatoryStatus: 'all_met',
    });

    expect(computeWeightedScore([])).toEqual({
      totalScore: 0,
      coverage: 0,
      mandatoryStatus: 'all_met',
      missingInfo: [],
    });

    const allZeroWeight = computeWeightedScore([
      { ...baseItems()[0]!, weight: 0, score: 90 },
      { ...baseItems()[1]!, weight: 0, score: 50, isMandatory: false },
    ]);
    expect(allZeroWeight.totalScore).toBe(0);
    expect(allZeroWeight.coverage).toBe(0);
  });

  it('mandatory_status: not_met (di bawah ambang), unknown (null), all_met, dan ambang kustom', () => {
    const notMet = computeWeightedScore([
      { ...baseItems()[0]!, score: 49, isMandatory: true },
      { ...baseItems()[1]!, score: 80, isMandatory: false },
    ]);
    expect(notMet.mandatoryStatus).toBe('not_met');

    const notMetWinsOverUnknown = computeWeightedScore([
      { ...baseItems()[0]!, score: 40, isMandatory: true },
      { ...baseItems()[1]!, score: null, isMandatory: true },
    ]);
    expect(notMetWinsOverUnknown.mandatoryStatus).toBe('not_met');

    const unknown = computeWeightedScore([
      { ...baseItems()[0]!, score: null, isMandatory: true },
      { ...baseItems()[1]!, score: 80, isMandatory: true },
    ]);
    expect(unknown.mandatoryStatus).toBe('unknown');

    const allMet = computeWeightedScore([
      { ...baseItems()[0]!, score: 50, isMandatory: true },
      { ...baseItems()[1]!, score: 50, isMandatory: true },
    ]);
    expect(allMet.mandatoryStatus).toBe('all_met');

    const customThresholdInline = computeWeightedScore([
      { ...baseItems()[0]!, score: 70, isMandatory: true, thresholdMandatory: 75 },
    ]);
    expect(customThresholdInline.mandatoryStatus).toBe('not_met');

    const customThresholdOption = computeWeightedScore(
      [{ ...baseItems()[0]!, score: 60, isMandatory: true }],
      { thresholdMandatory: 65 },
    );
    expect(customThresholdOption.mandatoryStatus).toBe('not_met');
  });

  it('memvalidasi bobot/skor tidak valid', () => {
    for (const invalid of [
      [{ ...baseItems()[0]!, weight: -1 }],
      [{ ...baseItems()[0]!, weight: 101 }],
      [{ ...baseItems()[0]!, score: 101 }],
      [{ ...baseItems()[0]!, score: -1 }],
      [{ ...baseItems()[0]!, score: Number.NaN }],
      [{ ...baseItems()[0]!, thresholdMandatory: 101, isMandatory: true }],
    ] as ScoreInput[][]) {
      expect(() => computeWeightedScore(invalid)).toThrowError(AppError);
    }
  });

  it('buildMatchSummary deterministik berbasis hitungan backend (bukan LLM)', () => {
    const items = baseItems();
    const result = computeWeightedScore(items);
    const summary = buildMatchSummary(items, result);
    expect(summary).toBe(
      '2/3 indikator terisi (cakupan 80%). Semua 1 syarat wajib terpenuhi. 2 indikator memiliki bukti. 1 informasi belum tersedia.',
    );
    expect(buildMatchSummary(items, result)).toBe(summary);

    const notMetItems = [
      { ...baseItems()[0]!, score: 40, isMandatory: true },
      { ...baseItems()[1]!, score: 80, isMandatory: false },
      { ...baseItems()[2]!, score: null, isMandatory: false },
    ];
    const notMetResult = computeWeightedScore(notMetItems);
    expect(buildMatchSummary(notMetItems, notMetResult)).toContain('0/1 syarat wajib terpenuhi; 1 tidak terpenuhi');

    const unknownItems = [
      { ...baseItems()[0]!, score: null, isMandatory: true },
      { ...baseItems()[1]!, score: 80, isMandatory: false },
    ];
    const unknownResult = computeWeightedScore(unknownItems);
    expect(buildMatchSummary(unknownItems, unknownResult)).toContain('0/1 syarat wajib terpenuhi; 1 belum diketahui');

    const optionalItems = [{ ...baseItems()[1]!, isMandatory: false, score: 80 }];
    expect(buildMatchSummary(optionalItems, computeWeightedScore(optionalItems))).toContain(
      'Tidak ada syarat wajib.',
    );
  });

  it('computeAndPersist upsert hasil & rincian (AC-12) serta menghapus match_failures pasangan', async () => {
    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-1', 'open');
    repo.seedSeeker('seeker-1', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedFailure({ jobId: 'job-1', seekerId: 'seeker-1', attempts: 3 });

    let clock = new Date('2026-12-29T12:00:00.000Z');
    const service = createMatchingService(repo, { now: () => clock });

    const first = await service.computeAndPersist({
      jobId: 'job-1',
      seekerId: 'seeker-1',
      modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v1',
      items: baseItems(),
    });

    expect(first).toMatchObject({
      jobId: 'job-1',
      seekerId: 'seeker-1',
      totalScore: 72.5,
      coverage: 80,
      mandatoryStatus: 'all_met',
      modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v1',
      computedAt: new Date('2026-12-29T12:00:00.000Z'),
      missingInfo: [
        {
          criterion_id: 'c-3',
          description: 'Sertifikasi',
          reason: 'CV tidak menyebut sertifikasi.',
        },
      ],
    });
    expect(first.summary).toBe(
      '2/3 indikator terisi (cakupan 80%). Semua 1 syarat wajib terpenuhi. 2 indikator memiliki bukti. 1 informasi belum tersedia.',
    );
    expect(first.criteriaScores).toHaveLength(3);
    expect(first.criteriaScores.map((item) => [item.criterionId, item.score])).toEqual([
      ['c-1', 80],
      ['c-2', 60],
      ['c-3', null],
    ]);
    expect(repo.results).toHaveLength(1);
    expect(repo.failures.size).toBe(0);

    // Jalankan ulang (AC-12): baris & id sama, nilai diperbarui, rincian basi dihapus.
    clock = new Date('2026-12-29T13:00:00.000Z');
    const second = await service.computeAndPersist({
      jobId: 'job-1',
      seekerId: 'seeker-1',
      modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v2',
      items: [
        { ...baseItems()[0]!, score: 40, reason: 'Kurang sesuai', evidence: null },
        { ...baseItems()[1]!, score: 90, reason: 'Sangat sesuai', evidence: 'PT Baru' },
      ],
    });

    expect(second.id).toBe(first.id);
    expect(repo.results).toHaveLength(1);
    expect(second).toMatchObject({
      totalScore: 58.75,
      coverage: 100,
      mandatoryStatus: 'not_met',
      modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v2',
      computedAt: new Date('2026-12-29T13:00:00.000Z'),
    });
    expect(second.criteriaScores.map((item) => item.criterionId)).toEqual(['c-1', 'c-2']);
    expect(second.missingInfo).toEqual([]);

    await expect(
      service.computeAndPersist({
        jobId: 'job-1',
        seekerId: 'seeker-1',
        modelVersion: '   ',
        items: baseItems(),
      }),
    ).rejects.toBeInstanceOf(AppError);
    await expect(
      service.computeAndPersist({
        jobId: 'job-1',
        seekerId: 'seeker-1',
        modelVersion: 'v1',
        items: [],
      }),
    ).rejects.toBeInstanceOf(AppError);
  });
});
