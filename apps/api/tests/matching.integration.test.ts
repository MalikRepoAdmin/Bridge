import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  createMatchingService,
  type MatchPair,
} from '@bridge/core/matching';
import { createPrismaMatchingRepository } from '../src/modules/matching/prisma-repository.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

function sortPairs(pairs: readonly MatchPair[]): MatchPair[] {
  return [...pairs].sort(
    (a, b) => a.jobId.localeCompare(b.jobId) || a.seekerId.localeCompare(b.seekerId),
  );
}

function embeddingLiteral(primaryIndex = 0): string {
  const values = new Array<number>(1536).fill(0);
  values[primaryIndex] = 1;
  return `[${values.join(',')}]`;
}

describe.skipIf(!databaseUrl)('T-MAT-02 & T-MAT-06 integrasi PostgreSQL matching', () => {
  it('seleksi 5.1 (open + kandidat berhak) dan upsert skor 5.3 + rincian berjalan di PostgreSQL', async () => {
    if (!databaseUrl) return;

    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const employerEmail = `matching.int.emp.${suffix}@example.com`;
    const seekerEmails = {
      applicantOnly: `matching.int.applicant.${suffix}@example.com`,
      searchableSuccess: `matching.int.searchable.${suffix}@example.com`,
      searchableLow: `matching.int.low.${suffix}@example.com`,
      searchablePending: `matching.int.pending.${suffix}@example.com`,
      privateSuccess: `matching.int.private.${suffix}@example.com`,
      applicantSearchable: `matching.int.both.${suffix}@example.com`,
    };
    const createdUserIds: string[] = [];
    const createdCompanyIds: string[] = [];

    try {
      const employer = await prisma.user.create({
        data: {
          email: employerEmail,
          passwordHash: '$argon2id$dummy-hash',
          role: 'employer',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });
      createdUserIds.push(employer.id);
      const company = await prisma.company.create({
        data: {
          ownerUserId: employer.id,
          name: `PT Matching Integrasi ${suffix}`,
          verificationStatus: 'verified',
        },
      });
      createdCompanyIds.push(company.id);

      const jobOpen = await prisma.job.create({
        data: {
          companyId: company.id,
          title: `Backend Engineer ${suffix}`,
          jobType: 'full_time',
          status: 'open',
        },
      });
      const jobDraft = await prisma.job.create({
        data: {
          companyId: company.id,
          title: `Draft Engineer ${suffix}`,
          jobType: 'full_time',
          status: 'draft',
        },
      });
      const jobClosed = await prisma.job.create({
        data: {
          companyId: company.id,
          title: `Closed Engineer ${suffix}`,
          jobType: 'full_time',
          status: 'closed',
        },
      });
      const jobNoEmbedding = await prisma.job.create({
        data: {
          companyId: company.id,
          title: `Pending Embedding ${suffix}`,
          jobType: 'full_time',
          status: 'open',
        },
      });

      async function createSeeker(email: string, isSearchable: boolean) {
        const user = await prisma.user.create({
          data: {
            email,
            passwordHash: '$argon2id$dummy-hash',
            role: 'seeker',
            consentAt: new Date('2026-12-29T00:00:00.000Z'),
          },
        });
        createdUserIds.push(user.id);
        const profile = await prisma.seekerProfile.create({
          data: {
            userId: user.id,
            fullName: `Kandidat ${suffix}`,
            isSearchable,
          },
        });
        return { user, profile };
      }

      const applicantOnly = await createSeeker(seekerEmails.applicantOnly, false);
      const searchableSuccess = await createSeeker(seekerEmails.searchableSuccess, true);
      const searchableLow = await createSeeker(seekerEmails.searchableLow, true);
      const searchablePending = await createSeeker(seekerEmails.searchablePending, true);
      const privateSuccess = await createSeeker(seekerEmails.privateSuccess, false);
      const applicantSearchable = await createSeeker(seekerEmails.applicantSearchable, true);

      const cvApplicantPending = await prisma.cv.create({
        data: {
          seekerId: applicantOnly.profile.id,
          source: 'upload',
          parseStatus: 'pending',
        },
      });
      const cvSearchableSuccess = await prisma.cv.create({
        data: {
          seekerId: searchableSuccess.profile.id,
          source: 'upload',
          parseStatus: 'success',
        },
      });
      const cvSearchableLow = await prisma.cv.create({
        data: {
          seekerId: searchableLow.profile.id,
          source: 'upload',
          parseStatus: 'success',
        },
      });
      await prisma.cv.create({
        data: {
          seekerId: searchablePending.profile.id,
          source: 'upload',
          parseStatus: 'pending',
        },
      });
      await prisma.cv.create({
        data: {
          seekerId: privateSuccess.profile.id,
          source: 'upload',
          parseStatus: 'success',
        },
      });
      const cvApplicantSearchable = await prisma.cv.create({
        data: {
          seekerId: applicantSearchable.profile.id,
          source: 'upload',
          parseStatus: 'success',
        },
      });

      await prisma.application.create({
        data: {
          jobId: jobOpen.id,
          seekerId: applicantOnly.profile.id,
          cvId: cvApplicantPending.id,
        },
      });
      await prisma.application.create({
        data: {
          jobId: jobOpen.id,
          seekerId: applicantSearchable.profile.id,
          cvId: cvApplicantSearchable.id,
        },
      });

      // Seed embedding job & CV: job [1,0,...], searchableSuccess sama arah,
      // searchableLow ortogonal (di bawah ambang), applicantSearchable di bawah
      // ambang tetapi tetap dipertahankan sebagai pelamar.
      const jobVector = embeddingLiteral(0);
      const orthogonalVector = embeddingLiteral(1);
      await prisma.$executeRaw`
        UPDATE "jobs"
        SET "embedding" = CAST(${jobVector} AS vector),
            "embedding_model_version" = 'test-embed-v1'
        WHERE "id" = CAST(${jobOpen.id} AS uuid)
      `;
      await prisma.$executeRaw`
        UPDATE "cvs"
        SET "embedding" = CAST(${jobVector} AS vector),
            "embedding_model_version" = 'test-embed-v1'
        WHERE "id" = CAST(${cvSearchableSuccess.id} AS uuid)
      `;
      await prisma.$executeRaw`
        UPDATE "cvs"
        SET "embedding" = CAST(${orthogonalVector} AS vector),
            "embedding_model_version" = 'test-embed-v1'
        WHERE "id" = CAST(${cvSearchableLow.id} AS uuid)
      `;
      await prisma.$executeRaw`
        UPDATE "cvs"
        SET "embedding" = CAST(${orthogonalVector} AS vector),
            "embedding_model_version" = 'test-embed-v1'
        WHERE "id" = CAST(${cvApplicantSearchable.id} AS uuid)
      `;

      const repository = createPrismaMatchingRepository(() => prisma);
      let clock = new Date('2026-12-29T12:00:00.000Z');
      const service = createMatchingService(repository, { now: () => clock });

      // ---------- T-MAT-02: seleksi 5.1 ----------
      const published = await service.selectPairs({
        trigger: 'job_published',
        jobId: jobOpen.id,
      });
      const expectedPublished = sortPairs([
        { jobId: jobOpen.id, seekerId: applicantOnly.profile.id, isApplicant: true },
        { jobId: jobOpen.id, seekerId: applicantSearchable.profile.id, isApplicant: true },
        { jobId: jobOpen.id, seekerId: searchableSuccess.profile.id, isApplicant: false },
      ]);
      expect(published.pairs).toEqual(expectedPublished);
      const publishedSeekerIds = published.pairs.map((pair) => pair.seekerId);
      expect(publishedSeekerIds).not.toContain(searchableLow.profile.id);
      expect(publishedSeekerIds).not.toContain(searchablePending.profile.id);
      expect(publishedSeekerIds).not.toContain(privateSuccess.profile.id);

      // Bila embedding lowongan belum siap, scope job menunda (FR-MAT-05).
      const notReady = await service.selectPairs({
        trigger: 'job_published',
        jobId: jobNoEmbedding.id,
      });
      expect(notReady.pairs).toEqual([]);
      expect(notReady.skippedReason).toBe('job_embedding_not_ready');

      // Lowongan draf/closed tidak dinilai (FR-MAT-03).
      expect(
        (await service.selectPairs({ trigger: 'job_published', jobId: jobDraft.id })).pairs,
      ).toEqual([]);
      expect(
        (await service.selectPairs({ trigger: 'hr_request', jobId: jobClosed.id })).pairs,
      ).toEqual([]);

      // cv_ready/seeker_request: kandidat searchable + CV success × semua lowongan open.
      const cvReady = await service.selectPairs({
        trigger: 'cv_ready',
        seekerId: searchableSuccess.profile.id,
      });
      expect(cvReady.pairs).toEqual([
        { jobId: jobOpen.id, seekerId: searchableSuccess.profile.id, isApplicant: false },
      ]);
      const seekerRequest = await service.selectPairs({
        trigger: 'seeker_request',
        seekerId: applicantOnly.profile.id,
      });
      expect(seekerRequest.pairs).toEqual([
        { jobId: jobOpen.id, seekerId: applicantOnly.profile.id, isApplicant: true },
      ]);

      // application_created: hanya pasangan pelamar–lowongan.
      const pairResult = await service.selectPairs({
        trigger: 'application_created',
        jobId: jobOpen.id,
        seekerId: applicantOnly.profile.id,
      });
      expect(pairResult.pairs).toEqual([
        { jobId: jobOpen.id, seekerId: applicantOnly.profile.id, isApplicant: true },
      ]);

      // ---------- T-MAT-06: compute + upsert hasil & rincian ----------
      const criterion1 = await prisma.jobCriterion.create({
        data: {
          jobId: jobOpen.id,
          type: 'skill',
          description: 'Menguasai Node.js',
          weight: 50,
          isMandatory: true,
        },
      });
      const criterion2 = await prisma.jobCriterion.create({
        data: {
          jobId: jobOpen.id,
          type: 'experience',
          description: 'Pengalaman backend 3 tahun',
          weight: 30,
          isMandatory: false,
        },
      });
      const criterion3 = await prisma.jobCriterion.create({
        data: {
          jobId: jobOpen.id,
          type: 'certification',
          description: 'Sertifikasi cloud',
          weight: 20,
          isMandatory: false,
        },
      });

      await prisma.matchFailure.create({
        data: {
          jobId: jobOpen.id,
          seekerId: searchableSuccess.profile.id,
          errorCode: 'AI_OUTPUT_INVALID',
          errorMsg: 'Gagal sebelumnya.',
          attempts: 2,
        },
      });

      const first = await service.computeAndPersist({
        jobId: jobOpen.id,
        seekerId: searchableSuccess.profile.id,
        modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v1',
        items: [
          {
            criterionId: criterion1.id,
            description: criterion1.description,
            weight: 50,
            isMandatory: true,
            score: 80,
            reason: 'Menguasai Node.js',
            evidence: 'Backend Engineer 3 tahun',
          },
          {
            criterionId: criterion2.id,
            description: criterion2.description,
            weight: 30,
            isMandatory: false,
            score: 60,
            reason: 'Pengalaman relevan',
            evidence: 'PT Maju 2022-2025',
          },
          {
            criterionId: criterion3.id,
            description: criterion3.description,
            weight: 20,
            isMandatory: false,
            score: null,
            reason: 'CV tidak menyebut sertifikasi.',
            evidence: null,
          },
        ],
      });

      expect(first).toMatchObject({
        jobId: jobOpen.id,
        seekerId: searchableSuccess.profile.id,
        totalScore: 72.5,
        coverage: 80,
        mandatoryStatus: 'all_met',
        modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v1',
      });
      expect(first.missingInfo).toEqual([
        {
          criterion_id: criterion3.id,
          description: criterion3.description,
          reason: 'CV tidak menyebut sertifikasi.',
        },
      ]);
      expect(first.criteriaScores).toHaveLength(3);
      expect(
        await prisma.matchFailure.count({
          where: { jobId: jobOpen.id, seekerId: searchableSuccess.profile.id },
        }),
      ).toBe(0);

      // AC-12: jalankan ulang → baris sama diperbarui, tidak ada duplikat.
      clock = new Date('2026-12-29T13:00:00.000Z');
      const second = await service.computeAndPersist({
        jobId: jobOpen.id,
        seekerId: searchableSuccess.profile.id,
        modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v2',
        items: [
          {
            criterionId: criterion1.id,
            description: criterion1.description,
            weight: 50,
            isMandatory: true,
            score: 40,
            reason: 'Kurang sesuai',
            evidence: null,
          },
          {
            criterionId: criterion2.id,
            description: criterion2.description,
            weight: 30,
            isMandatory: false,
            score: 90,
            reason: 'Sangat sesuai',
            evidence: 'PT Baru',
          },
          {
            criterionId: criterion3.id,
            description: criterion3.description,
            weight: 20,
            isMandatory: false,
            score: 0,
            reason: 'Tidak punya sertifikasi',
            evidence: null,
          },
        ],
      });

      expect(second.id).toBe(first.id);
      expect(second).toMatchObject({
        totalScore: 47,
        coverage: 100,
        mandatoryStatus: 'not_met',
        modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v2',
      });
      expect(second.missingInfo).toEqual([]);
      expect(
        await prisma.matchResult.count({
          where: { jobId: jobOpen.id, seekerId: searchableSuccess.profile.id },
        }),
      ).toBe(1);
      expect(await prisma.matchCriterionScore.count({ where: { matchResultId: first.id } })).toBe(3);

      // Rincian indikator yang tidak lagi ada dihapus saat re-match.
      const third = await service.computeAndPersist({
        jobId: jobOpen.id,
        seekerId: searchableSuccess.profile.id,
        modelVersion: 'gemini:gemini-4-hydrogen/indicator_scoring@v2',
        items: [
          {
            criterionId: criterion1.id,
            description: criterion1.description,
            weight: 50,
            isMandatory: true,
            score: 40,
            reason: 'Kurang sesuai',
            evidence: null,
          },
          {
            criterionId: criterion2.id,
            description: criterion2.description,
            weight: 30,
            isMandatory: false,
            score: 90,
            reason: 'Sangat sesuai',
            evidence: 'PT Baru',
          },
        ],
      });
      expect(third.id).toBe(first.id);
      expect(third.criteriaScores.map((item) => item.criterionId).sort()).toEqual(
        [criterion1.id, criterion2.id].sort(),
      );
      expect(await prisma.matchCriterionScore.count({ where: { matchResultId: first.id } })).toBe(2);
      expect(cvSearchableSuccess.seekerId).toBe(searchableSuccess.profile.id);
    } finally {
      if (createdCompanyIds.length > 0) {
        await prisma.company
          .deleteMany({ where: { id: { in: createdCompanyIds } } })
          .catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await prisma.user
          .deleteMany({ where: { id: { in: createdUserIds } } })
          .catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });
});
