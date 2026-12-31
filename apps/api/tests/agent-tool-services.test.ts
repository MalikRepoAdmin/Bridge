import { describe, expect, it, vi } from 'vitest';
import { AppError } from '@bridge/shared';
import { createAgentToolServices } from '../src/modules/agent/tool-services.js';

const UUID_JOB = '11111111-1111-4111-8111-111111111111';
const UUID_CV = '22222222-2222-4222-8222-222222222222';
const UUID_CLAIM = '33333333-3333-4333-8333-333333333333';

function buildServices(overrides: {
  cv?: Record<string, unknown>;
  job?: Record<string, unknown>;
  evidenceStatus?: string;
} = {}) {
  const profilesService = {
    getSeekerProfile: vi.fn(async () => ({
      id: 'profile-1',
      user_id: 'user-1',
      full_name: 'Budi Santoso',
      phone: '08123456789',
      location: 'Jakarta',
      preferred_job_type: 'full_time',
      expected_salary: 15_000_000,
      headline: 'Backend Engineer',
      is_searchable: true,
      created_at: '2026-12-30T10:00:00.000Z',
    })),
    listEducations: vi.fn(async () => ({ data: [] })),
    listExperiences: vi.fn(async () => ({ data: [] })),
    listCertifications: vi.fn(async () => ({ data: [] })),
    listMySkills: vi.fn(async () => ({
      data: [
        {
          seeker_id: 'seeker-1',
          skill_id: 'skill-ts',
          name: 'TypeScript',
          level: 2,
          years: 2,
        },
      ],
    })),
  };

  const cvService = {
    getMyCv: vi.fn(async () => ({
      id: UUID_CV,
      seeker_id: 'seeker-1',
      source: 'upload',
      parse_status: 'success',
      parsed_data: { skills: [{ name: 'TypeScript', level: 3, years: 2 }] },
      embedding_model_version: null,
      created_at: '2026-12-30T10:00:00.000Z',
      deleted_at: null,
      ...(overrides.cv ?? {}),
    })),
  };

  const jobsService = {
    getPublicJob: vi.fn(async () => ({
      id: UUID_JOB,
      company_id: 'company-1',
      title: 'Backend Engineer',
      responsibilities: 'Membangun API',
      qualifications: 'TypeScript',
      location: 'Jakarta',
      is_remote: false,
      job_type: 'full_time',
      salary_min: 10_000_000,
      salary_max: 15_000_000,
      status: 'open',
      published_at: '2026-12-30T09:00:00.000Z',
      skills: [
        { skill_id: 'skill-ts', name: 'TypeScript', is_required: true, min_level: 4 },
        { skill_id: 'skill-docker', name: 'Docker', is_required: false, min_level: null },
      ],
      criteria: [],
      created_at: '2026-12-30T09:00:00.000Z',
      updated_at: '2026-12-30T09:00:00.000Z',
      ...(overrides.job ?? {}),
    })),
    searchPublicJobs: vi.fn(async () => ({
      data: [],
      meta: { page: 1, limit: 10, total: 0 },
    })),
  };

  const applicationsService = {
    requestCoverLetter: vi.fn(async () => ({ task_id: 'task-cl-1' })),
    createDraft: vi.fn(async () => ({
      id: 'draft-1',
      job_id: UUID_JOB,
      seeker_id: 'seeker-1',
      cv_id: UUID_CV,
      content: {},
      diff: [],
      held_claims: [],
      status: 'pending_review',
      created_at: '2026-12-30T10:00:00.000Z',
      approved_at: null,
    })),
    listMyApplications: vi.fn(async () => ({
      data: [],
      meta: { page: 1, limit: 20, total: 0 },
    })),
  };

  const claimsService = {
    createEvidenceRequest: vi.fn(async () => ({
      id: 'ev-1',
      claim_id: UUID_CLAIM,
      reference_name: 'Andi',
      reference_email: 'andi@example.com',
      message: 'Mohon konfirmasi',
      status: 'draft',
      expires_at: null,
      sent_at: null,
      responded_at: null,
      response: null,
    })),
    getEvidenceRequestForOwner: vi.fn(async () => ({
      id: 'ev-1',
      claim_id: UUID_CLAIM,
      reference_name: 'Andi',
      reference_email: 'andi@example.com',
      message: null,
      status: overrides.evidenceStatus ?? 'draft',
      expires_at: null,
      sent_at: null,
      responded_at: null,
      response: null,
    })),
  };

  const matchingRankingService = {
    getMyRecommendations: vi.fn(async () => ({
      data: [
        {
          job: { id: UUID_JOB },
          total_score: 82.5,
          coverage: 100,
          mandatory_status: 'all_met',
          summary: 'Relevan',
          computed_at: '2026-12-30T09:00:00.000Z',
          ai_disclaimer: 'Penilaian AI dapat keliru.',
        },
      ],
      meta: { page: 1, limit: 100, total: 1 },
    })),
  };

  const services = createAgentToolServices({
    profilesService: profilesService as never,
    cvService: cvService as never,
    jobsService: jobsService as never,
    applicationsService: applicationsService as never,
    claimsService: claimsService as never,
    matchingRankingService: matchingRankingService as never,
  });
  return {
    services,
    profilesService,
    cvService,
    jobsService,
    applicationsService,
    claimsService,
    matchingRankingService,
  };
}

describe('adapter AgentToolServices (T-AGT-04)', () => {
  it('getMyProfile mengembalikan profil ringkas tanpa nomor telepon', async () => {
    const { services } = buildServices();
    const result = await services.getMyProfile('user-1');
    expect(result).toMatchObject({
      profile: { full_name: 'Budi Santoso', headline: 'Backend Engineer' },
    });
    expect(JSON.stringify(result)).not.toContain('08123456789');
  });

  it('getSkillGap deterministik dari skill profil vs skill lowongan', async () => {
    const { services, jobsService, profilesService } = buildServices();
    const result = await services.getSkillGap('user-1', { job_id: UUID_JOB });
    expect(jobsService.getPublicJob).toHaveBeenCalledWith(UUID_JOB);
    expect(profilesService.listMySkills).toHaveBeenCalledWith('user-1');
    expect(result).toMatchObject({
      job_id: UUID_JOB,
      summary: { total_required: 1, missing_required: 1, matched: 0 },
    });
    const gaps = result.gaps as Array<{ skill_id: string; gap_type: string }>;
    expect(gaps.map((gap) => [gap.skill_id, gap.gap_type])).toEqual([
      ['skill-ts', 'level_below_min'],
      ['skill-docker', 'missing'],
    ]);
  });

  it('draft tools tidak mengirim lamaran/email dan meneruskan parameter dengan benar', async () => {
    const { services, applicationsService, claimsService } = buildServices();
    const cl = await services.createCoverLetterDraft(
      'user-1',
      { job_id: UUID_JOB, cv_id: UUID_CV },
      { requestId: 'req-1', role: 'seeker' },
    );
    expect(cl).toMatchObject({ task_id: 'task-cl-1', status: 'queued' });
    expect(applicationsService.requestCoverLetter).toHaveBeenCalledWith(
      'user-1',
      UUID_JOB,
      { cv_id: UUID_CV },
      { requestId: 'req-1', role: 'seeker' },
    );

    const draft = await services.createApplicationDraft('user-1', {
      job_id: UUID_JOB,
      cv_id: UUID_CV,
    });
    expect(draft).toMatchObject({ id: 'draft-1', status: 'pending_review' });

    const evidence = await services.createEvidenceRequestDraft('user-1', {
      claim_id: UUID_CLAIM,
      reference_name: 'Andi',
      reference_email: 'andi@example.com',
      message: 'Mohon konfirmasi',
    });
    expect(evidence).toMatchObject({ id: 'ev-1', status: 'draft' });
    expect(claimsService.createEvidenceRequest).toHaveBeenCalledWith(
      'user-1',
      UUID_CLAIM,
      {
        reference_name: 'Andi',
        reference_email: 'andi@example.com',
        message: 'Mohon konfirmasi',
      },
    );
  });

  it('getMatchSummary memakai rekomendasi matching milik pengguna', async () => {
    const { services } = buildServices();
    const found = await services.getMatchSummary('user-1', { job_id: UUID_JOB });
    expect(found).toMatchObject({
      job_id: UUID_JOB,
      available: true,
      total_score: 82.5,
      mandatory_status: 'all_met',
    });
    const missing = await services.getMatchSummary('user-1', {
      job_id: '44444444-4444-4444-8444-444444444444',
    });
    expect(missing).toMatchObject({ available: false });
  });

  it('otorisasi aksi sensitif memvalidasi kepemilikan CV/status evidence', async () => {
    const ok = buildServices();
    await expect(
      ok.services.authorizeSendApplication('user-1', {
        job_id: UUID_JOB,
        cv_id: UUID_CV,
      }),
    ).resolves.toBeUndefined();
    await expect(
      ok.services.authorizeSendEvidenceRequest('user-1', {
        evidence_request_id: 'ev-1',
      }),
    ).resolves.toBeUndefined();

    const badCv = buildServices({ cv: { parse_status: 'pending' } });
    await expect(
      badCv.services.authorizeSendApplication('user-1', {
        job_id: UUID_JOB,
        cv_id: UUID_CV,
      }),
    ).rejects.toBeInstanceOf(AppError);

    const closedJob = buildServices({ job: { status: 'closed' } });
    await expect(
      closedJob.services.authorizeSendApplication('user-1', {
        job_id: UUID_JOB,
        cv_id: UUID_CV,
      }),
    ).rejects.toBeInstanceOf(AppError);

    const sentEvidence = buildServices({ evidenceStatus: 'sent' });
    await expect(
      sentEvidence.services.authorizeSendEvidenceRequest('user-1', {
        evidence_request_id: 'ev-1',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
  });
});
