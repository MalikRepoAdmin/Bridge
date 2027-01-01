import { Router } from 'express';
import type { Request } from 'express';
import type { AuthService } from '@bridge/auth';
import { AppError } from '@bridge/shared';
import {
  CertificationInputSchema,
  CompanyIdParamsSchema,
  CompanyInputSchema,
  CompanyVerificationDecisionSchema,
  EducationInputSchema,
  ExperienceInputSchema,
  IdParamsSchema,
  ListVerificationsQuerySchema,
  SearchSkillsQuerySchema,
  SeekerProfileInputSchema,
  SeekerSkillsUpdateSchema,
  SkillInputSchema,
  VisibilityUpdateSchema,
  type CertificationInput,
  type CompanyIdParams,
  type CompanyInput,
  type CompanyVerificationDecision,
  type EducationInput,
  type ExperienceInput,
  type IdParams,
  type ListVerificationsQuery,
  type ProfilesService,
  type SearchSkillsQuery,
  type SeekerProfileInput,
  type SeekerSkillsUpdate,
  type SkillInput,
  type VisibilityUpdate,
} from '@bridge/core/profiles';
import { validate } from '../../http/middleware/validate.js';
import { createAuthenticate } from '../../http/middleware/authenticate.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { uploadCompanyLogoSingle } from './logo-upload.middleware.js';

type BodyValidated<T> = { validated?: { body?: T } };
type QueryValidated<T> = { validated?: { query?: T } };
type ParamsValidated<T> = { validated?: { params?: T } };

function getBody<T>(req: Request): T {
  const body = (req as Request & BodyValidated<T>).validated?.body;
  if (!body) throw AppError.validation('Validasi input gagal');
  return body;
}

function getQuery<T>(req: Request): T {
  const query = (req as Request & QueryValidated<T>).validated?.query;
  if (!query) throw AppError.validation('Validasi input gagal');
  return query;
}

function getParams<T>(req: Request): T {
  const params = (req as Request & ParamsValidated<T>).validated?.params;
  if (!params) throw AppError.validation('Validasi input gagal');
  return params;
}

function requireUserId(req: Request): string {
  if (!req.user) {
    throw AppError.unauthorized('Autentikasi diperlukan');
  }
  return req.user.id;
}

export interface ProfilesRouterOptions {
  profileSummary?: {
    summarizeProfile(
      userId: string,
      context?: { requestId?: string; role?: string },
    ): Promise<{
      task_id: string;
      summary: string;
      model_version: string;
      disclaimer: string;
    }>;
  };
}

export function createProfilesRouter(
  profilesService: ProfilesService,
  authService: AuthService,
  options: ProfilesRouterOptions = {},
): Router {
  const router = Router();
  const authenticate = createAuthenticate(authService);
  const seeker = requireRole('seeker');
  const employer = requireRole('employer');
  const admin = requireRole('admin');

  // ---------- T-PRF-02: Profil pencari kerja & riwayat ----------

  router.get('/me/profile', authenticate, seeker, async (req, res, next) => {
    try {
      const result = await profilesService.getSeekerProfile(requireUserId(req));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/me/profile',
    authenticate,
    seeker,
    validate({ body: SeekerProfileInputSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<SeekerProfileInput>(req);
        const result = await profilesService.updateSeekerProfile(requireUserId(req), body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me/profile/completeness', authenticate, seeker, async (req, res, next) => {
    try {
      const result = await profilesService.getProfileCompleteness(requireUserId(req));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  // T-PRF-06 / FR-PRF-07: ringkasan kompetensi profil (AI, opsional fase 5).
  router.post('/me/profile/summary', authenticate, seeker, async (req, res, next) => {
    try {
      if (!options.profileSummary) {
        throw AppError.internal('Layanan ringkasan profil tidak tersedia');
      }
      const result = await options.profileSummary.summarizeProfile(requireUserId(req), {
        ...(req.requestId ? { requestId: req.requestId } : {}),
        role: 'seeker',
      });
      res.status(202).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me/educations', authenticate, seeker, async (req, res, next) => {
    try {
      const result = await profilesService.listEducations(requireUserId(req));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/me/educations',
    authenticate,
    seeker,
    validate({ body: EducationInputSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<EducationInput>(req);
        const result = await profilesService.createEducation(requireUserId(req), body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/me/educations/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: EducationInputSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        const body = getBody<EducationInput>(req);
        const result = await profilesService.updateEducation(
          requireUserId(req),
          params.id,
          body,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/me/educations/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        await profilesService.deleteEducation(requireUserId(req), params.id);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me/experiences', authenticate, seeker, async (req, res, next) => {
    try {
      const result = await profilesService.listExperiences(requireUserId(req));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/me/experiences',
    authenticate,
    seeker,
    validate({ body: ExperienceInputSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<ExperienceInput>(req);
        const result = await profilesService.createExperience(requireUserId(req), body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/me/experiences/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: ExperienceInputSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        const body = getBody<ExperienceInput>(req);
        const result = await profilesService.updateExperience(
          requireUserId(req),
          params.id,
          body,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/me/experiences/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        await profilesService.deleteExperience(requireUserId(req), params.id);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/me/certifications', authenticate, seeker, async (req, res, next) => {
    try {
      const result = await profilesService.listCertifications(requireUserId(req));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/me/certifications',
    authenticate,
    seeker,
    validate({ body: CertificationInputSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<CertificationInput>(req);
        const result = await profilesService.createCertification(requireUserId(req), body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/me/certifications/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema, body: CertificationInputSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        const body = getBody<CertificationInput>(req);
        const result = await profilesService.updateCertification(
          requireUserId(req),
          params.id,
          body,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/me/certifications/:id',
    authenticate,
    seeker,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        await profilesService.deleteCertification(requireUserId(req), params.id);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-PRF-03: Keterampilan & katalog skill ----------

  router.put(
    '/me/skills',
    authenticate,
    seeker,
    validate({ body: SeekerSkillsUpdateSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<SeekerSkillsUpdate>(req);
        const result = await profilesService.replaceMySkills(requireUserId(req), body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/skills',
    authenticate,
    validate({ query: SearchSkillsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<SearchSkillsQuery>(req);
        const result = await profilesService.searchSkills(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/skills',
    authenticate,
    admin,
    validate({ body: SkillInputSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<SkillInput>(req);
        const result = await profilesService.adminCreateSkill(body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/skills/:id',
    authenticate,
    admin,
    validate({ params: IdParamsSchema, body: SkillInputSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        const body = getBody<SkillInput>(req);
        const result = await profilesService.adminUpdateSkill(params.id, body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/admin/skills/:id',
    authenticate,
    admin,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        await profilesService.adminDeleteSkill(params.id);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-PRF-04: Visibilitas is_searchable ----------

  router.patch(
    '/me/visibility',
    authenticate,
    seeker,
    validate({ body: VisibilityUpdateSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<VisibilityUpdate>(req);
        const result = await profilesService.updateVisibility(requireUserId(req), body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- T-PRF-05: Profil perusahaan, verifikasi & akses HR ----------

  router.get('/company', authenticate, employer, async (req, res, next) => {
    try {
      const result = await profilesService.getMyCompany(requireUserId(req));
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/company',
    authenticate,
    employer,
    validate({ body: CompanyInputSchema }),
    async (req, res, next) => {
      try {
        const body = getBody<CompanyInput>(req);
        const result = await profilesService.updateMyCompany(requireUserId(req), body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/company/logo',
    authenticate,
    employer,
    uploadCompanyLogoSingle,
    async (req, res, next) => {
      try {
        const file = (req as Request & {
          file?: { buffer: Buffer; originalname: string; mimetype: string };
        }).file;
        if (!file) {
          throw AppError.validation('Berkas logo wajib diunggah', [
            {
              field: 'file',
              code: 'required',
              message: 'Unggah satu berkas logo (PNG, JPG, WEBP, atau SVG) pada field "file"',
            },
          ]);
        }
        const result = await profilesService.uploadCompanyLogo(requireUserId(req), {
          buffer: file.buffer,
          originalName: file.originalname,
          mimeType: file.mimetype,
        });
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/company/verification',
    authenticate,
    employer,
    async (req, res, next) => {
      try {
        const result = await profilesService.submitCompanyVerification(requireUserId(req));
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/verifications',
    authenticate,
    admin,
    validate({ query: ListVerificationsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = getQuery<ListVerificationsQuery>(req);
        const result = await profilesService.listVerifications(query);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/verifications/:companyId',
    authenticate,
    admin,
    validate({ params: CompanyIdParamsSchema, body: CompanyVerificationDecisionSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<CompanyIdParams>(req);
        const body = getBody<CompanyVerificationDecision>(req);
        const result = await profilesService.decideCompanyVerification(
          requireUserId(req),
          params.companyId,
          body,
          { ...(req.requestId ? { requestId: req.requestId } : {}) },
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/seekers/:id',
    authenticate,
    employer,
    validate({ params: IdParamsSchema }),
    async (req, res, next) => {
      try {
        const params = getParams<IdParams>(req);
        const result = await profilesService.getSeekerForHr(requireUserId(req), params.id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
