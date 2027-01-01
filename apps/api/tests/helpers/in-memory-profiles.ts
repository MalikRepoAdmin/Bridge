import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import {
  createAuthService,
  type AuthService,
} from '@bridge/auth';
import {
  createAuditService,
  type AuditLogQueryFilters,
  type AuditLogQueryRepository,
  type AuditLogQueryResult,
  type AuditLogRecord,
  type AuditRecorder,
  type AuditRepository,
  type CreateAuditLogInput,
} from '@bridge/core/audit';
import {
  createProfilesService,
  type CompanyRecord,
  type CompanyVerificationNotification,
  type CompanyVerificationNotifier,
  type ProfilesRepository,
  type ProfilesService,
} from '@bridge/core/profiles';
import { AppError } from '@bridge/shared';
import { createApp } from '../../src/app.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../../src/modules/auth/cookies.js';
import { InMemoryAuthRepository, TEST_PASSWORD, seedTestUser } from './in-memory-auth.js';

export const PROFILES_TEST_ENV = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  FRONTEND_URL: 'https://app.bridge.id',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
  ACCESS_TOKEN_TTL_SECONDS: '900',
  REFRESH_TOKEN_TTL_SECONDS: '604800',
});

export class InMemoryAuditRepository
  implements AuditRepository, AuditLogQueryRepository
{
  entries: AuditLogRecord[] = [];

  constructor(private readonly clock: () => Date = () => new Date('2026-12-29T12:00:00.000Z')) {}

  async create(input: CreateAuditLogInput): Promise<AuditLogRecord> {
    const record: AuditLogRecord = {
      id: randomUUID(),
      userId: input.userId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      metadata: input.metadata,
      createdAt: this.clock(),
    };
    this.entries.push(record);
    return record;
  }

  async list(filters: AuditLogQueryFilters): Promise<AuditLogQueryResult> {
    const filtered = this.entries
      .filter((entry) => {
        if (filters.userId && entry.userId !== filters.userId) return false;
        if (filters.action && !entry.action.startsWith(filters.action)) return false;
        if (filters.entity && entry.entity !== filters.entity) return false;
        if (filters.entityId && entry.entityId !== filters.entityId) return false;
        if (filters.from && entry.createdAt.getTime() < filters.from.getTime()) {
          return false;
        }
        if (filters.to && entry.createdAt.getTime() > filters.to.getTime()) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id),
      );
    const skip = (filters.page - 1) * filters.limit;
    return {
      data: filtered.slice(skip, skip + filters.limit),
      total: filtered.length,
    };
  }
}

export class RecordingCompanyVerificationNotifier
  implements CompanyVerificationNotifier
{
  calls: CompanyVerificationNotification[] = [];
  shouldThrow = false;

  async companyVerificationDecided(
    input: CompanyVerificationNotification,
  ): Promise<void> {
    this.calls.push(input);
    if (this.shouldThrow) {
      throw new Error('notification boom');
    }
  }
}

export class InMemoryProfilesRepository implements ProfilesRepository {
  seekerProfiles: import('@bridge/core/profiles').SeekerProfileRecord[] = [];
  educations: import('@bridge/core/profiles').EducationRecord[] = [];
  experiences: import('@bridge/core/profiles').ExperienceRecord[] = [];
  certifications: import('@bridge/core/profiles').CertificationRecord[] = [];
  skills: import('@bridge/core/profiles').SkillRecord[] = [];
  seekerSkills: import('@bridge/core/profiles').SeekerSkillRecord[] = [];
  companies: CompanyRecord[] = [];
  jobSkillUsage = new Set<string>();
  applications: Array<{ seekerProfileId: string; hrUserId: string }> = [];

  constructor(private readonly resolveUserEmail: (userId: string) => string | null = () => null) {}

  private companyWithOwner(record: CompanyRecord): CompanyRecord {
    return {
      ...record,
      ownerEmail: this.resolveUserEmail(record.ownerUserId),
    };
  }

  async createEmptySeekerProfileIfMissing(input: {
    userId: string;
    createdAt: Date;
  }): Promise<void> {
    if (this.seekerProfiles.some((profile) => profile.userId === input.userId)) return;
    this.seekerProfiles.push({
      id: randomUUID(),
      userId: input.userId,
      fullName: '',
      phone: null,
      location: null,
      preferredJobType: null,
      expectedSalary: null,
      headline: null,
      isSearchable: false,
      createdAt: input.createdAt,
    });
  }

  async createEmptyCompanyIfMissing(input: {
    ownerUserId: string;
    createdAt: Date;
  }): Promise<void> {
    if (this.companies.some((company) => company.ownerUserId === input.ownerUserId)) return;
    this.companies.push(
      this.companyWithOwner({
        id: randomUUID(),
        ownerUserId: input.ownerUserId,
        name: '',
        industry: null,
        location: null,
        description: null,
        logoUrl: null,
        verificationStatus: 'pending',
        verificationReason: null,
        createdAt: input.createdAt,
        updatedAt: input.createdAt,
      }),
    );
  }

  async findSeekerProfileByUserId(userId: string) {
    const found = this.seekerProfiles.find((profile) => profile.userId === userId);
    return found ? { ...found } : null;
  }

  async findSeekerProfileById(id: string) {
    const found = this.seekerProfiles.find((profile) => profile.id === id);
    return found ? { ...found } : null;
  }

  async upsertSeekerProfile(
    userId: string,
    input: import('@bridge/core/profiles').UpsertSeekerProfileData,
    createdAt: Date,
  ) {
    const index = this.seekerProfiles.findIndex((profile) => profile.userId === userId);
    if (index >= 0) {
      const updated = {
        ...this.seekerProfiles[index],
        fullName: input.fullName,
        phone: input.phone,
        location: input.location,
        preferredJobType: input.preferredJobType,
        expectedSalary: input.expectedSalary,
        headline: input.headline,
      };
      this.seekerProfiles[index] = updated;
      return { ...updated };
    }
    const created: import('@bridge/core/profiles').SeekerProfileRecord = {
      id: randomUUID(),
      userId,
      fullName: input.fullName,
      phone: input.phone,
      location: input.location,
      preferredJobType: input.preferredJobType,
      expectedSalary: input.expectedSalary,
      headline: input.headline,
      isSearchable: false,
      createdAt,
    };
    this.seekerProfiles.push(created);
    return { ...created };
  }

  async updateSeekerVisibility(userId: string, isSearchable: boolean) {
    const index = this.seekerProfiles.findIndex((profile) => profile.userId === userId);
    if (index < 0) return null;
    const updated = { ...this.seekerProfiles[index], isSearchable };
    this.seekerProfiles[index] = updated;
    return { ...updated };
  }

  async listEducations(seekerId: string) {
    return this.educations.filter((row) => row.seekerId === seekerId).map((row) => ({ ...row }));
  }

  async findEducationById(id: string) {
    const found = this.educations.find((row) => row.id === id);
    return found ? { ...found } : null;
  }

  async createEducation(
    seekerId: string,
    input: import('@bridge/core/profiles').EducationWriteData,
  ) {
    const created: import('@bridge/core/profiles').EducationRecord = {
      id: randomUUID(),
      seekerId,
      ...input,
    };
    this.educations.push(created);
    return { ...created };
  }

  async updateEducation(
    id: string,
    input: import('@bridge/core/profiles').EducationWriteData,
  ) {
    const index = this.educations.findIndex((row) => row.id === id);
    if (index < 0) throw AppError.notFound('Pendidikan tidak ditemukan');
    const updated = { ...this.educations[index], ...input };
    this.educations[index] = updated;
    return { ...updated };
  }

  async deleteEducation(id: string): Promise<void> {
    const index = this.educations.findIndex((row) => row.id === id);
    if (index < 0) throw AppError.notFound('Pendidikan tidak ditemukan');
    this.educations.splice(index, 1);
  }

  async listExperiences(seekerId: string) {
    return this.experiences
      .filter((row) => row.seekerId === seekerId)
      .map((row) => ({ ...row }));
  }

  async findExperienceById(id: string) {
    const found = this.experiences.find((row) => row.id === id);
    return found ? { ...found } : null;
  }

  async createExperience(
    seekerId: string,
    input: import('@bridge/core/profiles').ExperienceWriteData,
  ) {
    const created: import('@bridge/core/profiles').ExperienceRecord = {
      id: randomUUID(),
      seekerId,
      ...input,
    };
    this.experiences.push(created);
    return { ...created };
  }

  async updateExperience(
    id: string,
    input: import('@bridge/core/profiles').ExperienceWriteData,
  ) {
    const index = this.experiences.findIndex((row) => row.id === id);
    if (index < 0) throw AppError.notFound('Pengalaman tidak ditemukan');
    const updated = { ...this.experiences[index], ...input };
    this.experiences[index] = updated;
    return { ...updated };
  }

  async deleteExperience(id: string): Promise<void> {
    const index = this.experiences.findIndex((row) => row.id === id);
    if (index < 0) throw AppError.notFound('Pengalaman tidak ditemukan');
    this.experiences.splice(index, 1);
  }

  async listCertifications(seekerId: string) {
    return this.certifications
      .filter((row) => row.seekerId === seekerId)
      .map((row) => ({ ...row }));
  }

  async findCertificationById(id: string) {
    const found = this.certifications.find((row) => row.id === id);
    return found ? { ...found } : null;
  }

  async createCertification(
    seekerId: string,
    input: import('@bridge/core/profiles').CertificationWriteData,
  ) {
    const created: import('@bridge/core/profiles').CertificationRecord = {
      id: randomUUID(),
      seekerId,
      ...input,
    };
    this.certifications.push(created);
    return { ...created };
  }

  async updateCertification(
    id: string,
    input: import('@bridge/core/profiles').CertificationWriteData,
  ) {
    const index = this.certifications.findIndex((row) => row.id === id);
    if (index < 0) throw AppError.notFound('Sertifikasi tidak ditemukan');
    const updated = { ...this.certifications[index], ...input };
    this.certifications[index] = updated;
    return { ...updated };
  }

  async deleteCertification(id: string): Promise<void> {
    const index = this.certifications.findIndex((row) => row.id === id);
    if (index < 0) throw AppError.notFound('Sertifikasi tidak ditemukan');
    this.certifications.splice(index, 1);
  }

  async searchSkills(query: { q?: string; page: number; limit: number }) {
    const term = query.q?.trim().toLowerCase();
    const filtered = this.skills
      .filter((skill) => {
        if (!term) return true;
        return (
          skill.name.toLowerCase().includes(term) ||
          (skill.category ?? '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
    const start = (query.page - 1) * query.limit;
    return {
      data: filtered.slice(start, start + query.limit).map((skill) => ({ ...skill })),
      total: filtered.length,
    };
  }

  async findSkillById(id: string) {
    const found = this.skills.find((skill) => skill.id === id);
    return found ? { ...found } : null;
  }

  async findSkillByNameCaseInsensitive(name: string) {
    const target = name.trim().toLowerCase();
    const found = this.skills.find((skill) => skill.name.toLowerCase() === target);
    return found ? { ...found } : null;
  }

  async findSkillsByIds(ids: string[]) {
    const idSet = new Set(ids);
    return this.skills.filter((skill) => idSet.has(skill.id)).map((skill) => ({ ...skill }));
  }

  async createSkill(input: import('@bridge/core/profiles').SkillCreateData) {
    const existing = await this.findSkillByNameCaseInsensitive(input.name);
    if (existing) throw AppError.conflict('Nama skill sudah ada');
    const created: import('@bridge/core/profiles').SkillRecord = {
      id: randomUUID(),
      name: input.name,
      category: input.category,
      learningResources: input.learningResources,
    };
    this.skills.push(created);
    return { ...created };
  }

  async updateSkill(id: string, input: import('@bridge/core/profiles').SkillUpdateData) {
    const index = this.skills.findIndex((skill) => skill.id === id);
    if (index < 0) throw AppError.notFound('Skill tidak ditemukan');
    if (input.name.toLowerCase() !== this.skills[index].name.toLowerCase()) {
      const duplicate = await this.findSkillByNameCaseInsensitive(input.name);
      if (duplicate && duplicate.id !== id) throw AppError.conflict('Nama skill sudah ada');
    }
    const updated = {
      ...this.skills[index],
      name: input.name,
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.learningResources !== undefined
        ? { learningResources: input.learningResources }
        : {}),
    };
    this.skills[index] = updated;
    return { ...updated };
  }

  async deleteSkill(id: string): Promise<void> {
    const index = this.skills.findIndex((skill) => skill.id === id);
    if (index < 0) throw AppError.notFound('Skill tidak ditemukan');
    const usage = await this.countSkillUsage(id);
    if (usage > 0) throw AppError.conflict('Skill sedang digunakan dan tidak dapat dihapus');
    this.skills.splice(index, 1);
  }

  async countSkillUsage(id: string): Promise<number> {
    const seekerCount = this.seekerSkills.filter((row) => row.skillId === id).length;
    return seekerCount + (this.jobSkillUsage.has(id) ? 1 : 0);
  }

  async listSeekerSkills(seekerId: string) {
    return this.seekerSkills
      .filter((row) => row.seekerId === seekerId)
      .map((row) => ({ ...row }));
  }

  async replaceSeekerSkills(
    seekerId: string,
    items: import('@bridge/core/profiles').SeekerSkillWriteData[],
  ) {
    this.seekerSkills = this.seekerSkills.filter((row) => row.seekerId !== seekerId);
    const created: import('@bridge/core/profiles').SeekerSkillRecord[] = [];
    for (const item of items) {
      const skill = this.skills.find((candidate) => candidate.id === item.skillId);
      if (!skill) {
        throw AppError.validation('Validasi input gagal', [
          {
            field: 'skills',
            code: 'skill_not_found',
            message: 'Satu atau lebih skill_id tidak ditemukan di katalog',
          },
        ]);
      }
      const record: import('@bridge/core/profiles').SeekerSkillRecord = {
        seekerId,
        skillId: item.skillId,
        skillName: skill.name,
        level: item.level,
        years: item.years,
      };
      this.seekerSkills.push(record);
      created.push(record);
    }
    return created.map((row) => ({ ...row }));
  }

  async findCompanyByOwnerUserId(ownerUserId: string) {
    const found = this.companies.find((company) => company.ownerUserId === ownerUserId);
    return found ? this.companyWithOwner(found) : null;
  }

  async findCompanyById(id: string) {
    const found = this.companies.find((company) => company.id === id);
    return found ? this.companyWithOwner(found) : null;
  }

  async upsertCompany(
    ownerUserId: string,
    input: import('@bridge/core/profiles').CompanyWriteData,
    createdAt: Date,
  ) {
    const index = this.companies.findIndex((company) => company.ownerUserId === ownerUserId);
    if (index >= 0) {
      const updated = {
        ...this.companies[index],
        name: input.name,
        industry: input.industry,
        location: input.location,
        description: input.description,
        updatedAt: createdAt,
      };
      this.companies[index] = updated;
      return this.companyWithOwner(updated);
    }
    const created = this.companyWithOwner({
      id: randomUUID(),
      ownerUserId,
      name: input.name,
      industry: input.industry,
      location: input.location,
      description: input.description,
      logoUrl: null,
      verificationStatus: 'pending',
      verificationReason: null,
      createdAt,
      updatedAt: createdAt,
    });
    this.companies.push(created);
    return { ...created };
  }

  async updateCompanyLogo(ownerUserId: string, logoUrl: string, updatedAt: Date) {
    const index = this.companies.findIndex((company) => company.ownerUserId === ownerUserId);
    if (index < 0) return null;
    const updated = {
      ...this.companies[index],
      logoUrl,
      updatedAt,
    };
    this.companies[index] = updated;
    return this.companyWithOwner(updated);
  }

  async updateCompanyVerification(
    id: string,
    input: { status: import('@bridge/core/profiles').VerificationStatus; reason: string | null },
  ) {
    const index = this.companies.findIndex((company) => company.id === id);
    if (index < 0) throw AppError.notFound('Perusahaan tidak ditemukan');
    const updated = {
      ...this.companies[index],
      verificationStatus: input.status,
      verificationReason: input.reason,
    };
    this.companies[index] = updated;
    return this.companyWithOwner(updated);
  }

  async listCompanies(filter: {
    status?: import('@bridge/core/profiles').VerificationStatus;
    page: number;
    limit: number;
  }) {
    const filtered = this.companies
      .filter((company) => !filter.status || company.verificationStatus === filter.status)
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime();
        if (diff !== 0) return diff;
        return a.id.localeCompare(b.id);
      });
    const start = (filter.page - 1) * filter.limit;
    return {
      data: filtered
        .slice(start, start + filter.limit)
        .map((company) => ({ ...this.companyWithOwner(company) })),
      total: filtered.length,
    };
  }

  async hasSeekerAppliedToCompanyJob(seekerProfileId: string, hrUserId: string) {
    return this.applications.some(
      (application) =>
        application.seekerProfileId === seekerProfileId &&
        application.hrUserId === hrUserId,
    );
  }
}

export class RecordingCompanyLogoStorage {
  uploads: Array<{ companyId: string; originalName?: string; mimeType?: string }> = [];
  failNext = false;

  async uploadLogo(input: {
    buffer: Buffer;
    companyId: string;
    originalName?: string;
    mimeType?: string;
  }): Promise<{ url: string }> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('storage down');
    }
    this.uploads.push({
      companyId: input.companyId,
      originalName: input.originalName,
      mimeType: input.mimeType,
    });
    return {
      url: `https://cdn.bridge.id/companies/${input.companyId}/logo.webp`,
    };
  }
}

export interface ProfilesTestContext {
  authRepo: InMemoryAuthRepository;
  profilesRepo: InMemoryProfilesRepository;
  auditRepo: InMemoryAuditRepository;
  auditService: AuditRecorder;
  notifier: RecordingCompanyVerificationNotifier;
  logoStorage: RecordingCompanyLogoStorage;
  authService: AuthService;
  profilesService: ProfilesService;
  app: Express;
  clock: Date;
}

export function createProfilesTestContext(options: {
  auditThrows?: boolean;
} = {}): ProfilesTestContext {
  const clock = new Date('2026-12-29T12:00:00.000Z');
  const authRepo = new InMemoryAuthRepository();
  const profilesRepo = new InMemoryProfilesRepository(
    (userId) => authRepo.users.find((user) => user.id === userId)?.email ?? null,
  );
  const auditRepo = new InMemoryAuditRepository(() => clock);
  const realAudit = createAuditService(auditRepo);
  const auditService: AuditRecorder = options.auditThrows
    ? {
        async record() {
          throw new Error('audit boom');
        },
      }
    : realAudit;
  const notifier = new RecordingCompanyVerificationNotifier();
  const logoStorage = new RecordingCompanyLogoStorage();
  const profilesService = createProfilesService(profilesRepo, {
    audit: auditService,
    notifications: notifier,
    logoStorage,
    frontendUrl: 'https://app.bridge.id',
    now: () => clock,
  });
  const authService = createAuthService(authRepo, {
    jwtSecret: PROFILES_TEST_ENV.JWT_SECRET,
    accessTokenTtlSeconds: PROFILES_TEST_ENV.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: PROFILES_TEST_ENV.REFRESH_TOKEN_TTL_SECONDS,
    profileInitializer: profilesService,
    now: () => clock,
  });
  const app = createApp(PROFILES_TEST_ENV, {
    authService,
    profilesService,
    auditService,
  });
  return {
    authRepo,
    profilesRepo,
    auditRepo,
    auditService,
    notifier,
    logoStorage,
    authService,
    profilesService,
    app,
    clock,
  };
}

export async function seedProfilesTestUser(
  context: ProfilesTestContext,
  email: string,
  role: 'seeker' | 'employer' | 'admin',
  options: { createProfile?: boolean } = {},
) {
  const user = await seedTestUser(context.authRepo, email, role);
  if (role !== 'admin' && options.createProfile !== false) {
    await context.profilesService.initializeProfileForUser({
      id: user.id,
      email: user.email,
      role,
    });
  }
  return user;
}

export interface TestAuthCookies {
  access: string;
  csrf: string;
  accessCookie: string;
  authedCookie: string;
}

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function setCookiesFrom(res: request.Response): string[] {
  const raw = res.headers['set-cookie'];
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

export async function loginTestUser(
  app: Express,
  email: string,
  password = TEST_PASSWORD,
): Promise<TestAuthCookies> {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login gagal untuk ${email}: HTTP ${res.status}`);
  }
  const cookies = setCookiesFrom(res);
  const accessSetCookie = cookies.find((cookie) => cookie.startsWith(`${ACCESS_COOKIE}=`));
  const csrfSetCookie = cookies.find((cookie) => cookie.startsWith(`${CSRF_COOKIE}=`));
  if (!accessSetCookie || !csrfSetCookie) {
    throw new Error(`cookie auth tidak lengkap untuk ${email}`);
  }
  const access = cookieValue(accessSetCookie);
  const csrf = cookieValue(csrfSetCookie);
  return {
    access,
    csrf,
    accessCookie: `${ACCESS_COOKIE}=${access}`,
    authedCookie: `${ACCESS_COOKIE}=${access}; ${CSRF_COOKIE}=${csrf}`,
  };
}
