import { z } from 'zod';

export const CvAnalysisRequestSchema = z
  .object({
    cv_id: z.string().uuid(),
  })
  .strict();

export const SkillGapRequestSchema = z
  .object({
    job_id: z.string().uuid(),
  })
  .strict();

export const InterviewQuestionsRequestSchema = z
  .object({
    job_id: z.string().uuid().nullable().optional(),
    position_title: z.string().trim().min(1).max(255).optional(),
    count: z.number().int().min(1).max(10).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.job_id || data.position_title), {
    path: ['position_title'],
    message: 'position_title wajib diisi bila job_id tidak diberikan',
  });

export const InterviewFeedbackRequestSchema = z
  .object({
    job_id: z.string().uuid().nullable().optional(),
    position_title: z.string().trim().min(1).max(255).optional(),
    question: z.string().trim().min(1).max(5000),
    answer: z.string().trim().min(1).max(10000),
  })
  .strict()
  .refine((data) => Boolean(data.job_id || data.position_title), {
    path: ['position_title'],
    message: 'position_title wajib diisi bila job_id tidak diberikan',
  });

export const ChatRequestSchema = z
  .object({
    message: z.string().trim().min(1).max(4000),
    context: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const InterviewQuestionsAiResponseSchema = z.object({
  model_version: z.string().min(1),
  questions: z.array(z.string().min(1)).min(1).max(10),
});

export const InterviewFeedbackAiResponseSchema = z.object({
  model_version: z.string().min(1),
  feedback: z.string().min(1),
  strengths: z.array(z.string().min(1)),
  improvements: z.array(z.string().min(1)),
});

export const CareerChatAiResponseSchema = z.object({
  model_version: z.string().min(1),
  answer: z.string().min(1),
});

export type CvAnalysisRequest = z.infer<typeof CvAnalysisRequestSchema>;
export type SkillGapRequest = z.infer<typeof SkillGapRequestSchema>;
export type InterviewQuestionsRequest = z.infer<typeof InterviewQuestionsRequestSchema>;
export type InterviewFeedbackRequest = z.infer<typeof InterviewFeedbackRequestSchema>;
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
