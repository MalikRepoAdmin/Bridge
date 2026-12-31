import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  createApplicationsService,
  type ApplicationNotifier,
  type ApplicationSubmittedNotification,
  type ApplicationStatusChangedNotification,
} from '@bridge/core/applications';
import type { AuditEntryInput } from '@bridge/core/audit';
import { createPrismaApplicationsRepository } from '../src/modules/applications/prisma-repository.js';
import { RecordingTaskQueue } from './helpers/in-memory-jobs.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('integrasi PostgreSQL lamaran & autofill (T-LAM-01..06)', () => {
  it('menjalankan autofill, review draft, kirim lamaran, daftar pelamar HR, dan state machine status di PostgreSQL', async () => {
    if (!databaseUrl) return;
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const employerEmail = `lam.int.emp.${suffix}@example.com`;
    const seekerEmail = `lam.int.seeker.${suffix}@example.com`;
    const createdUserIds: string[] = [];
    let createdJobId: string | null = null;
    let createdSkillId: string | null = null;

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
          name: `PT Lamaran ${suffix}`,
          verificationStatus: 'verified',
        },
      });
      const job = await prisma.job.create({
        data: {
          companyId: company.id,
          title: `Backend Engineer ${suffix}`,
          responsibilities: 'Membangun REST API',
          qualifications: 'Menguasai TypeScript',
          location: 'Jakarta',
          jobType: 'full_time',
          status: 'open',
        },
      });
      createdJobId = job.id;
      const seeker = await prisma.user.create({
        data: {
          email: seekerEmail,
          passwordHash: '$argon2id$dummy-hash',
          role: 'seeker',
          consentAt: new Date('2026-12-29T00:00:00.000Z'),
        },
      });
      createdUserIds.push(seeker.id);
      const profile = await prisma.seekerProfile.create({
        data: {
          userId: seeker.id,
          fullName: 'Budi Integrasi',
          phone: '081234567890',
          location: 'Jakarta',
          headline: 'Backend Engineer',
          preferredJobType: 'full_time',
          expectedSalary: 15_000_000,
        },
      });
      await prisma.education.create({
        data: {
          seekerId: profile.id,
          institution: 'Universitas Indonesia',
          degree: 's1',
          major: 'Teknik Informatika',
          startDate: new Date('2016-09-01'),
          endDate: new Date('2020-08-31'),
        },
      });
      const skill = await prisma.skill.create({
        data: { name: `TypeScript-${suffix}` },
      });
      createdSkillId = skill.id;
      await prisma.seekerSkill.create({
        data: { seekerId: profile.id, skillId: skill.id, level: 4, years: 3 },
      });
      const cv = await prisma.cv.create({
        data: {
          seekerId: profile.id,
          source: 'upload',
          parseStatus: 'success',
          fileUrl: `bridge/cvs/${suffix}/file`,
          parsedData: {
            education: [],
            experience: [
              {
                company_name: 'PT Teknologi',
                position: 'Backend Engineer',
                description: 'Membangun REST API Node.js',
                start_date: '2020-09-01',
                end_date: null,
              },
            ],
            skills: [{ name: 'TypeScript', level: 4, years: 3 }],
            certifications: [],
          },
        },
      });
      const heldClaim = await prisma.cvClaim.create({
        data: {
          cvId: cv.id,
          claimType: 'skill',
          claimText: 'Bersertifikat resmi GCP',
          status: 'UNVERIFIED_CLAIM',
        },
      });
      await prisma.cvClaim.create({
        data: {
          cvId: cv.id,
          claimType: 'skill',
          claimText: 'Menguasai TypeScript',
          status: 'VERIFIED_CREDENTIAL',
          verifiedAt: new Date('2026-12-20T00:00:00.000Z'),
        },
      });
      await prisma.matchResult.create({
        data: {
          jobId: job.id,
          seekerId: profile.id,
          totalScore: 82.5,
          coverage: 90,
          mandatoryStatus: 'all_met',
          summary: '1/1 indikator terisi.',
          modelVersion: 'test:model/indicator_scoring@v1',
        },
      });

      const clock = new Date('2026-12-30T10:00:00.000Z');
      const queue = new RecordingTaskQueue();
      const audits: AuditEntryInput[] = [];
      const submittedNotifications: ApplicationSubmittedNotification[] = [];
      const statusNotifications: ApplicationStatusChangedNotification[] = [];
      const notifier: ApplicationNotifier = {
        async applicationSubmitted(input) {
          submittedNotifications.push(input);
        },
        async applicationStatusChanged(input) {
          statusNotifications.push(input);
        },
      };
      const service = createApplicationsService({
        repository: createPrismaApplicationsRepository(() => prisma),
        taskQueue: queue,
        audit: {
          async record(input) {
            audits.push(input);
            return {} as never;
          },
        },
        notifier,
        signCvFile: async (fileKey) => ({
          url: `https://signed.example/${fileKey}`,
          expires_at: '2026-12-30T10:05:00.000Z',
        }),
        now: () => clock,
      });

      // T-LAM-03: minta surat lamaran async.
      const coverTask = await service.requestCoverLetter(seeker.id, job.id, {}, {
        requestId: 'req-integration',
      });
      expect(coverTask).toEqual({ task_id: 'task-1' });
      expect(queue.enqueued[0]).toMatchObject({
        name: 'draft_cover_letter',
        payload: { jobId: job.id, cvId: cv.id, seekerId: profile.id },
      });

      // T-LAM-04: autofill + klaim ditahan.
      const draft = await service.createDraft(seeker.id, job.id, { cv_id: cv.id });
      expect(draft.status).toBe('pending_review');
      expect(draft.approved_at).toBeNull();
      expect(draft.content.full_name.value).toBe('Budi Integrasi');
      expect(draft.held_claims.map((claim) => claim.id)).toEqual([heldClaim.id]);
      expect(JSON.stringify(draft.content.claims.value)).not.toContain(
        heldClaim.claimText,
      );
      expect(
        draft.diff.find((entry) => entry.field === 'claims')?.held_claim_ids,
      ).toContain(heldClaim.id);

      // Approval → edit membatalkan approval → lepas klaim → approve ulang → kirim.
      const approved = await service.updateDraft(seeker.id, draft.id, {
        status_action: 'approve',
      });
      expect(approved.status).toBe('approved');
      expect(approved.approved_at).toBe(clock.toISOString());

      const edited = await service.updateDraft(seeker.id, draft.id, {
        field_actions: [{ field: 'summary', action: 'edit', value: 'Lead Backend' }],
      });
      expect(edited.status).toBe('pending_review');
      expect(edited.approved_at).toBeNull();

      const heldSubmit = service.submitApplication(seeker.id, job.id, {
        cv_id: cv.id,
        draft_id: draft.id,
        confirmed: true,
      });
      await expect(heldSubmit).rejects.toMatchObject({ code: 'DRAFT_NOT_APPROVED' });

      await service.updateDraft(seeker.id, draft.id, { status_action: 'approve' });
      const released = await service.updateDraft(seeker.id, draft.id, {
        release_claim_ids: [heldClaim.id],
        content: { cover_letter: 'Surat integrasi' },
      });
      expect(released.status).toBe('pending_review');
      expect(released.held_claims).toEqual([]);
      expect(JSON.stringify(released.content.claims.value)).toContain('UNVERIFIED_CLAIM');

      await service.updateDraft(seeker.id, draft.id, { status_action: 'approve' });
      const application = await service.submitApplication(seeker.id, job.id, {
        cv_id: cv.id,
        draft_id: draft.id,
        confirmed: true,
      });
      expect(application).toMatchObject({
        job_id: job.id,
        seeker_id: profile.id,
        cv_id: cv.id,
        cover_letter: 'Surat integrasi',
        status: 'submitted',
      });
      expect(audits.map((entry) => entry.action)).toContain('application.submitted');
      expect(submittedNotifications).toHaveLength(1);
      expect(queue.enqueued.some((task) => task.name === 'match')).toBe(true);

      // Duplikat lamaran ditolak + unique constraint DB bekerja (AC-13).
      await expect(
        service.submitApplication(seeker.id, job.id, {
          cv_id: cv.id,
          confirmed: true,
        }),
      ).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
      await expect(
        prisma.application.create({
          data: {
            jobId: job.id,
            seekerId: profile.id,
            cvId: cv.id,
          },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });

      const historyRows = await prisma.applicationStatusHistory.findMany({
        where: { applicationId: application.id },
      });
      expect(historyRows).toHaveLength(1);
      expect(historyRows[0]).toMatchObject({ status: 'submitted', changedBy: null });

      // T-LAM-06: daftar + detail seeker dan daftar pelamar HR.
      const myList = await service.listMyApplications(seeker.id, { page: 1, limit: 20 });
      expect(myList.meta.total).toBe(1);
      expect(myList.data[0]).toMatchObject({
        id: application.id,
        status: 'submitted',
        cover_letter: 'Surat integrasi',
      });
      const detail = await service.getMyApplicationDetail(seeker.id, application.id);
      expect(detail.history).toHaveLength(1);
      expect(detail.follow_up_suggestions[0]).toContain('Pantau notifikasi');

      const applicants = await service.listJobApplicants(employer.id, job.id, {
        page: 1,
        limit: 20,
      });
      expect(applicants.meta.total).toBe(1);
      expect(applicants.data[0]).toMatchObject({
        application: { id: application.id, cover_letter: 'Surat integrasi' },
        seeker_summary: { full_name: 'Budi Integrasi' },
        match_result: { total_score: 82.5, coverage: 90, mandatory_status: 'all_met' },
        cv_signed_url: `https://signed.example/bridge/cvs/${suffix}/file`,
      });
      expect(applicants.data[0]!.claims.map((claim) => claim.id)).toContain(heldClaim.id);

      // T-LAM-05: state machine + riwayat + audit + notifikasi.
      const auditBefore = audits.length;
      const screening = await service.updateApplicationStatus(
        employer.id,
        application.id,
        { status: 'screening', note: 'Lolos berkas' },
        { requestId: 'req-status-1' },
      );
      expect(screening.status).toBe('screening');
      expect(screening.history).toHaveLength(2);
      expect(screening.history[1]).toMatchObject({
        status: 'screening',
        changed_by: employer.id,
        note: 'Lolos berkas',
      });
      expect(audits).toHaveLength(auditBefore + 1);
      expect(audits.at(-1)).toMatchObject({
        action: 'application.status_changed',
        entity: 'applications',
        entityId: application.id,
        metadata: { status_from: 'submitted', status_to: 'screening' },
      });
      expect(statusNotifications).toHaveLength(1);
      expect(statusNotifications[0]).toMatchObject({
        previousStatus: 'submitted',
        newStatus: 'screening',
        note: 'Lolos berkas',
        recipientEmail: seekerEmail,
      });

      const interview = await service.updateApplicationStatus(
        employer.id,
        application.id,
        { status: 'interview' },
      );
      expect(interview.status).toBe('interview');
      expect(interview.history).toHaveLength(3);

      await expect(
        service.updateApplicationStatus(employer.id, application.id, {
          status: 'submitted',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION', status: 422 });
      const accepted = await service.updateApplicationStatus(
        employer.id,
        application.id,
        { status: 'accepted' },
      );
      expect(accepted.status).toBe('accepted');
      await expect(
        service.updateApplicationStatus(employer.id, application.id, {
          status: 'rejected',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });

      const persistedHistory = await prisma.applicationStatusHistory.count({
        where: { applicationId: application.id },
      });
      expect(persistedHistory).toBe(4);
      const persistedDraft = await prisma.applicationDraft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      expect(persistedDraft.status).toBe('approved');
      expect(persistedDraft.approvedAt).not.toBeNull();
    } finally {
      if (createdJobId) {
        await prisma.applicationDraft
          .deleteMany({ where: { jobId: createdJobId } })
          .catch(() => undefined);
        await prisma.application
          .deleteMany({ where: { jobId: createdJobId } })
          .catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
      }
      if (createdSkillId) {
        await prisma.skill.deleteMany({ where: { id: createdSkillId } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  }, 30_000);
});
