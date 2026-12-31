import type { AiClient, TaskQueuePort } from '@bridge/shared';
import type { SkillResourceSuggestion } from '@bridge/core/agent';
import type { AiQuotaService } from './quota.js';

export interface AssistantProfileRecord {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  location: string | null;
  preferredJobType: string | null;
  expectedSalary: number | null;
  headline: string | null;
}

export interface AssistantSeekerSkill {
  skillId: string;
  skillName: string;
  level: number | null;
  years: number | null;
}

export interface AssistantCvRecord {
  id: string;
  seekerId: string;
  parseStatus: 'pending' | 'processing' | 'success' | 'failed';
  deletedAt: Date | null;
  parsedData?: unknown;
}

export interface AssistantJobSkill {
  skillId: string;
  name: string;
  isRequired: boolean;
  minLevel: number | null;
  learningResources?: SkillResourceSuggestion[] | null;
}

export interface AssistantJobRecord {
  id: string;
  title: string;
  responsibilities: string | null;
  qualifications: string | null;
  location: string | null;
  jobType: string;
  status: 'draft' | 'open' | 'closed';
  skills: AssistantJobSkill[];
}

export interface AssistantRepository {
  findSeekerProfileByUserId(userId: string): Promise<AssistantProfileRecord | null>;
  listSeekerSkills(seekerId: string): Promise<AssistantSeekerSkill[]>;
  findCvForSeeker(userId: string, cvId: string): Promise<AssistantCvRecord | null>;
  findJobById(jobId: string): Promise<AssistantJobRecord | null>;
  hasApplicationToJob(seekerProfileId: string, jobId: string): Promise<boolean>;
  findLatestParsedCv(seekerId: string): Promise<AssistantCvRecord | null>;
  listEducations?(seekerId: string): Promise<AssistantEducationRecord[]>;
  listExperiences?(seekerId: string): Promise<AssistantExperienceRecord[]>;
  listCertifications?(seekerId: string): Promise<AssistantCertificationRecord[]>;
}

export interface AssistantEducationRecord {
  institution: string;
  degree: string;
  major: string | null;
  startDate: string | null;
  endDate: string | null;
}

export interface AssistantExperienceRecord {
  companyName: string;
  position: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
}

export interface AssistantCertificationRecord {
  name: string;
  issuer: string | null;
  issuedDate: string | null;
  expiryDate: string | null;
}

export interface ApiAiUsageEvent {
  taskName: 'interview_questions' | 'interview_feedback' | 'career_chat' | 'agent_propose' | 'profile_summary';
  userId: string;
  requestId?: string;
  success: boolean;
  modelVersion?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  durationMs?: number;
  errorCode?: string;
}

export interface AssistantLogger {
  info?(data: Record<string, unknown>, message?: string): void;
  warn?(data: Record<string, unknown>, message?: string): void;
  error?(data: Record<string, unknown>, message?: string): void;
}

export interface AssistantServiceConfig {
  repository: AssistantRepository;
  aiClient: Pick<AiClient, 'post'>;
  quota: AiQuotaService;
  taskQueue: TaskQueuePort;
  onAiUsage?: (event: ApiAiUsageEvent) => void;
  logger?: AssistantLogger;
  disclaimer?: string;
  now?: () => Date;
}

export interface AssistantRequestContext {
  requestId?: string;
  role?: string;
  signal?: AbortSignal;
}

export interface InterviewQuestionsResponse {
  questions: string[];
  model_version: string;
  disclaimer: string;
}

export interface InterviewFeedbackResponse {
  feedback: string;
  strengths: string[];
  improvements: string[];
  model_version: string;
  disclaimer: string;
}

export interface ChatQuotaInfo {
  limit: number;
  remaining: number;
  reset_at: string;
}

export interface ChatResponse {
  answer: string;
  model_version: string;
  disclaimer: string;
  quota: ChatQuotaInfo;
}

export interface AssistantService {
  requestCvAnalysis(
    userId: string,
    input: { cv_id: string },
    context?: AssistantRequestContext,
  ): Promise<{ task_id: string }>;
  analyzeSkillGap(
    userId: string,
    input: { job_id: string },
  ): Promise<{
    job_id: string;
    gaps: Array<{
      skill_id: string;
      name: string;
      gap_type: 'missing' | 'level_below_min' | 'level_unknown';
      is_required: boolean;
      min_level: number | null;
      user_level: number | null;
      learning_suggestions: SkillResourceSuggestion[];
    }>;
    summary: { total_required: number; missing_required: number; matched: number };
    note: string;
  }>;
  generateInterviewQuestions(
    userId: string,
    input: { job_id?: string | null; position_title?: string; count?: number },
    context?: AssistantRequestContext,
  ): Promise<InterviewQuestionsResponse>;
  getInterviewFeedback(
    userId: string,
    input: {
      job_id?: string | null;
      position_title?: string;
      question: string;
      answer: string;
    },
    context?: AssistantRequestContext,
  ): Promise<InterviewFeedbackResponse>;
  careerChat(
    userId: string,
    input: { message: string; context?: Record<string, unknown> },
    context?: AssistantRequestContext,
  ): Promise<ChatResponse>;
  summarizeProfile(
    userId: string,
    context?: AssistantRequestContext,
  ): Promise<{
    task_id: string;
    summary: string;
    model_version: string;
    disclaimer: string;
  }>;
}
