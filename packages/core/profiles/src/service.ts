import { AppError, validateCompanyLogoUpload } from '@bridge/shared';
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
  CompanyLogoResponse,
  CompanyLogoStorage,
  CompanyLogoUploadInput,
  CompanyRecord,
  CompanyResponse,
  CompanyVerificationNotifier,
  CompanyWriteData,
  CvProfileSyncData,
  CvProfileSyncResult,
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
  ProfileCompletenessResponse,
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
  logoStorage?: CompanyLogoStorage;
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
  listMySkills(userId: string): Promise<SeekerSkillListResponse>;
  searchSkills(query: SearchSkillsQuery): Promise<SkillListResponse>;
  adminCreateSkill(input: SkillInput): Promise<SkillResponse>;
  adminUpdateSkill(id: string, input: SkillInput): Promise<SkillResponse>;
  adminDeleteSkill(id: string): Promise<void>;

  updateVisibility(
    userId: string,
    input: VisibilityUpdate,
  ): Promise<VisibilityResponse>;

  /** FR-PRF-06: persentase dan bagian profil yang belum lengkap (tanpa memblokir). */
  getProfileCompleteness(userId: string): Promise<ProfileCompletenessResponse>;

  getMyCompany(userId: string): Promise<CompanyResponse>;
  updateMyCompany(userId: string, input: CompanyInput): Promise<CompanyResponse>;
  uploadCompanyLogo(userId: string, input: CompanyLogoUploadInput): Promise<CompanyLogoResponse>;
  submitCompanyVerification(userId: string): Promise<CompanyResponse>;
  listVerifications(query: ListVerificationsQuery): Promise<CompanyListResponse>;
  decideCompanyVerification(
    adminUserId: string,
    companyId: string,
    input: CompanyVerificationDecision,
    context?: ProfileRequestContext,
  ): Promise<CompanyResponse>;

  getSeekerForHr(hrUserId: string, seekerProfileId: string): Promise<SeekerProfileResponse>;

  /** Sinkronkan data CV yang disetujui ke profil (hanya field terisi, tidak menghapus data lama). */
  mergeFromCv(userId: string, data: CvProfileSyncData): Promise<CvProfileSyncResult>;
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

function mergeNormalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeCvDateForMerge(
  value: string | null | undefined,
  field: string,
): Date | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  let normalized = trimmed;
  if (/^\d{4}$/.test(trimmed)) {
    normalized = `${trimmed}-01-01`;
  } else if (/^\d{4}-\d{2}$/.test(trimmed)) {
    normalized = `${trimmed}-01`;
  }
  return parseDateOnly(normalized, field);
}

function sameDate(a: Date | null, b: Date | null): boolean {
  if (a === null || b === null) return a === b;
  return a.getTime() === b.getTime();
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
    logo_url: record.logoUrl ?? null,
    verification_status: record.verificationStatus,
    verification_reason: record.verificationReason,
    created_at: record.createdAt.toISOString(),
    updated_at: (record.updatedAt ?? record.createdAt).toISOString(),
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

    async listMySkills(userId): Promise<SeekerSkillListResponse> {
      const profile = await getProfileOrThrow(userId);
      const rows = await repository.listSeekerSkills(profile.id);
      const sorted = [...rows].sort((a, b) => {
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

    async getProfileCompleteness(userId): Promise<ProfileCompletenessResponse> {
      const profile = await repository.findSeekerProfileByUserId(userId);
      const [educations, experiences, skills] = await Promise.all([
        profile ? repository.listEducations(profile.id) : Promise.resolve([]),
        profile ? repository.listExperiences(profile.id) : Promise.resolve([]),
        profile ? repository.listSeekerSkills(profile.id) : Promise.resolve([]),
      ]);

      const sections: Array<{ key: string; filled: boolean }> = [
        {
          key: 'personal_data',
          filled: Boolean(profile && profile.fullName.trim().length > 0),
        },
        { key: 'education', filled: educations.length > 0 },
        { key: 'experience', filled: experiences.length > 0 },
        { key: 'skills', filled: skills.length > 0 },
      ];
      const missing = sections.filter((section) => !section.filled).map((section) => section.key);
      const filled = sections.length - missing.length;
      return {
        percentage: Math.round((filled / sections.length) * 100),
        missing_sections: missing,
      };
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

    async uploadCompanyLogo(userId, input): Promise<CompanyLogoResponse> {
      if (!config.logoStorage) {
        throw AppError.internal('Penyimpanan logo perusahaan belum dikonfigurasi');
      }
      const validation = validateCompanyLogoUpload({
        buffer: input.buffer,
        originalName: input.originalName,
        mimeType: input.mimeType,
      });
      const company = await repository.findCompanyByOwnerUserId(userId);
      if (!company) {
        throw AppError.notFound('Profil perusahaan tidak ditemukan');
      }

      let uploaded: { url: string };
      try {
        uploaded = await config.logoStorage.uploadLogo({
          buffer: input.buffer,
          companyId: company.id,
          originalName: input.originalName,
          mimeType: validation.mimeType,
        });
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError(
          'INTERNAL_ERROR',
          'Gagal mengunggah logo perusahaan. Silakan coba lagi.',
          {
            status: 503,
            details: [
              {
                field: 'file',
                code: 'storage_unavailable',
                message: 'Gagal mengunggah logo perusahaan',
              },
            ],
            cause: error,
          },
        );
      }

      const updatedAt = now();
      const updated = await repository.updateCompanyLogo(userId, uploaded.url, updatedAt);
      if (!updated) {
        throw AppError.notFound('Profil perusahaan tidak ditemukan');
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.COMPANY_LOGO_UPDATED,
        entity: 'companies',
        entityId: updated.id,
        metadata: { company_id: updated.id, has_logo_url: true },
      });

      return {
        id: updated.id,
        logo_url: uploaded.url,
        updated_at: (updated.updatedAt ?? updatedAt).toISOString(),
      };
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

    async mergeFromCv(userId, data): Promise<CvProfileSyncResult> {
      const profile = await ensureSeekerProfile(userId);
      const result: CvProfileSyncResult = {
        educations_created: 0,
        educations_updated: 0,
        experiences_created: 0,
        experiences_updated: 0,
        certifications_created: 0,
        certifications_updated: 0,
        skills_added: 0,
        skills_updated: 0,
        catalog_skills_created: 0,
      };

      // ---------- Pendidikan ----------
      const existingEducations = await repository.listEducations(profile.id);
      const eduByExactKey = new Map(
        existingEducations.map((item) => [
          `${mergeNormalizeText(item.institution)}|${item.degree}`,
          item,
        ]),
      );
      const eduByInstitution = new Map<string, EducationRecord[]>();
      for (const item of existingEducations) {
        const key = mergeNormalizeText(item.institution);
        const list = eduByInstitution.get(key) ?? [];
        list.push(item);
        eduByInstitution.set(key, list);
      }

      for (const item of data.education) {
        const institution = item.institution.trim();
        if (institution.length === 0) continue;
        if (!item.degree) {
          throw AppError.validation('Jenjang pendidikan wajib diisi', [
            {
              field: 'degree',
              code: 'invalid_degree',
              message: 'Jenjang pendidikan wajib diisi',
            },
          ]);
        }
        const degree = item.degree;
        const startDate = normalizeCvDateForMerge(item.start_date, 'start_date');
        const endDate = normalizeCvDateForMerge(item.end_date, 'end_date');
        ensureDateRange(
          startDate,
          endDate,
          'end_date',
          'Tanggal selesai pendidikan harus sama dengan atau setelah tanggal mulai',
        );
        const major = item.major?.trim() || null;
        const exactKey = `${mergeNormalizeText(institution)}|${degree}`;
        let existing = eduByExactKey.get(exactKey);
        if (!existing) {
          const candidates = eduByInstitution.get(mergeNormalizeText(institution)) ?? [];
          if (candidates.length === 1) existing = candidates[0];
        }

        if (existing) {
          const nextMajor = major ?? existing.major;
          const nextStart = startDate ?? existing.startDate;
          const nextEnd = endDate ?? existing.endDate;
          const changed =
            existing.institution !== institution ||
            existing.degree !== degree ||
            existing.major !== nextMajor ||
            !sameDate(existing.startDate, nextStart) ||
            !sameDate(existing.endDate, nextEnd);
          if (changed) {
            await repository.updateEducation(existing.id, {
              institution,
              degree,
              major: nextMajor,
              startDate: nextStart,
              endDate: nextEnd,
            });
            result.educations_updated += 1;
          }
        } else {
          const created = await repository.createEducation(profile.id, {
            institution,
            degree,
            major,
            startDate,
            endDate,
          });
          eduByExactKey.set(exactKey, created);
          result.educations_created += 1;
        }
      }

      // ---------- Pengalaman kerja ----------
      const existingExperiences = await repository.listExperiences(profile.id);
      const expByExactKey = new Map(
        existingExperiences.map((item) => [
          `${mergeNormalizeText(item.companyName)}|${mergeNormalizeText(item.position)}|${formatDateOnly(item.startDate) ?? ''}`,
          item,
        ]),
      );
      const expByCompanyPosition = new Map<string, ExperienceRecord[]>();
      for (const item of existingExperiences) {
        const key = `${mergeNormalizeText(item.companyName)}|${mergeNormalizeText(item.position)}`;
        const list = expByCompanyPosition.get(key) ?? [];
        list.push(item);
        expByCompanyPosition.set(key, list);
      }

      for (const item of data.experience) {
        const companyName = item.company_name.trim();
        const position = item.position.trim();
        if (companyName.length === 0 || position.length === 0) continue;
        const startDate = normalizeCvDateForMerge(item.start_date, 'start_date');
        if (!startDate) {
          throw AppError.validation('Validasi input gagal', [
            {
              field: 'start_date',
              code: 'invalid_date',
              message: 'Tanggal mulai pengalaman kerja wajib diisi',
            },
          ]);
        }
        const endDate = normalizeCvDateForMerge(item.end_date, 'end_date');
        ensureDateRange(
          startDate,
          endDate,
          'end_date',
          'Tanggal selesai pengalaman harus sama dengan atau setelah tanggal mulai',
        );
        const description = item.description?.trim() || null;
        const exactKey = `${mergeNormalizeText(companyName)}|${mergeNormalizeText(position)}|${formatDateOnly(startDate) ?? ''}`;
        let existing = expByExactKey.get(exactKey);
        if (!existing) {
          const candidates = expByCompanyPosition.get(
            `${mergeNormalizeText(companyName)}|${mergeNormalizeText(position)}`,
          );
          if (candidates?.length === 1) existing = candidates[0];
        }

        if (existing) {
          const nextDescription = description ?? existing.description;
          const nextEnd = endDate ?? existing.endDate;
          const changed =
            existing.companyName !== companyName ||
            existing.position !== position ||
            existing.description !== nextDescription ||
            !sameDate(existing.startDate, startDate) ||
            !sameDate(existing.endDate, nextEnd);
          if (changed) {
            await repository.updateExperience(existing.id, {
              companyName,
              position,
              description: nextDescription,
              startDate,
              endDate: nextEnd,
            });
            result.experiences_updated += 1;
          }
        } else {
          const created = await repository.createExperience(profile.id, {
            companyName,
            position,
            description,
            startDate,
            endDate,
          });
          expByExactKey.set(exactKey, created);
          result.experiences_created += 1;
        }
      }

      // ---------- Sertifikasi ----------
      const existingCertifications = await repository.listCertifications(profile.id);
      const certByName = new Map(
        existingCertifications.map((item) => [mergeNormalizeText(item.name), item]),
      );

      for (const item of data.certifications) {
        const name = item.name.trim();
        if (name.length === 0) continue;
        const issuedDate = normalizeCvDateForMerge(item.issued_date, 'issued_date');
        const expiryDate = normalizeCvDateForMerge(item.expiry_date, 'expiry_date');
        ensureDateRange(
          issuedDate,
          expiryDate,
          'expiry_date',
          'Tanggal kedaluwarsa sertifikasi harus sama dengan atau setelah tanggal terbit',
        );
        const issuer = item.issuer?.trim() || null;
        const key = mergeNormalizeText(name);
        const existing = certByName.get(key);
        if (existing) {
          const nextIssuer = issuer ?? existing.issuer;
          const nextIssued = issuedDate ?? existing.issuedDate;
          const nextExpiry = expiryDate ?? existing.expiryDate;
          const changed =
            existing.name !== name ||
            existing.issuer !== nextIssuer ||
            !sameDate(existing.issuedDate, nextIssued) ||
            !sameDate(existing.expiryDate, nextExpiry);
          if (changed) {
            await repository.updateCertification(existing.id, {
              name,
              issuer: nextIssuer,
              issuedDate: nextIssued,
              expiryDate: nextExpiry,
            });
            result.certifications_updated += 1;
          }
        } else {
          const created = await repository.createCertification(profile.id, {
            name,
            issuer,
            issuedDate,
            expiryDate,
          });
          certByName.set(key, created);
          result.certifications_created += 1;
        }
      }

      // ---------- Keterampilan ----------
      const existingSeekerSkills = await repository.listSeekerSkills(profile.id);
      const mergedItems: SeekerSkillWriteData[] = existingSeekerSkills.map((item) => ({
        skillId: item.skillId,
        level: item.level,
        years: item.years,
      }));
      const indexBySkillId = new Map(
        mergedItems.map((item, index) => [item.skillId, index]),
      );
      const currentById = new Map(
        existingSeekerSkills.map((item) => [item.skillId, item]),
      );
      const catalogCache = new Map<string, SkillRecord>();

      for (const item of data.skills) {
        const name = item.name.trim();
        if (name.length === 0) continue;
        const key = mergeNormalizeText(name);
        let skill = catalogCache.get(key);
        if (!skill) {
          skill = (await repository.findSkillByNameCaseInsensitive(name)) ?? undefined;
        }
        if (!skill) {
          try {
            skill = await repository.createSkill({
              name,
              category: null,
              learningResources: null,
            });
            result.catalog_skills_created += 1;
          } catch (error) {
            const fallback = await repository.findSkillByNameCaseInsensitive(name);
            if (!fallback) throw error;
            skill = fallback;
          }
        }
        catalogCache.set(key, skill);

        const existingRow = currentById.get(skill.id);
        const nextLevel = item.level ?? existingRow?.level ?? null;
        const nextYears = item.years ?? existingRow?.years ?? null;
        const existingIndex = indexBySkillId.get(skill.id);
        if (existingIndex !== undefined) {
          const currentItem = mergedItems[existingIndex];
          if (currentItem && (currentItem.level !== nextLevel || currentItem.years !== nextYears)) {
            mergedItems[existingIndex] = {
              skillId: skill.id,
              level: nextLevel,
              years: nextYears,
            };
            result.skills_updated += 1;
          }
        } else {
          mergedItems.push({
            skillId: skill.id,
            level: nextLevel,
            years: nextYears,
          });
          indexBySkillId.set(skill.id, mergedItems.length - 1);
          currentById.set(skill.id, {
            seekerId: profile.id,
            skillId: skill.id,
            skillName: skill.name,
            level: nextLevel,
            years: nextYears,
          });
          result.skills_added += 1;
        }
      }

      if (mergedItems.length > 0 || existingSeekerSkills.length > 0) {
        await repository.replaceSeekerSkills(profile.id, mergedItems);
      }

      return result;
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
