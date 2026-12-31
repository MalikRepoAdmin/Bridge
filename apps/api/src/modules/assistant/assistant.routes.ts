import { Router, type Request } from 'express';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  ChatRequestSchema,
  CvAnalysisRequestSchema,
  InterviewFeedbackRequestSchema,
  InterviewQuestionsRequestSchema,
  SkillGapRequestSchema,
  type AssistantService,
  type ChatRequest,
  type CvAnalysisRequest,
  type InterviewFeedbackRequest,
  type InterviewQuestionsRequest,
  type SkillGapRequest,
} from '@bridge/core/assistant';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';

type BodyValidated<T> = { validated?: { body?: T } };

function requireUserId(req: Request): string {
  if (!req.user) throw AppError.unauthorized('Autentikasi diperlukan');
  return req.user.id;
}

function getBody<T>(req: Request): T {
  const body = (req as Request & BodyValidated<T>).validated?.body;
  if (!body) throw AppError.validation('Validasi input gagal');
  return body;
}

function contextOf(req: Request): { requestId?: string; role?: string } {
  return {
    ...(req.requestId ? { requestId: req.requestId } : {}),
    ...(req.user ? { role: req.user.role } : {}),
  };
}

export function createAssistantRouter(
  assistantService: AssistantService,
  authService: AuthService,
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const seeker = requireRole('seeker');

  // T-AST-02 / FR-AST-01: analisis kualitas CV async (kuota AI).
  router.post(
    '/assistant/cv-analysis',
    authenticate,
    seeker,
    validate({ body: CvAnalysisRequestSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<CvAnalysisRequest>(req);
        const result = await assistantService.requestCvAnalysis(
          requireUserId(req),
          body,
          contextOf(req),
        );
        res.status(202).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AST-01 / FR-AST-02: skill gap deterministik (tanpa LLM, tanpa kuota).
  router.post(
    '/assistant/skill-gap',
    authenticate,
    seeker,
    validate({ body: SkillGapRequestSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<SkillGapRequest>(req);
        const result = await assistantService.analyzeSkillGap(requireUserId(req), body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AST-03 / FR-AST-03: pertanyaan latihan wawancara (kuota AI).
  router.post(
    '/assistant/interview/questions',
    authenticate,
    seeker,
    validate({ body: InterviewQuestionsRequestSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<InterviewQuestionsRequest>(req);
        const result = await assistantService.generateInterviewQuestions(
          requireUserId(req),
          body,
          contextOf(req),
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AST-03 / FR-AST-03: umpan balik jawaban wawancara (kuota AI).
  router.post(
    '/assistant/interview/feedback',
    authenticate,
    seeker,
    validate({ body: InterviewFeedbackRequestSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<InterviewFeedbackRequest>(req);
        const result = await assistantService.getInterviewFeedback(
          requireUserId(req),
          body,
          contextOf(req),
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // T-AST-04 / FR-AST-04: tanya jawab karier stateless dengan konteks profil.
  router.post(
    '/assistant/chat',
    authenticate,
    seeker,
    validate({ body: ChatRequestSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<ChatRequest>(req);
        const result = await assistantService.careerChat(
          requireUserId(req),
          body,
          contextOf(req),
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
