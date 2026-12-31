import { describe, expect, it, vi } from 'vitest';
import { AppError } from '@bridge/shared';
import {
  DEFAULT_PRESELECT_N,
  DEFAULT_SIMILARITY_THRESHOLD,
  createMatchingService,
} from '@bridge/core/matching';
import { InMemoryMatchingRepository } from './helpers/in-memory-matching.js';

describe('T-MAT-03 pra-seleksi vektor 5.1.4 (FR-MAT-05)', () => {
  it('memakai default N=50 dan ambang 0.35, serta mempertahankan pelamar tanpa/di bawah ambang', async () => {
    expect(DEFAULT_PRESELECT_N).toBe(50);
    expect(DEFAULT_SIMILARITY_THRESHOLD).toBe(0.35);

    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-1', 'open');
    repo.seedJobEmbedding('job-1', [1, 0]);

    // 55 kandidat searchable dengan similarity tinggi → dibatasi default N=50.
    for (let i = 0; i < 55; i += 1) {
      const id = `seeker-${String(i).padStart(2, '0')}`;
      repo.seedSeeker(id, { isSearchable: true, hasSuccessfulCv: true });
      repo.seedSeekerEmbedding(id, [1, i * 0.01]);
    }
    // Pelamar tanpa embedding & pelamar di bawah ambang selalu dipertahankan.
    repo.seedSeeker('applicant-no-vector', {
      isSearchable: false,
      hasSuccessfulCv: false,
      appliedJobIds: ['job-1'],
    });
    repo.seedSeeker('applicant-low-sim', {
      isSearchable: false,
      hasSuccessfulCv: false,
      appliedJobIds: ['job-1'],
    });
    repo.seedSeekerEmbedding('applicant-low-sim', [0, 1]);

    const service = createMatchingService(repo);
    const result = await service.selectPairs({ trigger: 'job_published', jobId: 'job-1' });

    const selectedIds = new Set(result.pairs.map((pair) => pair.seekerId));
    expect(result.pairs).toHaveLength(52);
    expect(selectedIds.has('applicant-no-vector')).toBe(true);
    expect(selectedIds.has('applicant-low-sim')).toBe(true);
    expect(
      result.pairs.find((pair) => pair.seekerId === 'applicant-no-vector')?.isApplicant,
    ).toBe(true);
    expect(
      result.pairs.find((pair) => pair.seekerId === 'applicant-low-sim')?.isApplicant,
    ).toBe(true);
    // Non-pelamar similarity terendah (di luar 50 terdekat) terbuang.
    expect(selectedIds.has('seeker-54')).toBe(false);
  });

  it('menghormati PRESELECT_N & SIMILARITY_THRESHOLD dan membuang non-pelamar di bawah ambang', async () => {
    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-1', 'open');
    repo.seedJobEmbedding('job-1', [1, 0]);
    repo.seedSeeker('high', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('high', [1, 0]); // similarity 1
    repo.seedSeeker('medium', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('medium', [0.8, 0.6]); // similarity 0.8
    repo.seedSeeker('lower', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('lower', [0.6, 0.8]); // similarity 0.6
    repo.seedSeeker('below-threshold', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('below-threshold', [0, 1]); // similarity 0
    repo.seedSeeker('no-vector', { isSearchable: true, hasSuccessfulCv: true });

    const spy = vi.spyOn(repo, 'preselectCandidates');
    const service = createMatchingService(repo, {
      preselectN: 2,
      similarityThreshold: 0.5,
    });
    const result = await service.selectPairs({ trigger: 'hr_request', jobId: 'job-1' });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: 'job-1',
        limit: 2,
        similarityThreshold: 0.5,
        applicantSeekerIds: [],
      }),
    );
    expect(result.pairs.map((pair) => pair.seekerId)).toEqual(['high', 'medium']);
    expect(result.skippedReason).toBeUndefined();
  });

  it('cakupan job menunda dengan alasan job_embedding_not_ready bila embedding lowongan belum ada', async () => {
    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-no-embed', 'open');
    repo.seedSeeker('seeker-1', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('seeker-1', [1, 0]);
    const service = createMatchingService(repo);

    const jobScope = await service.selectPairs({
      trigger: 'job_published',
      jobId: 'job-no-embed',
    });
    expect(jobScope.pairs).toEqual([]);
    expect(jobScope.skippedReason).toBe('job_embedding_not_ready');

    const singlePair = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-no-embed',
      seekerId: 'seeker-1',
    });
    expect(singlePair.pairs).toEqual([]);
    expect(singlePair.skippedReason).toBe('job_embedding_not_ready');
  });

  it('cakupan kandidat & pasangan tunggal hanya memilih lowongan siap dan kandidat lintas ambang/pelamar', async () => {
    const repo = new InMemoryMatchingRepository();
    repo.seedJob('job-ready', 'open');
    repo.seedJobEmbedding('job-ready', [1, 0]);
    repo.seedJob('job-no-embed', 'open');

    repo.seedSeeker('searchable', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('searchable', [1, 0]);
    repo.seedSeeker('low-sim', { isSearchable: true, hasSuccessfulCv: true });
    repo.seedSeekerEmbedding('low-sim', [0, 1]);
    repo.seedSeeker('applicant', {
      isSearchable: false,
      hasSuccessfulCv: false,
      appliedJobIds: ['job-ready', 'job-no-embed'],
    });
    repo.seedSeeker('applicant-low', {
      isSearchable: false,
      hasSuccessfulCv: false,
      appliedJobIds: ['job-ready'],
    });
    repo.seedSeekerEmbedding('applicant-low', [0, 1]);

    const service = createMatchingService(repo, { similarityThreshold: 0.5 });

    const candidate = await service.selectPairs({
      trigger: 'cv_ready',
      seekerId: 'searchable',
    });
    expect(candidate.pairs).toEqual([
      { jobId: 'job-ready', seekerId: 'searchable', isApplicant: false },
    ]);

    const lowSimCandidate = await service.selectPairs({
      trigger: 'seeker_request',
      seekerId: 'low-sim',
    });
    expect(lowSimCandidate.pairs).toEqual([]);

    const applicant = await service.selectPairs({
      trigger: 'cv_ready',
      seekerId: 'applicant',
    });
    expect(applicant.pairs).toEqual([
      { jobId: 'job-ready', seekerId: 'applicant', isApplicant: true },
    ]);

    const singleApplicant = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-ready',
      seekerId: 'applicant-low',
    });
    expect(singleApplicant.pairs).toEqual([
      { jobId: 'job-ready', seekerId: 'applicant-low', isApplicant: true },
    ]);

    const singleLowSim = await service.selectPairs({
      trigger: 'application_created',
      jobId: 'job-ready',
      seekerId: 'low-sim',
    });
    expect(singleLowSim.pairs).toEqual([]);
  });

  it('memvalidasi konfigurasi N dan ambang similarity', () => {
    const repo = new InMemoryMatchingRepository();
    for (const config of [
      { preselectN: 0 },
      { preselectN: 1.5 },
      { similarityThreshold: -0.1 },
      { similarityThreshold: 1.1 },
      { similarityThreshold: Number.NaN },
    ]) {
      expect(() => createMatchingService(repo, config)).toThrowError(AppError);
    }
  });
});
