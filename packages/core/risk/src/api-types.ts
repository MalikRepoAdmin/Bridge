import { z } from 'zod';
import { RISK_LEVELS, type RiskLevel } from '../config/risk-signals.js';
import type { RiskSignal } from './types.js';

export const RiskLevelSchema = z.enum(RISK_LEVELS);

export const RiskAssessmentListQuerySchema = z.object({
  level: RiskLevelSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type RiskAssessmentListQuery = z.infer<typeof RiskAssessmentListQuerySchema>;

export const RiskClarificationRequestSchema = z
  .object({
    message: z.string().trim().min(1, 'message wajib diisi').max(5000),
  })
  .strict();

export type RiskClarificationRequest = z.infer<typeof RiskClarificationRequestSchema>;

export const RiskReviewRequestSchema = z
  .object({
    note: z.string().max(4000, 'note terlalu panjang').nullable().optional(),
  })
  .strict()
  .optional();

export type RiskReviewRequest = z.infer<typeof RiskReviewRequestSchema>;

export interface RiskClarificationRecord {
  id: string;
  jobId: string;
  companyId: string;
  message: string;
  createdAt: Date;
}

export interface RiskAssessmentRecord {
  id: string;
  jobId: string;
  riskScore: number | null;
  riskLevel: RiskLevel;
  signals: RiskSignal[];
  computedAt: Date;
  clarification: RiskClarificationRecord | null;
}

export interface RiskJobRecord {
  id: string;
  status: string;
  companyId: string;
  companyOwnerUserId: string;
}

export interface RiskClarificationResponse {
  id: string;
  job_id: string;
  company_id: string;
  message: string;
  created_at: string;
}

export interface RiskAssessmentResponse {
  id: string;
  job_id: string;
  risk_score: number | null;
  risk_level: RiskLevel;
  signals: RiskSignal[];
  computed_at: string;
  disclaimer: string;
  clarification: RiskClarificationResponse | null;
}

export interface RiskAssessmentListResponse {
  data: RiskAssessmentResponse[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface RiskRepository {
  findJobForRisk(jobId: string): Promise<RiskJobRecord | null>;
  findLatestAssessmentForJob(jobId: string): Promise<RiskAssessmentRecord | null>;
  listLatestAssessments(input: {
    level?: RiskLevel;
    page: number;
    limit: number;
  }): Promise<{ data: RiskAssessmentRecord[]; total: number }>;
  createClarification(input: {
    jobId: string;
    companyId: string;
    message: string;
    createdAt: Date;
  }): Promise<RiskClarificationRecord>;
}
