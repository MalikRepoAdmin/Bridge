import { randomUUID } from 'node:crypto';
import type { ZodType } from 'zod';
import {
  AI_ENDPOINTS,
  AiClientError,
  AppError,
  sanitizeCandidateForAi,
  type AiUsageMetadata,
} from '@bridge/shared';
import { computeSkillGap, type SkillResourceSuggestion } from '@bridge/core/agent';
import {
  AI_DISCLAIMER,
  createQuotaExceededError,
  type AiQuotaDecision,
} from './quota.js';
import {
  CareerChatAiResponseSchema,
  InterviewFeedbackAiResponseSchema,
  InterviewQuestionsAiResponseSchema,
} from './schemas.js';
import type {
  AssistantJobRecord,
  AssistantRepository,
  AssistantRequestContext,
  AssistantService,
  AssistantServiceConfig,
} from './types.js';

function parseAiResponse<T>(schema: ZodType<T>, raw: unknown, taskName: string): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new AppError('AI_OUTPUT_INVALID', `Keluaran layanan AI tidak sesuai skema (${taskName})`, {
      status: 422,
      details: result.error.issues.slice(0, 5).map((issue) => ({
        field: ['ai', ...issue.path.map(String)].join('.'),
        code: issue.code,
        message: issue.message,
      })),
    });
  }
  return result.data;
}

function toLearningResources(
  raw: AssistantJobRecord['skills'][number]['learningResources'],
): SkillResourceSuggestion[] | null {
  if (!Array.isArray(raw)) return null;
  const resources: SkillResourceSuggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as unknown as Record<string, unknown>;
    if (typeof record.title !== 'string' || record.title.trim().length === 0) continue;
    resources.push({
      title: record.title,
      ...(typeof record.url === 'string' ? { url: record.url } : {}),
      ...(typeof record.type === 'string' ? { type: record.type } : {}),
    });
  }
  return resources.length > 0 ? resources : null;
}

function jobDescriptionOf(job: AssistantJobRecord): string {
  return [job.title, job.responsibilities, job.qualifications, job.location]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join('\n');
}

/**
 * Layanan asisten karier (T-AST-01..05, T-ORC-09, TRD-07):
 * - skill gap deterministik tanpa LLM dan tanpa kuota;
 * - analisis CV async via antrean `analyze_cv`;
 * - latihan wawancara & chat karier sinkron ke backend-ai;
 * - kuota harian 20 permintaan AI/pengguna/hari (UTC+7), stateless.
 */
export function createAssistantService(config: AssistantServiceConfig): AssistantService {
  const repository: AssistantRepository = config.repository;
  const disclaimer = config.disclaimer ?? AI_DISCLAIMER;
  const now = config.now ?? (() => new Date());

  async function consumeQuota(userId: string): Promise<AiQuotaDecision> {
    const decision = await config.quota.consume(userId);
    if (!decision.allowed) {
      throw createQuotaExceededError(decision);
    }
    return decision;
  }

  async function resolveAccessibleJob(
    userId: string,
    jobId: string,
  ): Promise<AssistantJobRecord> {
    const job = await repository.findJobById(jobId);
    if (!job) {
      throw AppError.notFound('Lowongan tidak ditemukan');
    }
    if (job.status !== 'open') {
      const profile = await repository.findSeekerProfileByUserId(userId);
      const hasApplication = profile
        ? await repository.hasApplicationToJob(profile.id, job.id)
        : false;
      if (!hasApplication) {
        throw AppError.notFound('Lowongan tidak ditemukan');
      }
    }
    return job;
  }

  async function callAi<T>(input: {
    taskName: 'interview_questions' | 'interview_feedback' | 'career_chat' | 'profile_summary';
    path: string;
    body: unknown;
    userId: string;
    requestId?: string;
    signal?: AbortSignal;
  }): Promise<T> {
    const requestId = input.requestId?.trim() || `assistant-${input.taskName}-${randomUUID()}`;
    const aiTask: 'interview_questions' | 'interview_feedback' | 'career_chat' =
      input.taskName === 'profile_summary' ? 'career_chat' : input.taskName;

    const emit = (
      success: boolean,
      usage: AiUsageMetadata | undefined,
      durationMs?: number,
      errorCode?: string,
    ): void => {
      config.onAiUsage?.({
        taskName: input.taskName,
        userId: input.userId,
        requestId,
        success,
        ...(usage?.modelVersion ? { modelVersion: usage.modelVersion } : {}),
        ...(usage?.inputTokens !== undefined ? { inputTokens: usage.inputTokens } : {}),
        ...(usage?.outputTokens !== undefined ? { outputTokens: usage.outputTokens } : {}),
        ...(usage?.costUsd !== undefined ? { costUsd: usage.costUsd } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
        ...(errorCode ? { errorCode } : {}),
      });
    };

    try {
      const response = await config.aiClient.post<unknown>(input.path, input.body, {
        task: aiTask,
        requestId,
        ...(input.signal ? { signal: input.signal } : {}),
      });
      emit(true, response.usage, response.durationMs);
      return response.data as T;
    } catch (error) {
      if (error instanceof AiClientError) {
        emit(false, undefined, error.durationMs, error.code);
      } else {
        emit(false, undefined, undefined, 'AI_UNAVAILABLE');
      }
      throw error;
    }
  }

  return {
    async requestCvAnalysis(userId, input, context = {}) {
      const cv = await repository.findCvForSeeker(userId, input.cv_id);
      if (!cv || cv.deletedAt) {
        throw AppError.notFound('CV tidak ditemukan');
      }
      if (cv.parseStatus !== 'success') {
        throw AppError.validation('CV belum siap untuk dianalisis', [
          {
            field: 'cv_id',
            code: 'CV_NOT_READY',
            message: 'CV harus berstatus parse success sebelum dianalisis',
          },
        ]);
      }

      await consumeQuota(userId);

      const requestId =
        context.requestId?.trim() || `assistant-cv-analysis-${cv.id}`;
      let enqueued;
      try {
        enqueued = await config.taskQueue.enqueue({
          name: 'analyze_cv',
          payload: { cvId: cv.id },
          userId,
          role: context.role ?? 'seeker',
          requestId,
          idempotencyKey: `analyze_cv:${cv.id}:${requestId}`,
        });
      } catch {
        throw AppError.internal('Gagal menjadwalkan analisis CV. Silakan coba lagi.');
      }

      return { task_id: enqueued.taskId };
    },

    async analyzeSkillGap(userId, input) {
      const job = await resolveAccessibleJob(userId, input.job_id);
      const profile = await repository.findSeekerProfileByUserId(userId);
      const seekerSkills = profile
        ? await repository.listSeekerSkills(profile.id)
        : [];

      const learningResourcesBySkillId: Record<string, SkillResourceSuggestion[]> = {};
      for (const skill of job.skills) {
        const resources = toLearningResources(skill.learningResources);
        if (resources) learningResourcesBySkillId[skill.skillId] = resources;
      }

      return computeSkillGap({
        jobId: job.id,
        seekerSkills: seekerSkills.map((skill) => ({
          skillId: skill.skillId,
          name: skill.skillName,
          level: skill.level,
          years: skill.years,
        })),
        jobSkills: job.skills.map((skill) => ({
          skillId: skill.skillId,
          name: skill.name,
          isRequired: skill.isRequired,
          minLevel: skill.minLevel,
        })),
        learningResourcesBySkillId,
      });
    },

    async generateInterviewQuestions(userId, input, context = {}) {
      const job = input.job_id ? await resolveAccessibleJob(userId, input.job_id) : null;
      const positionTitle = input.position_title?.trim() || job?.title || '';
      if (!positionTitle) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'position_title', code: 'required', message: 'position_title wajib diisi' },
        ]);
      }
      await consumeQuota(userId);

      const cleaned = sanitizeCandidateForAi({
        position: positionTitle,
        ...(job ? { job_description: jobDescriptionOf(job) } : {}),
        ...(input.count !== undefined ? { count: input.count } : {}),
      });

      const data = await callAi<unknown>({
        taskName: 'interview_questions',
        path: AI_ENDPOINTS.interviewQuestions,
        body: cleaned,
        userId,
        ...(context.requestId ? { requestId: context.requestId } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      });
      const parsed = parseAiResponse(
        InterviewQuestionsAiResponseSchema,
        data,
        'interview_questions',
      );

      return {
        questions: parsed.questions,
        model_version: parsed.model_version,
        disclaimer,
      };
    },

    async getInterviewFeedback(userId, input, context = {}) {
      const job = input.job_id ? await resolveAccessibleJob(userId, input.job_id) : null;
      const positionTitle = input.position_title?.trim() || job?.title || '';
      if (!positionTitle) {
        throw AppError.validation('Validasi input gagal', [
          { field: 'position_title', code: 'required', message: 'position_title wajib diisi' },
        ]);
      }
      await consumeQuota(userId);

      const cleaned = sanitizeCandidateForAi({
        position: positionTitle,
        question: input.question.trim(),
        answer: input.answer.trim(),
      });

      const data = await callAi<unknown>({
        taskName: 'interview_feedback',
        path: AI_ENDPOINTS.interviewFeedback,
        body: cleaned,
        userId,
        ...(context.requestId ? { requestId: context.requestId } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      });
      const parsed = parseAiResponse(
        InterviewFeedbackAiResponseSchema,
        data,
        'interview_feedback',
      );

      return {
        feedback: parsed.feedback,
        strengths: parsed.strengths,
        improvements: parsed.improvements,
        model_version: parsed.model_version,
        disclaimer,
      };
    },

    async careerChat(userId, input, context = {}) {
      const profile = await repository.findSeekerProfileByUserId(userId);
      const skills = profile ? await repository.listSeekerSkills(profile.id) : [];
      const latestCv = profile ? await repository.findLatestParsedCv(profile.id) : null;
      const decision = await consumeQuota(userId);

      const rawContext = {
        ...(profile
          ? {
              profile: {
                full_name: profile.fullName,
                headline: profile.headline,
                location: profile.location,
                preferred_job_type: profile.preferredJobType,
                expected_salary: profile.expectedSalary,
              },
            }
          : {}),
        skills: skills.map((skill) => ({
          name: skill.skillName,
          level: skill.level,
          years: skill.years,
        })),
        ...(latestCv?.parsedData !== null && latestCv?.parsedData !== undefined
          ? { cv_summary: latestCv.parsedData }
          : {}),
        ...(input.context ? { user_context: input.context } : {}),
      };
      const profile_context = sanitizeCandidateForAi(rawContext) as Record<string, unknown>;
      const sanitizedMessage = sanitizeCandidateForAi({ message: input.message.trim() });
      const message = sanitizedMessage.message.trim() || 'Berikan saran karier umum.';

      const data = await callAi<unknown>({
        taskName: 'career_chat',
        path: AI_ENDPOINTS.careerChat,
        body: { message, profile_context },
        userId,
        ...(context.requestId ? { requestId: context.requestId } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      });
      const parsed = parseAiResponse(CareerChatAiResponseSchema, data, 'career_chat');

      return {
        answer: parsed.answer,
        model_version: parsed.model_version,
        disclaimer,
        quota: {
          limit: decision.limit,
          remaining: decision.remaining,
          reset_at: decision.resetAt.toISOString(),
        },
      };
    },

    async summarizeProfile(userId, context = {}) {
      const profile = await repository.findSeekerProfileByUserId(userId);
      if (!profile) {
        throw AppError.validation('Profil pencari kerja belum tersedia', [
          {
            field: 'profile',
            code: 'PROFILE_INCOMPLETE',
            message: 'Lengkapi profil terlebih dahulu sebelum meminta ringkasan',
          },
        ]);
      }

      const [skills, educations, experiences, certifications, latestCv] =
        await Promise.all([
          repository.listSeekerSkills(profile.id),
          repository.listEducations
            ? repository.listEducations(profile.id)
            : Promise.resolve([]),
          repository.listExperiences
            ? repository.listExperiences(profile.id)
            : Promise.resolve([]),
          repository.listCertifications
            ? repository.listCertifications(profile.id)
            : Promise.resolve([]),
          repository.findLatestParsedCv(profile.id),
        ]);

      const hasProfileContent =
        profile.fullName.trim().length > 0 ||
        skills.length > 0 ||
        educations.length > 0 ||
        experiences.length > 0 ||
        certifications.length > 0 ||
        latestCv?.parsedData !== null && latestCv?.parsedData !== undefined;
      if (!hasProfileContent) {
        throw AppError.validation('Profil belum memiliki data untuk diringkas', [
          {
            field: 'profile',
            code: 'PROFILE_INCOMPLETE',
            message: 'Lengkapi profil atau CV yang disetujui terlebih dahulu',
          },
        ]);
      }

      const rawContext = {
        profile: {
          full_name: profile.fullName,
          headline: profile.headline,
          location: profile.location,
          preferred_job_type: profile.preferredJobType,
          expected_salary: profile.expectedSalary,
        },
        skills: skills.map((skill) => ({
          name: skill.skillName,
          level: skill.level,
          years: skill.years,
        })),
        educations,
        experiences,
        certifications,
        ...(latestCv?.parsedData !== null && latestCv?.parsedData !== undefined
          ? { cv_summary: latestCv.parsedData }
          : {}),
      };
      const profile_context = sanitizeCandidateForAi(rawContext) as Record<string, unknown>;

      const data = await callAi<unknown>({
        taskName: 'profile_summary',
        path: AI_ENDPOINTS.careerChat,
        body: {
          message:
            'Susun ringkasan profil kompetensi kandidat (kompetensi utama, pengalaman, dan preferensi karier) secara singkat dan profesional berdasarkan data profil berikut.',
          profile_context,
        },
        userId,
        ...(context.requestId ? { requestId: context.requestId } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      });
      const parsed = parseAiResponse(CareerChatAiResponseSchema, data, 'profile_summary');

      return {
        task_id: randomUUID(),
        summary: parsed.answer,
        model_version: parsed.model_version,
        disclaimer,
      };
    },
  };
}
