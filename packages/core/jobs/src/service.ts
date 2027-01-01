import { AppError, containsProtectedAttributeText, type TaskQueuePort } from '@bridge/shared';
import { AUDIT_ACTIONS, type AuditRecorder } from '@bridge/core/audit';
import type {
  JobCriteriaUpdate,
  JobInput,
  JobSkillsUpdate,
  ListMyJobsQuery,
  SearchPublicJobsQuery,
} from './schemas.js';
import type {
  AnalyzeJobResponse,
  CriteriaTemplateResponse,
  JobCriterionRecord,
  JobCriterionResponse,
  JobCriterionWriteData,
  JobCriteriaResponse,
  JobListResponse,
  JobRecord,
  JobResponse,
  JobSkillRecord,
  JobSkillResponse,
  JobSkillWriteData,
  JobWriteData,
  JobsRepository,
  PublishJobResponse,
} from './types.js';
import {
  DEFAULT_CRITERIA_WEIGHTS,
  DEFAULT_JOB_CRITERIA_TEMPLATE,
} from './types.js';

export interface JobsServiceConfig {
  audit: AuditRecorder;
  taskQueue?: TaskQueuePort;
  now?: () => Date;
}

export interface JobActionContext {
  requestId?: string;
  role?: string;
}

export interface JobsService {
  createJob(userId: string, input: JobInput): Promise<JobResponse>;
  getCriteriaTemplate(): CriteriaTemplateResponse;
  listMyJobs(userId: string, query: ListMyJobsQuery): Promise<JobListResponse>;
  getMyJob(userId: string, jobId: string): Promise<JobResponse>;
  updateJob(userId: string, jobId: string, input: JobInput): Promise<JobResponse>;
  replaceJobSkills(
    userId: string,
    jobId: string,
    input: JobSkillsUpdate,
  ): Promise<JobResponse>;
  replaceJobCriteria(
    userId: string,
    jobId: string,
    input: JobCriteriaUpdate,
    context?: JobActionContext,
  ): Promise<JobCriteriaResponse>;
  analyzeJob(
    userId: string,
    jobId: string,
    context?: JobActionContext,
  ): Promise<AnalyzeJobResponse>;
  publishJob(
    userId: string,
    jobId: string,
    context?: JobActionContext,
  ): Promise<PublishJobResponse>;
  closeJob(
    userId: string,
    jobId: string,
    context?: JobActionContext,
  ): Promise<JobResponse>;
  searchPublicJobs(query: SearchPublicJobsQuery): Promise<JobListResponse>;
  getPublicJob(jobId: string): Promise<JobResponse>;
}

function roundWeight(value: number): number {
  return Math.round(value * 100) / 100;
}

function sumCriteriaWeight(criteria: Array<{ weight: number }>): number {
  return roundWeight(criteria.reduce((total, item) => total + item.weight, 0));
}

function normalizeJobInput(input: JobInput): JobWriteData {
  const title = input.title.trim();
  if (title.length === 0) {
    throw AppError.validation('Validasi input gagal', [
      { field: 'title', code: 'too_small', message: 'Judul lowongan wajib diisi' },
    ]);
  }
  const salaryMin = input.salary_min ?? null;
  const salaryMax = input.salary_max ?? null;
  if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
    throw AppError.validation('Validasi input gagal', [
      {
        field: 'salary_max',
        code: 'invalid_salary_range',
        message: 'Gaji minimum tidak boleh melebihi gaji maksimum',
      },
    ]);
  }
  return {
    title,
    responsibilities: input.responsibilities ?? null,
    qualifications: input.qualifications ?? null,
    location: input.location ?? null,
    isRemote: input.is_remote,
    jobType: input.job_type,
    salaryMin,
    salaryMax,
  };
}

function toJobSkillResponse(record: JobSkillRecord): JobSkillResponse {
  return {
    skill_id: record.skillId,
    name: record.name,
    is_required: record.isRequired,
    min_level: record.minLevel,
  };
}

function toJobCriterionResponse(record: JobCriterionRecord): JobCriterionResponse {
  return {
    id: record.id,
    type: record.type,
    description: record.description,
    weight: record.weight,
    is_mandatory: record.isMandatory,
  };
}

function toJobResponse(record: JobRecord): JobResponse {
  const skills = [...record.skills].sort((a, b) => {
    const byName = a.name.localeCompare(b.name, 'id');
    if (byName !== 0) return byName;
    return a.skillId.localeCompare(b.skillId);
  });
  return {
    id: record.id,
    company_id: record.companyId,
    company_name: record.companyName,
    company_verified: record.companyVerificationStatus === 'verified',
    company_logo_url: record.companyLogoUrl ?? null,
    title: record.title,
    responsibilities: record.responsibilities,
    qualifications: record.qualifications,
    location: record.location,
    is_remote: record.isRemote,
    job_type: record.jobType,
    salary_min: record.salaryMin,
    salary_max: record.salaryMax,
    status: record.status,
    published_at: record.publishedAt ? record.publishedAt.toISOString() : null,
    skills: skills.map(toJobSkillResponse),
    criteria: record.criteria.map(toJobCriterionResponse),
    created_at: record.createdAt.toISOString(),
    updated_at: record.updatedAt.toISOString(),
  };
}

function normalizeCriteriaInput(
  input: JobCriteriaUpdate,
): JobCriterionWriteData[] {
  if (input.criteria.length === 0) {
    throw AppError.validation('Validasi input gagal', [
      {
        field: 'criteria',
        code: 'too_small',
        message: 'Minimal satu indikator seleksi wajib diisi',
      },
    ]);
  }
  return input.criteria.map((item, index) => {
    const description = item.description.trim();
    if (description.length === 0) {
      throw AppError.validation('Validasi input gagal', [
        {
          field: `criteria.${index}.description`,
          code: 'too_small',
          message: 'Deskripsi indikator wajib diisi',
        },
      ]);
    }
    if (containsProtectedAttributeText(description)) {
      throw AppError.validation('Validasi input gagal', [
        {
          field: `criteria.${index}.description`,
          code: 'protected_attribute_not_allowed',
          message:
            'Indikator seleksi tidak boleh memakai atribut dilindungi (jenis kelamin, agama, suku, usia/tanggal lahir, status pernikahan, foto, disabilitas)',
        },
      ]);
    }
    if (
      !Number.isFinite(item.weight) ||
      item.weight < 0 ||
      item.weight > 100 ||
      Math.abs(item.weight * 100 - Math.round(item.weight * 100)) >= 1e-6
    ) {
      throw AppError.validation('Validasi input gagal', [
        {
          field: `criteria.${index}.weight`,
          code: 'invalid_weight',
          message: 'Bobot harus 0–100 dengan maksimal 2 angka desimal',
        },
      ]);
    }
    return {
      type: item.type,
      description,
      weight: roundWeight(item.weight),
      isMandatory: item.is_mandatory,
    };
  });
}

export function createJobsService(
  repository: JobsRepository,
  config: JobsServiceConfig,
): JobsService {
  const now = config.now ?? (() => new Date());

  async function findOwnedJob(userId: string, jobId: string): Promise<JobRecord> {
    const job = await repository.findJobById(jobId);
    if (!job) {
      throw AppError.notFound('Lowongan tidak ditemukan');
    }
    if (job.companyOwnerUserId !== userId) {
      throw AppError.forbidden('Anda tidak memiliki akses ke lowongan ini');
    }
    return job;
  }

  async function enqueueRecurringMatch(
    jobId: string,
    userId: string,
    context: JobActionContext,
  ): Promise<void> {
    if (!config.taskQueue) return;
    const requestId = context.requestId?.trim() || 'job-criteria-change';
    await config.taskQueue.enqueue({
      name: 'match',
      payload: { jobId, trigger: 'hr_request' },
      userId,
      role: context.role ?? 'employer',
      requestId,
      idempotencyKey: `match:${jobId}:hr_request:${requestId}:${now().getTime()}`,
    });
  }

  return {
    async createJob(userId, input): Promise<JobResponse> {
      const company = await repository.findCompanyByOwnerUserId(userId);
      if (!company) {
        throw AppError.forbidden('Profil perusahaan belum dibuat');
      }
      const data = normalizeJobInput(input);
      const created = await repository.createJob(company.id, data, now());
      return toJobResponse(created);
    },

    getCriteriaTemplate(): CriteriaTemplateResponse {
      return {
        weights: { ...DEFAULT_CRITERIA_WEIGHTS },
        criteria: DEFAULT_JOB_CRITERIA_TEMPLATE.map((item) => ({ ...item })),
      };
    },

    async listMyJobs(userId, query): Promise<JobListResponse> {
      const company = await repository.findCompanyByOwnerUserId(userId);
      if (!company) {
        return {
          data: [],
          meta: { page: query.page, limit: query.limit, total: 0 },
        };
      }
      const result = await repository.listJobsByCompany(company.id, {
        ...(query.status ? { status: query.status } : {}),
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toJobResponse),
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async getMyJob(userId, jobId): Promise<JobResponse> {
      const job = await findOwnedJob(userId, jobId);
      return toJobResponse(job);
    },

    async updateJob(userId, jobId, input): Promise<JobResponse> {
      await findOwnedJob(userId, jobId);
      const data = normalizeJobInput(input);
      const updated = await repository.updateJob(jobId, data);
      return toJobResponse(updated);
    },

    async replaceJobSkills(userId, jobId, input): Promise<JobResponse> {
      await findOwnedJob(userId, jobId);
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
      const items: JobSkillWriteData[] = input.skills.map((item) => ({
        skillId: item.skill_id,
        isRequired: item.is_required,
        minLevel: item.min_level ?? null,
      }));
      const updated = await repository.replaceJobSkills(jobId, items);
      return toJobResponse(updated);
    },

    async replaceJobCriteria(
      userId,
      jobId,
      input,
      context = {},
    ): Promise<JobCriteriaResponse> {
      const job = await findOwnedJob(userId, jobId);
      const items = normalizeCriteriaInput(input);
      const totalWeight = sumCriteriaWeight(items);
      const isValid = Math.abs(totalWeight - 100) < 0.005;

      if (job.status === 'open' && !isValid) {
        throw AppError.validation('Validasi input gagal', [
          {
            field: 'criteria',
            code: 'WEIGHT_TOTAL_NOT_100',
            message: `Total bobot indikator harus 100 (sekarang ${totalWeight})`,
          },
        ]);
      }

      const oldTotalWeight = sumCriteriaWeight(job.criteria);
      const updated = await repository.replaceJobCriteria(jobId, items);

      if (job.status === 'open') {
        await config.audit.record({
          userId,
          action: AUDIT_ACTIONS.JOB_CRITERIA_CHANGED,
          entity: 'jobs',
          entityId: job.id,
          metadata: {
            old_total_weight: oldTotalWeight,
            new_total_weight: totalWeight,
            criteria_count: items.length,
          },
        });
        await enqueueRecurringMatch(job.id, userId, context);
      }

      return {
        criteria: updated.criteria.map(toJobCriterionResponse),
        total_weight: totalWeight,
        is_valid: isValid,
      };
    },

    async analyzeJob(userId, jobId, context = {}): Promise<AnalyzeJobResponse> {
      const job = await findOwnedJob(userId, jobId);
      if (!config.taskQueue) {
        throw AppError.internal('Antrean tugas tidak tersedia untuk analisis lowongan');
      }

      const requestId = context.requestId?.trim() || 'job-analyze';
      const role = context.role ?? 'employer';
      const enqueued = await config.taskQueue.enqueue({
        name: 'analyze_job',
        payload: { jobId: job.id },
        userId,
        role,
        requestId,
        idempotencyKey: `analyze_job:${job.id}:${requestId}:${now().getTime()}`,
      });

      return { task_id: enqueued.taskId };
    },

    async publishJob(userId, jobId, context = {}): Promise<PublishJobResponse> {
      const job = await findOwnedJob(userId, jobId);
      if (job.status === 'open') {
        throw AppError.conflict('Lowongan sudah dipublikasikan');
      }
      if (job.status === 'closed') {
        throw AppError.conflict('Lowongan sudah ditutup');
      }

      const details: Array<{ field: string; code?: string; message: string }> = [];

      if (job.companyVerificationStatus !== 'verified') {
        details.push({
          field: 'company.verification_status',
          code: 'COMPANY_NOT_VERIFIED',
          message: 'Perusahaan belum terverifikasi',
        });
      }

      const totalWeight = sumCriteriaWeight(job.criteria);
      if (job.criteria.length === 0) {
        details.push({
          field: 'criteria',
          code: 'CRITERIA_REQUIRED',
          message: 'Minimal satu indikator seleksi wajib diisi',
        });
      }
      if (Math.abs(totalWeight - 100) >= 0.005) {
        details.push({
          field: 'criteria',
          code: 'WEIGHT_TOTAL_NOT_100',
          message: `Total bobot indikator harus 100 (sekarang ${totalWeight})`,
        });
      }

      if (job.title.trim().length === 0) {
        details.push({
          field: 'title',
          code: 'TITLE_REQUIRED',
          message: 'Judul lowongan wajib diisi',
        });
      }
      if (!job.responsibilities || job.responsibilities.trim().length === 0) {
        details.push({
          field: 'responsibilities',
          code: 'RESPONSIBILITIES_REQUIRED',
          message: 'Tanggung jawab wajib diisi',
        });
      }
      if (!job.qualifications || job.qualifications.trim().length === 0) {
        details.push({
          field: 'qualifications',
          code: 'QUALIFICATIONS_REQUIRED',
          message: 'Kualifikasi wajib diisi',
        });
      }
      if (!job.isRemote && (!job.location || job.location.trim().length === 0)) {
        details.push({
          field: 'location',
          code: 'LOCATION_REQUIRED',
          message: 'Lokasi wajib diisi bila lowongan tidak remote',
        });
      }
      if (!job.jobType) {
        details.push({
          field: 'job_type',
          code: 'JOB_TYPE_REQUIRED',
          message: 'Jenis pekerjaan wajib diisi',
        });
      }
      if (!job.skills.some((skill) => skill.isRequired)) {
        details.push({
          field: 'skills',
          code: 'REQUIRED_SKILL_MISSING',
          message: 'Minimal satu keterampilan wajib (is_required=true) harus dipilih',
        });
      }

      if (details.length > 0) {
        throw AppError.validation('Lowongan belum memenuhi syarat publikasi', details);
      }

      const updated = await repository.publishJobIfDraft(job.id, now());
      if (!updated) {
        throw AppError.conflict('Status lowongan sudah berubah; publikasi dibatalkan');
      }
      const requestId = context.requestId?.trim() || 'job-publish';
      const role = context.role ?? 'employer';

      if (config.taskQueue) {
        try {
          await config.taskQueue.enqueue({
            name: 'embed_job',
            payload: { jobId: updated.id },
            userId,
            role,
            requestId,
            idempotencyKey: `embed_job:${updated.id}:published`,
          });
          await config.taskQueue.enqueue({
            name: 'assess_job_risk',
            payload: { jobId: updated.id, trigger: 'publish' },
            userId,
            role,
            requestId,
            idempotencyKey: `assess_job_risk:${updated.id}:publish`,
          });
          await config.taskQueue.enqueue({
            name: 'match',
            payload: { jobId: updated.id, trigger: 'job_published' },
            userId,
            role,
            requestId,
            idempotencyKey: `match:${updated.id}:job_published`,
          });
        } catch (error) {
          await repository.revertPublishedJobToDraft(job.id).catch(() => undefined);
          throw error;
        }
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.JOB_PUBLISHED,
        entity: 'jobs',
        entityId: updated.id,
        metadata: {
          status_from: 'draft',
          status_to: 'open',
          ...(updated.publishedAt
            ? { published_at: updated.publishedAt.toISOString() }
            : {}),
        },
      });

      return {
        id: updated.id,
        status: 'open',
        embedding_status: 'processing',
      };
    },

    async closeJob(userId, jobId): Promise<JobResponse> {
      const job = await findOwnedJob(userId, jobId);
      if (job.status === 'closed') {
        throw AppError.conflict('Lowongan sudah ditutup');
      }
      if (job.status !== 'open') {
        throw AppError.conflict('Lowongan belum dipublikasikan');
      }

      const updated = await repository.closeJobIfOpen(job.id, now());
      if (!updated) {
        throw AppError.conflict('Status lowongan sudah berubah; penutupan dibatalkan');
      }

      await config.audit.record({
        userId,
        action: AUDIT_ACTIONS.JOB_CLOSED,
        entity: 'jobs',
        entityId: updated.id,
        metadata: {
          status_from: 'open',
          status_to: 'closed',
        },
      });

      return toJobResponse(updated);
    },

    async searchPublicJobs(query): Promise<JobListResponse> {
      const q = query.q?.trim();
      const location = query.location?.trim();
      const result = await repository.searchPublicJobs({
        ...(q ? { q } : {}),
        ...(location ? { location } : {}),
        ...(query.job_type ? { jobType: query.job_type } : {}),
        ...(query.salary_min !== undefined ? { salaryMin: query.salary_min } : {}),
        ...(query.salary_max !== undefined ? { salaryMax: query.salary_max } : {}),
        ...(query.is_remote !== undefined ? { isRemote: query.is_remote } : {}),
        page: query.page,
        limit: query.limit,
      });
      return {
        data: result.data.map(toJobResponse),
        meta: { page: query.page, limit: query.limit, total: result.total },
      };
    },

    async getPublicJob(jobId): Promise<JobResponse> {
      const job = await repository.findPublicJobById(jobId);
      if (!job) {
        throw AppError.notFound('Lowongan tidak ditemukan');
      }
      return toJobResponse(job);
    },
  };
}
