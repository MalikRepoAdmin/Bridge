import { AppError } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import type {
  CertificationInput,
  CompanyInput,
  CompanyVerificationDecision,
  EducationInput,
  ExperienceInput,
  ListVerificationsQuery,
  SearchSkillsQuery,
  SeekerProfileInput,
  SeekerSkillsUpdate,
  SkillInput,
  VisibilityUpdate,
} from './schemas.js';
import type {
  CertificationListResponse,
  CertificationRecord,
  CertificationResponse,
  CertificationWriteData,
  CompanyListResponse,
  CompanyRecord,
  CompanyResponse,
  CompanyVerificationNotifier,
  CompanyWriteData,
  EducationListResponse,
  EducationRecord,
  EducationResponse,
  EducationWriteData,
  ExperienceListResponse,
  ExperienceRecord,
  ExperienceResponse,
  ExperienceWriteData,
  ProfileInitializationUser,
  ProfilesRepository,
  SeekerProfileRecord,
  SeekerProfileResponse,
  SeekerSkillListResponse,
  SeekerSkillRecord,
  SeekerSkillResponse,
  SeekerSkillWriteData,
  SkillListResponse,
  SkillRecord,
  SkillResource,
  SkillResponse,
  UpsertSeekerProfileData,
  VisibilityResponse,
} from './types.js';

export const DEFAULT_FRONTEND_URL = 'http://localhost:5173';

export interface ProfilesServiceConfig {
  audit: AuditRecorder;
  notifications?: CompanyVerificationNotifier;
  frontendUrl?: string;
  now?: () => Date;
}

export interface ProfileRequestContext {
  requestId?: string;
}

export interface ProfilesService {
  initializeProfileForUser(user: ProfileInitializationUser): Promise<void>;

  getSeekerProfile(userId: string): Promise<SeekerProfileResponse>;
  updateSeekerProfile(
    userId: string,
    input: SeekerProfileInput,
  ): Promise<SeekerProfileResponse>;

  listEducations(userId: string): Promise<EducationListResponse>;
  createEducation(userId: string, input: EducationInput): Promise<EducationResponse>;
  updateEducation(
    userId: string,
    id: string,
    input: EducationInput,
  ): Promise<EducationResponse>;
  deleteEducation(userId: string, id: string): Promise<void>;

  listExperiences(userId: string): Promise<ExperienceListResponse>;
  createExperience(userId: string, input: ExperienceInput): Promise<ExperienceResponse>;
  updateExperience(
    userId: string,
    id: string,
    input: ExperienceInput,
  ): Promise<ExperienceResponse>;
  deleteExperience(userId: string, id: string): Promise<void>;

  listCertifications(userId: string): Promise<CertificationListResponse>;
  createCertification(
    userId: string,
    input: CertificationInput,
  ): Promise<CertificationResponse>;
  updateCertification(
    userId: string,
    id: string,
    input: CertificationInput,
  ): Promise<CertificationResponse>;
  deleteCertification(userId: string, id: string): Promise<void>;

  replaceMySkills(
    userId: string,
    input: SeekerSkillsUpdate,
  ): Promise<SeekerSkillListResponse>;
  searchSkills(query: SearchSkillsQuery): Promise<SkillListResponse>;
  adminCreateSkill(input: SkillInput): Promise<SkillResponse>;
  adminUpdateSkill(id: string, input: SkillInput): Promise<SkillResponse>;
  adminDeleteSkill(id: string): Promise<void>;

  updateVisibility(
    userId: string,
    input: VisibilityUpdate,
  ): Promise<VisibilityResponse>;

  getMyCompany(userId: string): Promise<CompanyResponse>;
  updateMyCompany(userId: string, input: CompanyInput): Promise<CompanyResponse>;
  submitCompanyVerification(userId: string): Promise<CompanyResponse>;
  listVerifications(query: ListVerificationsQuery): Promise<CompanyListResponse>;
  decideCompanyVerification(
    adminUserId: string,
    companyId: string,
    input: CompanyVerificationDecision,
    context?: ProfileRequestContext,
  ): Promise<CompanyResponse>;

  getSeekerForHr(hrUserId: string, seekerProfileId: string): Promise<SeekerProfileResponse>;
}

function toSeekerProfileResponse(record: SeekerProfileRecord): SeekerProfileResponse {
  return {
    id: record.id,
    user_id: record.userId,
    full_name: record.fullName,
    phone: record.phone,
    location: record.location,
    preferred_job_type: record.preferredJobType,
    expected_salary: record.expectedSalary,
    headline: record.headline,
    is_searchable: record.isSearchable,
    created_at: record.createdAt.toISOString(),
  };
}

function formatDateOnly(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

function parseDateOnly(
  value: string | null | undefined,
  field: string,
): Date | null {
  if (value === null || value === undefined) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw AppError.validation('Validasi input gagal', [
      { field, code: 'invalid_date', message: 'Tanggal harus berformat YYYY-MM-DD' },
    ]);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw AppError.validation('Validasi input gagal', [
      { field, code: 'invalid_date', message: 'Tanggal tidak valid' },
    ]);
  }
  return date;
}

function ensureDateRange(
  start: Date | null,
  end: Date | null,
  field: string,
  message: string,
): void {
  if (start && end && start.getTime() > end.getTime()) {
    throw AppError.validation('Validasi input gagal', [
      { field, code: 'invalid_date_range', message },
    ]);
  }
}

function toEducationResponse(record: EducationRecord): EducationResponse {
  return {
    id: record.id,
    seeker_id: record.seekerId,
    institution: record.institution,
    degree: record.degree,
    major: record.major,
    start_date: formatDateOnly(record.startDate),
    end_date: formatDateOnly(record.endDate),
  };
}

function toExperienceResponse(record: ExperienceRecord): ExperienceResponse {
  return {
    id: record.id,
    seeker_id: record.seekerId,
    company_name: record.companyName,
    position: record.position,
    description: record.description,
    start_date: record.startDate.toISOString().slice(0, 10),
    end_date: formatDateOnly(record.endDate),
  };
}

function toCertificationResponse(record: CertificationRecord): CertificationResponse {
  return {
    id: record.id,
    seeker_id: record.seekerId,
    name: record.name,
    issuer: record.issuer,
    issued_date: formatDateOnly(record.issuedDate),
    expiry_date: formatDateOnly(record.expiryDate),
  };
}

function toSkillResponse(record: SkillRecord): SkillResponse {
  return {
    id: record.id,
    name: record.name,
    category: record.category,
    learning_resources: record.learningResources ?? [],
  };
}

function toSeekerSkillResponse(record: SeekerSkillRecord): SeekerSkillResponse {
  return {
    seeker_id: record.seekerId,
    skill_id: record.skillId,
    name: record.skillName,
    level: record.level,
    years: record.years,
  };
}

function toCompanyResponse(record: CompanyRecord): CompanyResponse {
  return {
    id: record.id,
    owner_user_id: record.ownerUserId,
    name: record.name,
    industry: record.industry,
    location: record.location,
    description: record.description,
    verification_status: record.verificationStatus,
    verification_reason: record.verificationReason,
    created_at: record.createdAt.toISOString(),
  };
}

function normalizeSkillResources(
  resources: SkillResource[] | null | undefined,
): SkillResource[] | null {
  if (resources === undefined) return null;
  if (resources === null) return null;
  return resources.map((resource) => ({
    title: resource.title,
    ...(resource.url !== undefined ? { url: resource.url } : {}),
    ...(resource.type !== undefined ? { type: resource.type } : {}),
  }));
}

export function createProfilesService(
  repository: ProfilesRepository,
  config: ProfilesServiceConfig,
): ProfilesService {
  const now = config.now ?? (() => new Date());
  const frontendBaseUrl = (config.frontendUrl ?? DEFAULT_FRONTEND_URL).replace(/\/+$/, '');

  async function ensureSeekerProfile(userId: string): Promise<SeekerProfileRecord> {
    let profile = await repository.findSeekerProfileByUserId(userId);
    if (!profile) {
      await repository.createEmptySeekerProfileIfMissing({ userId, createdAt: now() });
      profile = await repository.findSeekerProfileByUserId(userId);
    }
    if (!profile) {
      throw AppError.notFound('Profil pencari kerja tidak ditemukan');
    }
    return profile;
  }

  async function getProfileOrThrow(userId: string): Promise<SeekerProfileRecord> {
    const profile = await repository.findSeekerProfileByUserId(userId);
    if (!profile) {
      throw AppError.notFound('Profil pencari kerja tidak ditemukan');
    }
    return profile;
  }

  async function assertEducationOwnership(
    userId: string,
    id: string,
  ): Promise<EducationRecord> {
    const record = await repository.findEducationById(id);
    if (!record) {
      throw AppError.notFound('Pendidikan tidak ditemukan');
    }
    const profile = await repository.findSeekerProfileByUserId(userId);
    if (!profile || record.seekerId !== profile.id) {
      throw AppError.forbidden('Anda tidak memiliki akses ke data pendidikan ini');
    }
    return record;
  }

  async function assertExperienceOwnership(
    userId: string,
    id: string,
  ): Promise<ExperienceRecord> {
    const record = await repository.findExperienceById(id);
    if (!record) {
      throw AppError.notFound('Pengalaman tidak ditemukan');
    }
    const profile = await repository.findSeekerProfileByUserId(userId);
    if (!profile || record.seekerId !== profile.id) {
      throw AppError.forbidden('Anda tidak memiliki akses ke data pengalaman ini');
    }
    return record;
  }

  async function assertCertificationOwnership(
    userId: string,
    id: string,
  ): Promise<CertificationRecord> {
    const record = await repository.findCertificationById(id);
    if (!record) {
      throw AppError.notFound('Sertifikasi tidak ditemukan');
    }
    const profile = await repository.findSeekerProfileByUserId(userId);
    if (!profile || record.seekerId !== profile.id) {
      throw AppError.forbidden('Anda tidak memiliki akses ke data sertifikasi ini');
    }
    return record;
  }

  return {
    async initializeProfileForUser(user): Promise<void> {
      if (user.role === 'seeker') {
        await repository.createEmptySeekerProfileIfMissing({
          userId: user.id,
          createdAt: now(),
        });
        return;
      }
      if (user.role === 'employer') {
        await repository.createEmptyCompanyIfMissing({
          ownerUserId: user.id,
          createdAt: now(),
        });
      }
    },

    async getSeekerProfile(userId): Promise<SeekerProfileResponse> {
      const profile = await getProfileOrThrow(userId);
      return toSeekerProfileResponse(profile);
    },

    async updateSeekerProfile(userId, input): Promise<SeekerProfileResponse> {
      const fullName = input.full_name.trim();
      if (fullName.length === 0) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'full_name', code: 'too_small', message: 'Nama lengkap wajib diisi' },
        ]);
      }
      const data: UpsertSeekerProfileData = {
        fullName,
        phone: input.phone ?? null,
        location: input.location ?? null,
        preferredJobType: input.preferred_job_type ?? null,
        expectedSalary: input.expected_salary ?? null,
        headline: input.headline ?? null,
      };
      const updated = await repository.upsertSeekerProfile(userId, data, now());
      return toSeekerProfileResponse(updated);
    },

    async listEducations(userId): Promise<EducationListResponse> {
      const profile = await repository.findSeekerProfileByUserId(userId);
      if (!profile) return { data: [] };
      const rows = await repository.listEducations(profile.id);
      const sorted = [...rows].sort((a, b) => {
        const aTime = a.startDate?.getTime() ?? -Infinity;
        const bTime = b.startDate?.getTime() ?? -Infinity;
        if (aTime !== bTime) return bTime - aTime;
        return a.id.localeCompare(b.id);
      });
      return { data: sorted.map(toEducationResponse) };
    },

    async createEducation(userId, input): Promise<EducationResponse> {
      const profile = await ensureSeekerProfile(userId);
      const startDate = parseDateOnly(input.start_date, 'start_date');
      const endDate = parseDateOnly(input.end_date, 'end_date');
      ensureDateRange(
        startDate,
        endDate,
        'end_date',
        'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
      );
      const created = await repository.createEducation(profile.id, {
        institution: input.institution,
        degree: input.degree,
        major: input.major ?? null,
        startDate,
        endDate,
      });
      return toEducationResponse(created);
    },

    async updateEducation(userId, id, input): Promise<EducationResponse> {
      await assertEducationOwnership(userId, id);
      const startDate = parseDateOnly(input.start_date, 'start_date');
      const endDate = parseDateOnly(input.end_date, 'end_date');
      ensureDateRange(
        startDate,
        endDate,
        'end_date',
        'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
      );
      const updated = await repository.updateEducation(id, {
        institution: input.institution,
        degree: input.degree,
        major: input.major ?? null,
        startDate,
        endDate,
      });
      return toEducationResponse(updated);
    },

    async deleteEducation(userId, id): Promise<void> {
      await assertEducationOwnership(userId, id);
      await repository.deleteEducation(id);
    },

    async listExperiences(userId): Promise<ExperienceListResponse> {
      const profile = await repository.findSeekerProfileByUserId(userId);
      if (!profile) return { data: [] };
      const rows = await repository.listExperiences(profile.id);
      const sorted = [...rows].sort((a, b) => {
        const diff = b.startDate.getTime() - a.startDate.getTime();
        if (diff !== 0) return diff;
        return a.id.localeCompare(b.id);
      });
      return { data: sorted.map(toExperienceResponse) };
    },

    async createExperience(userId, input): Promise<ExperienceResponse> {
      const profile = await ensureSeekerProfile(userId);
      const startDate = parseDateOnly(input.start_date, 'start_date');
      const endDate = parseDateOnly(input.end_date, 'end_date');
      if (!startDate) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'start_date', code: 'invalid_date', message: 'Tanggal mulai wajib diisi' },
        ]);
      }
      ensureDateRange(
        startDate,
        endDate,
        'end_date',
        'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
      );
      const created = await repository.createExperience(profile.id, {
        companyName: input.company_name,
        position: input.position,
        description: input.description ?? null,
        startDate,
        endDate,
      });
      return toExperienceResponse(created);
    },

    async updateExperience(userId, id, input): Promise<ExperienceResponse> {
      await assertExperienceOwnership(userId, id);
      const startDate = parseDateOnly(input.start_date, 'start_date');
      const endDate = parseDateOnly(input.end_date, 'end_date');
      if (!startDate) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'start_date', code: 'invalid_date', message: 'Tanggal mulai wajib diisi' },
        ]);
      }
      ensureDateRange(
        startDate,
        endDate,
        'end_date',
        'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
      );
      const updated = await repository.updateExperience(id, {
        companyName: input.company_name,
        position: input.position,
        description: input.description ?? null,
        startDate,
        endDate,
      });
      return toExperienceResponse(updated);
    },

    async deleteExperience(userId, id): Promise<void> {
      await assertExperienceOwnership(userId, id);
      await repository.deleteExperience(id);
    },

    async listCertifications(userId): Promise<CertificationListResponse> {
      const profile = await repository.findSeekerProfileByUserId(userId);
      if (!profile) return { data: [] };
      const rows = await repository.listCertifications(profile.id);
      const sorted = [...rows].sort((a, b) => {
        const aTime = a.issuedDate?.getTime() ?? -Infinity;
        const bTime = b.issuedDate?.getTime() ?? -Infinity;
        if (aTime !== bTime) return bTime - aTime;
        return a.id.localeCompare(b.id);
      });
      return { data: sorted.map(toCertificationResponse) };
    },

    async createCertification(userId, input): Promise<CertificationResponse> {
      const profile = await ensureSeekerProfile(userId);
      const issuedDate = parseDateOnly(input.issued_date, 'issued_date');
      const expiryDate = parseDateOnly(input.expiry_date, 'expiry_date');
      ensureDateRange(
        issuedDate,
        expiryDate,
        'expiry_date',
        'Tanggal kedaluwarsa harus sama dengan atau setelah tanggal terbit',
      );
      const created = await repository.createCertification(profile.id, {
        name: input.name,
        issuer: input.issuer ?? null,
        issuedDate,
        expiryDate,
      });
      return toCertificationResponse(created);
    },

    async updateCertification(userId, id, input): Promise<CertificationResponse> {
      await assertCertificationOwnership(userId, id);
      const issuedDate = parseDateOnly(input.issued_date, 'issued_date');
      const expiryDate = parseDateOnly(input.expiry_date, 'expiry_date');
      ensureDateRange(
        issuedDate,
        expiryDate,
        'expiry_date',
        'Tanggal kedaluwarsa harus sama dengan atau setelah tanggal terbit',
      );
      const updated = await repository.updateCertification(id, {
        name: input.name,
        issuer: input.issuer ?? null,
        issuedDate,
        expiryDate,
      });
      return toCertificationResponse(updated);
    },

    async deleteCertification(userId, id): Promise<void> {
      await assertCertificationOwnership(userId, id);
      await repository.deleteCertification(id);
    },

    async replaceMySkills(userId, input): Promise<SeekerSkillListResponse> {
      const profile = await ensureSeekerProfile(userId);
      const seen = new Set<string>();
      for (const item of input.skills) {
        if (seen.has(item.skill_id)) {
          throw AppError.validation('Validasi input gagal', [
            {
              field: 'skills',
              code: 'duplicate_skill',
              message: 'Skill yang sama tidak boleh dipilih lebih dari sekali',
            },
          ]);
        }
        seen.add(item.skill_id);
      }

      const skillIds = [...seen];
      if (skillIds.length > 0) {
        const found = await repository.findSkillsByIds(skillIds);
        if (found.length !== skillIds.length) {
          throw AppError.validation('Validasi input gagal', [
            {
              field: 'skills',
              code: 'skill_not_found',
              message: 'Satu atau lebih skill_id tidak ditemukan di katalog',
            },
          ]);
        }
      }

      const items: SeekerSkillWriteData[] = input.skills.map((item) => ({
        skillId: item.skill_id,
        level: item.level ?? null,
        years: item.years ?? null,
      }));
      const saved = await repository.replaceSeekerSkills(profile.id, items);
      const sorted = [...saved].sort((a, b) => {
        const byName = a.skillName.localeCompare(b.skillName, 'id');
        if (byName !== 0) return byName;
        return a.skillId.localeCompare(b.skillId);
      });
      return { data: sorted.map(toSeekerSkillResponse) };
    },

    async searchSkills(query): Promise<SkillListResponse> {
      const result = await repository.searchSkills({
        ...(query.q?.trim() ? { q: query.q.trim() } : {}),
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toSkillResponse),
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async adminCreateSkill(input): Promise<SkillResponse> {
      const name = input.name.trim();
      const existing = await repository.findSkillByNameCaseInsensitive(name);
      if (existing) {
        throw AppError.conflict('Nama skill sudah ada');
      }
      const created = await repository.createSkill({
        name,
        category: input.category ?? null,
        learningResources: normalizeSkillResources(input.learning_resources),
      });
      return toSkillResponse(created);
    },

    async adminUpdateSkill(id, input): Promise<SkillResponse> {
      const existing = await repository.findSkillById(id);
      if (!existing) {
        throw AppError.notFound('Skill tidak ditemukan');
      }
      const name = input.name.trim();
      const duplicate = await repository.findSkillByNameCaseInsensitive(name);
      if (duplicate && duplicate.id !== id) {
        throw AppError.conflict('Nama skill sudah ada');
      }
      const updateData = {
        name,
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.learning_resources !== undefined
          ? { learningResources: normalizeSkillResources(input.learning_resources) }
          : {}),
      };
      const updated = await repository.updateSkill(id, updateData);
      return toSkillResponse(updated);
    },

    async adminDeleteSkill(id): Promise<void> {
      const existing = await repository.findSkillById(id);
      if (!existing) {
        throw AppError.notFound('Skill tidak ditemukan');
      }
      const usage = await repository.countSkillUsage(id);
      if (usage > 0) {
        throw AppError.conflict('Skill sedang digunakan dan tidak dapat dihapus');
      }
      await repository.deleteSkill(id);
    },

    async updateVisibility(userId, input): Promise<VisibilityResponse> {
      const profile = await ensureSeekerProfile(userId);
      const oldValue = profile.isSearchable;
      if (oldValue === input.is_searchable) {
        return { is_searchable: oldValue };
      }
      const updated = await repository.updateSeekerVisibility(userId, input.is_searchable);
      if (!updated) {
        throw AppError.notFound('Profil pencari kerja tidak ditemukan');
      }
      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.PROFILE_VISIBILITY_CHANGED,
        entity: 'seeker_profiles',
        entityId: updated.id,
        metadata: {
          old_value: oldValue,
          new_value: updated.isSearchable,
        },
      });
      return { is_searchable: updated.isSearchable };
    },

    async getMyCompany(userId): Promise<CompanyResponse> {
      const company = await repository.findCompanyByOwnerUserId(userId);
      if (!company) {
        throw AppError.notFound('Profil perusahaan tidak ditemukan');
      }
      return toCompanyResponse(company);
    },

    async updateMyCompany(userId, input): Promise<CompanyResponse> {
      const data: CompanyWriteData = {
        name: input.name.trim(),
        industry: input.industry ?? null,
        location: input.location ?? null,
        description: input.description ?? null,
      };
      const updated = await repository.upsertCompany(userId, data, now());
      return toCompanyResponse(updated);
    },

    async submitCompanyVerification(userId): Promise<CompanyResponse> {
      let company = await repository.findCompanyByOwnerUserId(userId);
      if (!company) {
        await repository.createEmptyCompanyIfMissing({
          ownerUserId: userId,
          createdAt: now(),
        });
        company = await repository.findCompanyByOwnerUserId(userId);
      }
      if (!company) {
        throw AppError.notFound('Profil perusahaan tidak ditemukan');
      }
      if (company.name.trim().length === 0) {
        throw AppError.validation('Validasi input gagal', [
          {
            field: 'company',
            code: 'profile_incomplete',
            message: 'Lengkapi nama perusahaan sebelum mengajukan verifikasi',
          },
        ]);
      }
      if (company.verificationStatus === 'verified') {
        throw AppError.conflict('Perusahaan sudah terverifikasi');
      }

      const statusFrom = company.verificationStatus;
      let updated = company;
      if (statusFrom !== 'pending' || company.verificationReason !== null) {
        updated = await repository.updateCompanyVerification(company.id, {
          status: 'pending',
          reason: null,
        });
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.COMPANY_VERIFICATION_SUBMITTED,
        entity: 'companies',
        entityId: updated.id,
        metadata: {
          status_from: statusFrom,
          status_to: 'pending',
        },
      });

      return toCompanyResponse(updated);
    },

    async listVerifications(query): Promise<CompanyListResponse> {
      const result = await repository.listCompanies({
        ...(query.status ? { status: query.status } : {}),
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toCompanyResponse),
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async decideCompanyVerification(
      adminUserId,
      companyId,
      input,
      context = {},
    ): Promise<CompanyResponse> {
      const company = await repository.findCompanyById(companyId);
      if (!company) {
        throw AppError.notFound('Perusahaan tidak ditemukan');
      }
      const statusFrom = company.verificationStatus;
      const reason = input.reason ?? null;
      const updated = await repository.updateCompanyVerification(company.id, {
        status: input.decision,
        reason,
      });

      await config.audit.record({
        userId: adminUserId,
        action: AUDIT_ACTIONS.COMPANY_VERIFICATION_DECIDED,
        entity: 'companies',
        entityId: updated.id,
        metadata: {
          status_from: statusFrom,
          status_to: updated.verificationStatus,
          decision: input.decision,
          has_reason: updated.verificationReason !== null,
          ...(updated.verificationReason ? { reason: updated.verificationReason } : {}),
        },
      });

      if (config.notifications) {
        try {
          await config.notifications.companyVerificationDecided({
            userId: updated.ownerUserId,
            companyId: updated.id,
            companyName: updated.name.trim() || 'Perusahaan',
            status: input.decision,
            ...(reason ? { reason } : {}),
            ...(updated.ownerEmail ? { recipientEmail: updated.ownerEmail } : {}),
            ...(updated.ownerEmail
              ? {
                  idempotencyKey: `company.verification_decided:${updated.id}:${input.decision}:${updated.ownerEmail}`,
                }
              : {}),
            dashboardUrl: `${frontendBaseUrl}/hr/company`,
            ...(context.requestId ? { requestId: context.requestId } : {}),
          });
        } catch {
          // Kegagalan notifikasi tidak boleh menggagalkan keputusan verifikasi (TRD-14 §4).
        }
      }

      return toCompanyResponse(updated);
    },

    async getSeekerForHr(hrUserId, seekerProfileId): Promise<SeekerProfileResponse> {
      const profile = await repository.findSeekerProfileById(seekerProfileId);
      if (!profile) {
        throw AppError.notFound('Profil pencari kerja tidak ditemukan');
      }
      if (profile.isSearchable) {
        return toSeekerProfileResponse(profile);
      }
      const applied = await repository.hasSeekerAppliedToCompanyJob(profile.id, hrUserId);
      if (!applied) {
        throw AppError.forbidden('Anda tidak memiliki akses untuk melihat profil kandidat ini');
      }
      return toSeekerProfileResponse(profile);
    },
  };
}
