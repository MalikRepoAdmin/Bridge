import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { hashPassword } from '@bridge/auth';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  createNotificationService,
  createPrismaNotificationRepository,
  type EmailProvider,
  type OutgoingEmail,
} from '@bridge/notifications';
import { createApp } from '../src/app.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../src/modules/auth/cookies.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function setCookiesFrom(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

function findCookie(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) throw new Error(`Cookie ${name} tidak ditemukan`);
  return cookieValue(found);
}

interface AuthCookies {
  access: string;
  csrf: string;
  authedCookie: string;
}

describe.skipIf(!databaseUrl)('T-PRF-02..05 integrasi PostgreSQL profil, skill, visibilitas & verifikasi', () => {
  const suffix = randomUUID().slice(0, 8);
  const emails = {
    seeker1: `prf.seeker1.${suffix}@example.com`,
    seeker2: `prf.seeker2.${suffix}@example.com`,
    employer1: `prf.employer1.${suffix}@example.com`,
    employer2: `prf.employer2.${suffix}@example.com`,
    admin: `prf.admin.${suffix}@example.com`,
  };
  const password = 'Rahasia123';
  const createdSkillIds: string[] = [];
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    const users = await prisma.user.findMany({
      where: { email: { in: Object.values(emails) } },
      select: { id: true, seekerProfile: { select: { id: true } } },
    });
    const userIds = users.map((user) => user.id);
    const seekerIds = users
      .map((user) => user.seekerProfile?.id)
      .filter((id): id is string => Boolean(id));

    const applicationOr = [
      ...(seekerIds.length > 0 ? [{ seekerId: { in: seekerIds } }] : []),
      ...(userIds.length > 0
        ? [{ job: { company: { ownerUserId: { in: userIds } } } }]
        : []),
    ];
    if (applicationOr.length > 0) {
      await prisma.application.deleteMany({ where: { OR: applicationOr } }).catch(() => undefined);
    }
    if (userIds.length > 0) {
      await prisma.user
        .deleteMany({ where: { email: { in: Object.values(emails) } } })
        .catch(() => undefined);
    }
    if (createdSkillIds.length > 0) {
      await prisma.skill
        .deleteMany({ where: { id: { in: createdSkillIds } } })
        .catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it('alur lengkap profil, katalog skill, visibilitas + audit, verifikasi perusahaan + notifikasi, dan akses HR', async () => {
    if (!databaseUrl) return;

    prisma = createDatabaseClient({ connectionString: databaseUrl });
    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      FRONTEND_URL: 'https://app.bridge.id',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });

    const emailCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        emailCalls.push(message);
        return { providerMessageId: `<brevo-int-${emailCalls.length}@local>` };
      },
    };
    const notificationService = createNotificationService({
      provider,
      repository: createPrismaNotificationRepository(prisma),
    });
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      notificationService,
    });

    // Admin tidak dapat registrasi publik: dibuat langsung di DB (FR-AUT-12).
    await prisma.user.create({
      data: {
        email: emails.admin,
        passwordHash: await hashPassword(password),
        role: 'admin',
        consentAt: new Date(),
      },
    });

    // ---------- Registrasi membuat profil kosong (TRD-01 §5.1) ----------
    const registered: Record<keyof typeof emails, string> = {} as Record<
      keyof typeof emails,
      string
    >;
    for (const key of ['seeker1', 'seeker2', 'employer1', 'employer2'] as const) {
      const role = key.startsWith('seeker') ? 'seeker' : 'employer';
      const res = await request(app).post('/api/v1/auth/register').send({
        email: emails[key],
        password,
        role,
        consent: true,
      });
      expect(res.status).toBe(201);
      registered[key] = res.body.user.id as string;
    }
    registered.admin = (
      await prisma.user.findUniqueOrThrow({ where: { email: emails.admin } })
    ).id;

    const profile1Row = await prisma.seekerProfile.findUniqueOrThrow({
      where: { userId: registered.seeker1 },
    });
    const profile2Row = await prisma.seekerProfile.findUniqueOrThrow({
      where: { userId: registered.seeker2 },
    });
    const company1Row = await prisma.company.findUniqueOrThrow({
      where: { ownerUserId: registered.employer1 },
    });
    const company2Row = await prisma.company.findUniqueOrThrow({
      where: { ownerUserId: registered.employer2 },
    });
    expect(profile1Row.fullName).toBe('');
    expect(profile1Row.isSearchable).toBe(false);
    expect(company1Row.name).toBe('');
    expect(company1Row.verificationStatus).toBe('pending');

    expect(emailCalls.filter((email) => email.template === 'registration_confirmation')).toHaveLength(4);

    const login = async (email: string): Promise<AuthCookies> => {
      const res = await request(app).post('/api/v1/auth/login').send({ email, password });
      expect(res.status).toBe(200);
      const cookies = setCookiesFrom(res);
      const rawAccess = findCookie(cookies, ACCESS_COOKIE);
      const csrf = findCookie(cookies, CSRF_COOKIE);
      return {
        access: `${ACCESS_COOKIE}=${rawAccess}`,
        csrf,
        authedCookie: `${ACCESS_COOKIE}=${rawAccess}; ${CSRF_COOKIE}=${csrf}`,
      };
    };
    const seeker1 = await login(emails.seeker1);
    const seeker2 = await login(emails.seeker2);
    const employer1 = await login(emails.employer1);
    const employer2 = await login(emails.employer2);
    const admin = await login(emails.admin);

    // ---------- T-PRF-02: Profil & riwayat ----------
    const getProfile = await request(app)
      .get('/api/v1/me/profile')
      .set('Cookie', seeker1.access);
    expect(getProfile.status).toBe(200);
    expect(getProfile.body).toMatchObject({
      id: profile1Row.id,
      user_id: registered.seeker1,
      full_name: '',
      is_searchable: false,
    });

    const updateProfile = await request(app)
      .put('/api/v1/me/profile')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        full_name: 'Siti Aminah',
        phone: '081298765432',
        location: 'Jakarta Selatan',
        preferred_job_type: 'full_time',
        expected_salary: 15000000,
        headline: 'Fullstack Engineer',
      });
    expect(updateProfile.status).toBe(200);
    expect(updateProfile.body).toMatchObject({
      id: profile1Row.id,
      full_name: 'Siti Aminah',
      phone: '081298765432',
      preferred_job_type: 'full_time',
      expected_salary: 15000000,
      is_searchable: false,
    });
    const dbProfile = await prisma.seekerProfile.findUniqueOrThrow({
      where: { id: profile1Row.id },
    });
    expect(dbProfile).toMatchObject({
      fullName: 'Siti Aminah',
      preferredJobType: 'full_time',
      expectedSalary: 15000000,
      isSearchable: false,
    });

    const education = await request(app)
      .post('/api/v1/me/educations')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        institution: 'Universitas Indonesia',
        degree: 's1',
        major: 'Teknik Informatika',
        start_date: '2018-08-01',
        end_date: '2022-08-01',
      });
    expect(education.status).toBe(201);
    const educationId = education.body.id as string;
    const dbEducation = await prisma.education.findUniqueOrThrow({ where: { id: educationId } });
    expect(dbEducation).toMatchObject({
      seekerId: profile1Row.id,
      degree: 's1',
      institution: 'Universitas Indonesia',
    });
    expect(dbEducation.startDate?.toISOString().slice(0, 10)).toBe('2018-08-01');
    expect(dbEducation.endDate?.toISOString().slice(0, 10)).toBe('2022-08-01');

    const invalidEducation = await request(app)
      .post('/api/v1/me/educations')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        institution: 'Universitas X',
        degree: 's1',
        start_date: '2023-01-01',
        end_date: '2022-01-01',
      });
    expect(invalidEducation.status).toBe(422);

    const crossEducation = await request(app)
      .put(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', seeker2.authedCookie)
      .set('X-CSRF-Token', seeker2.csrf)
      .send({ institution: 'Diambil Alih', degree: 's2' });
    expect(crossEducation.status).toBe(403);

    const updatedEducation = await request(app)
      .put(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        institution: 'Universitas Indonesia Salemba',
        degree: 's1',
        major: 'Ilmu Komputer',
        start_date: '2018-08-01',
        end_date: null,
      });
    expect(updatedEducation.status).toBe(200);
    expect(updatedEducation.body).toMatchObject({
      institution: 'Universitas Indonesia Salemba',
      end_date: null,
    });

    const educationList = await request(app)
      .get('/api/v1/me/educations')
      .set('Cookie', seeker1.access);
    expect(educationList.body.data).toHaveLength(1);
    expect((await request(app).get('/api/v1/me/educations').set('Cookie', seeker2.access)).body.data).toEqual([]);

    const deletedEducation = await request(app)
      .delete(`/api/v1/me/educations/${educationId}`)
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf);
    expect(deletedEducation.status).toBe(204);
    expect(await prisma.education.findUnique({ where: { id: educationId } })).toBeNull();

    const experience = await request(app)
      .post('/api/v1/me/experiences')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        company_name: 'PT Maju Jaya',
        position: 'Software Engineer',
        description: 'Mengembangkan layanan backend',
        start_date: '2022-09-01',
      });
    expect(experience.status).toBe(201);
    expect(experience.body.end_date).toBeNull();
    const experienceId = experience.body.id as string;
    const experienceRow = await prisma.experience.findUniqueOrThrow({ where: { id: experienceId } });
    expect(experienceRow.endDate).toBeNull();
    expect(experienceRow.startDate.toISOString().slice(0, 10)).toBe('2022-09-01');
    await request(app)
      .delete(`/api/v1/me/experiences/${experienceId}`)
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .expect(204);

    const certification = await request(app)
      .post('/api/v1/me/certifications')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        name: 'AWS Certified Developer',
        issuer: 'Amazon Web Services',
        issued_date: '2024-01-01',
        expiry_date: '2027-01-01',
      });
    expect(certification.status).toBe(201);
    const certificationId = certification.body.id as string;
    expect(
      (await prisma.certification.findUniqueOrThrow({ where: { id: certificationId } })).name,
    ).toBe('AWS Certified Developer');
    await request(app)
      .delete(`/api/v1/me/certifications/${certificationId}`)
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .expect(204);

    // ---------- T-PRF-03: Katalog skill & /me/skills ----------
    const createSkill = async (name: string, category: string) => {
      const res = await request(app)
        .post('/api/v1/admin/skills')
        .set('Cookie', admin.authedCookie)
        .set('X-CSRF-Token', admin.csrf)
        .send({
          name,
          category,
          learning_resources: [
            { title: `Dokumentasi ${name}`, url: 'https://example.com/docs', type: 'article' },
          ],
        });
      expect(res.status).toBe(201);
      createdSkillIds.push(res.body.id as string);
      return res.body as { id: string; name: string };
    };
    const tsSkill = await createSkill(`TypeScript ${suffix}`, 'Backend');
    const nodeSkill = await createSkill(`Node.js ${suffix}`, 'Backend');
    const pgSkill = await createSkill(`PostgreSQL ${suffix}`, 'Database');

    const duplicateSkill = await request(app)
      .post('/api/v1/admin/skills')
      .set('Cookie', admin.authedCookie)
      .set('X-CSRF-Token', admin.csrf)
      .send({ name: `typescript ${suffix}` });
    expect(duplicateSkill.status).toBe(409);

    const patchedSkill = await request(app)
      .patch(`/api/v1/admin/skills/${nodeSkill.id}`)
      .set('Cookie', admin.authedCookie)
      .set('X-CSRF-Token', admin.csrf)
      .send({ name: `Node.js LTS ${suffix}`, category: 'Runtime' });
    expect(patchedSkill.status).toBe(200);
    expect(patchedSkill.body).toMatchObject({
      name: `Node.js LTS ${suffix}`,
      category: 'Runtime',
    });

    const searchSkills = await request(app)
      .get(`/api/v1/skills?q=${encodeURIComponent(suffix)}&page=1&limit=2`)
      .set('Cookie', seeker1.access);
    expect(searchSkills.status).toBe(200);
    expect(searchSkills.body.meta).toEqual({ page: 1, limit: 2, total: 3 });
    expect(searchSkills.body.data).toHaveLength(2);

    const replaceSkills = await request(app)
      .put('/api/v1/me/skills')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({
        skills: [
          { skill_id: tsSkill.id, level: 5, years: 4.5 },
          { skill_id: nodeSkill.id, level: 3, years: null },
        ],
      });
    expect(replaceSkills.status).toBe(200);
    expect(replaceSkills.body.data).toHaveLength(2);
    const dbSkills = await prisma.seekerSkill.findMany({
      where: { seekerId: profile1Row.id },
      orderBy: { skillId: 'asc' },
    });
    expect(dbSkills).toHaveLength(2);
    expect(Number(dbSkills.find((row) => row.skillId === tsSkill.id)?.years)).toBe(4.5);

    const invalidSkills = await request(app)
      .put('/api/v1/me/skills')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({ skills: [{ skill_id: pgSkill.id, level: 6 }] });
    expect(invalidSkills.status).toBe(422);
    expect(await prisma.seekerSkill.count({ where: { seekerId: profile1Row.id } })).toBe(2);

    const replaceAgain = await request(app)
      .put('/api/v1/me/skills')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({ skills: [{ skill_id: pgSkill.id, level: 4, years: 3 }] });
    expect(replaceAgain.status).toBe(200);
    expect(replaceAgain.body.data).toHaveLength(1);
    expect(replaceAgain.body.data[0]).toMatchObject({
      skill_id: pgSkill.id,
      name: `PostgreSQL ${suffix}`,
      level: 4,
      years: 3,
    });

    const usedSkillDelete = await request(app)
      .delete(`/api/v1/admin/skills/${pgSkill.id}`)
      .set('Cookie', admin.authedCookie)
      .set('X-CSRF-Token', admin.csrf);
    expect(usedSkillDelete.status).toBe(409);

    const tempSkill = await createSkill(`Temp Skill ${suffix}`, 'Lain');
    const deleteTempSkill = await request(app)
      .delete(`/api/v1/admin/skills/${tempSkill.id}`)
      .set('Cookie', admin.authedCookie)
      .set('X-CSRF-Token', admin.csrf);
    expect(deleteTempSkill.status).toBe(204);
    expect(await prisma.skill.findUnique({ where: { id: tempSkill.id } })).toBeNull();

    // ---------- T-PRF-04: Visibilitas & audit ----------
    const visibilityOn = await request(app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({ is_searchable: true });
    expect(visibilityOn.status).toBe(200);
    expect(visibilityOn.body).toEqual({ is_searchable: true });
    expect(
      (await prisma.seekerProfile.findUniqueOrThrow({ where: { id: profile1Row.id } })).isSearchable,
    ).toBe(true);
    const visibilityAudit = await prisma.auditLog.findMany({
      where: { action: 'profile.visibility_changed', entityId: profile1Row.id },
    });
    expect(visibilityAudit).toHaveLength(1);
    expect(visibilityAudit[0]).toMatchObject({
      userId: registered.seeker1,
      entity: 'seeker_profiles',
      metadata: { old_value: false, new_value: true },
    });
    const visibilityAuditText = JSON.stringify(visibilityAudit);
    expect(visibilityAuditText).not.toContain(emails.seeker1);
    expect(visibilityAuditText).not.toContain(password);

    const visibilityOff = await request(app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({ is_searchable: false });
    expect(visibilityOff.status).toBe(200);
    expect(
      (await prisma.seekerProfile.findUniqueOrThrow({ where: { id: profile1Row.id } })).isSearchable,
    ).toBe(false);
    const visibilityAuditAfter = await prisma.auditLog.findMany({
      where: { action: 'profile.visibility_changed', entityId: profile1Row.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(visibilityAuditAfter).toHaveLength(2);
    expect(visibilityAuditAfter[1].metadata).toEqual({ old_value: true, new_value: false });

    // ---------- T-PRF-05: Profil perusahaan, verifikasi & notifikasi ----------
    const emptyCompanySubmit = await request(app)
      .post('/api/v1/company/verification')
      .set('Cookie', employer1.authedCookie)
      .set('X-CSRF-Token', employer1.csrf);
    expect(emptyCompanySubmit.status).toBe(422);

    const updateCompany = await request(app)
      .put('/api/v1/company')
      .set('Cookie', employer1.authedCookie)
      .set('X-CSRF-Token', employer1.csrf)
      .send({
        name: 'PT Maju Jaya',
        industry: 'Teknologi',
        location: 'Jakarta',
        description: 'Perusahaan rintisan',
      });
    expect(updateCompany.status).toBe(200);
    expect(updateCompany.body).toMatchObject({
      id: company1Row.id,
      owner_user_id: registered.employer1,
      name: 'PT Maju Jaya',
      verification_status: 'pending',
    });

    const submitVerification = await request(app)
      .post('/api/v1/company/verification')
      .set('Cookie', employer1.authedCookie)
      .set('X-CSRF-Token', employer1.csrf);
    expect(submitVerification.status).toBe(200);
    expect(submitVerification.body.verification_status).toBe('pending');
    const submitAudit = await prisma.auditLog.findMany({
      where: { action: 'company.verification_submitted', entityId: company1Row.id },
    });
    expect(submitAudit).toHaveLength(1);
    expect(submitAudit[0]).toMatchObject({
      userId: registered.employer1,
      entity: 'companies',
      metadata: { status_from: 'pending', status_to: 'pending' },
    });

    const pendingQueue = await request(app)
      .get('/api/v1/admin/verifications?status=pending')
      .set('Cookie', admin.access);
    expect(pendingQueue.status).toBe(200);
    const pendingCompany = pendingQueue.body.data.find(
      (item: { id: string }) => item.id === company1Row.id,
    );
    expect(pendingCompany).toMatchObject({ name: 'PT Maju Jaya', verification_status: 'pending' });

    const rejectVerification = await request(app)
      .patch(`/api/v1/admin/verifications/${company1Row.id}`)
      .set('Cookie', admin.authedCookie)
      .set('X-CSRF-Token', admin.csrf)
      .set('X-Request-ID', 'req-int-reject')
      .send({ decision: 'rejected', reason: 'Dokumen legalitas belum lengkap' });
    expect(rejectVerification.status).toBe(200);
    expect(rejectVerification.body).toMatchObject({
      verification_status: 'rejected',
      verification_reason: 'Dokumen legalitas belum lengkap',
    });
    const rejectedRow = await prisma.company.findUniqueOrThrow({ where: { id: company1Row.id } });
    expect(rejectedRow.verificationStatus).toBe('rejected');
    expect(rejectedRow.verificationReason).toBe('Dokumen legalitas belum lengkap');

    const decidedAuditReject = await prisma.auditLog.findMany({
      where: { action: 'company.verification_decided', entityId: company1Row.id },
    });
    expect(decidedAuditReject).toHaveLength(1);
    expect(decidedAuditReject[0]).toMatchObject({
      userId: registered.admin,
      entity: 'companies',
      metadata: {
        status_from: 'pending',
        status_to: 'rejected',
        decision: 'rejected',
        has_reason: true,
      },
    });

    const notificationsAfterReject = await prisma.notification.findMany({
      where: { userId: registered.employer1 },
    });
    const inAppReject = notificationsAfterReject.filter(
      (row) => row.channel === 'in_app' && row.type === 'company.verification_decided',
    );
    expect(inAppReject).toHaveLength(1);
    expect(inAppReject[0]).toMatchObject({ status: 'sent' });
    expect(inAppReject[0].readAt).toBeNull();
    expect(inAppReject[0].data).toMatchObject({
      entity_id: company1Row.id,
      status: 'rejected',
    });
    const emailReject = emailCalls.filter((email) => email.template === 'company_verification');
    expect(emailReject).toHaveLength(1);
    expect(emailReject[0].to).toBe(emails.employer1);
    expect(emailReject[0].text).toContain('PT Maju Jaya');
    expect(emailReject[0].text).toContain('Dokumen legalitas belum lengkap');

    const employerNotifications = await request(app)
      .get('/api/v1/me/notifications')
      .set('Cookie', employer1.access);
    expect(employerNotifications.status).toBe(200);
    expect(employerNotifications.body.data).toHaveLength(1);
    expect(employerNotifications.body.data[0]).toMatchObject({
      type: 'company.verification_decided',
      channel: 'in_app',
    });

    // Perbaiki data lalu ajukan ulang & setujui.
    await request(app)
      .put('/api/v1/company')
      .set('Cookie', employer1.authedCookie)
      .set('X-CSRF-Token', employer1.csrf)
      .send({ name: 'PT Maju Jaya Tbk', industry: 'Teknologi', location: 'Jakarta' })
      .expect(200);
    const resubmitted = await request(app)
      .post('/api/v1/company/verification')
      .set('Cookie', employer1.authedCookie)
      .set('X-CSRF-Token', employer1.csrf);
    expect(resubmitted.status).toBe(200);
    expect(resubmitted.body).toMatchObject({
      verification_status: 'pending',
      verification_reason: null,
    });

    const verifyDecision = await request(app)
      .patch(`/api/v1/admin/verifications/${company1Row.id}`)
      .set('Cookie', admin.authedCookie)
      .set('X-CSRF-Token', admin.csrf)
      .set('X-Request-ID', 'req-int-verify')
      .send({ decision: 'verified' });
    expect(verifyDecision.status).toBe(200);
    expect(verifyDecision.body).toMatchObject({
      verification_status: 'verified',
      verification_reason: null,
    });
    const verifiedRow = await prisma.company.findUniqueOrThrow({ where: { id: company1Row.id } });
    expect(verifiedRow.verificationStatus).toBe('verified');
    expect(verifiedRow.verificationReason).toBeNull();

    const decidedAudit = await prisma.auditLog.findMany({
      where: { action: 'company.verification_decided', entityId: company1Row.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(decidedAudit).toHaveLength(2);
    expect(decidedAudit[1]).toMatchObject({
      userId: registered.admin,
      metadata: {
        status_from: 'pending',
        status_to: 'verified',
        decision: 'verified',
        has_reason: false,
      },
    });

    const emailVerified = emailCalls.filter((email) => email.template === 'company_verification');
    expect(emailVerified).toHaveLength(2);
    expect(emailVerified[1].text).toContain('PT Maju Jaya Tbk');

    const resubmitAfterVerified = await request(app)
      .post('/api/v1/company/verification')
      .set('Cookie', employer1.authedCookie)
      .set('X-CSRF-Token', employer1.csrf);
    expect(resubmitAfterVerified.status).toBe(409);

    // ---------- FR-PRF-13 / AC-04: Akses HR ke profil kandidat ----------
    const hrDeniedNonSearchable = await request(app)
      .get(`/api/v1/seekers/${profile1Row.id}`)
      .set('Cookie', employer2.access);
    expect(hrDeniedNonSearchable.status).toBe(403);

    await request(app)
      .patch('/api/v1/me/visibility')
      .set('Cookie', seeker1.authedCookie)
      .set('X-CSRF-Token', seeker1.csrf)
      .send({ is_searchable: true })
      .expect(200);
    const hrAllowedSearchable = await request(app)
      .get(`/api/v1/seekers/${profile1Row.id}`)
      .set('Cookie', employer2.access);
    expect(hrAllowedSearchable.status).toBe(200);
    expect(hrAllowedSearchable.body).toMatchObject({
      id: profile1Row.id,
      full_name: 'Siti Aminah',
      is_searchable: true,
    });

    // Kandidat pelamar tetap dapat dilihat HR pemilik lowongan meski is_searchable=false.
    const cv = await prisma.cv.create({
      data: { seekerId: profile2Row.id, source: 'upload', fileUrl: 'https://files.example.com/cv.pdf' },
    });
    const job = await prisma.job.create({
      data: {
        companyId: company2Row.id,
        title: 'Backend Engineer',
        jobType: 'full_time',
        status: 'open',
      },
    });
    await prisma.application.create({
      data: { jobId: job.id, seekerId: profile2Row.id, cvId: cv.id },
    });

    const hrApplicantAllowed = await request(app)
      .get(`/api/v1/seekers/${profile2Row.id}`)
      .set('Cookie', employer2.access);
    expect(hrApplicantAllowed.status).toBe(200);
    expect(hrApplicantAllowed.body).toMatchObject({
      id: profile2Row.id,
      is_searchable: false,
    });

    const otherHrDenied = await request(app)
      .get(`/api/v1/seekers/${profile2Row.id}`)
      .set('Cookie', employer1.access);
    expect(otherHrDenied.status).toBe(403);
  });
});
