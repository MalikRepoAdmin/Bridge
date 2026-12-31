import { z } from 'zod';

const DATE_STRING_PATTERN = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

export const cvDateStringSchema = z
  .string()
  .regex(DATE_STRING_PATTERN, 'Tanggal harus berformat YYYY, YYYY-MM, atau YYYY-MM-DD')
  .nullable();

export const cvDegreeSchema = z
  .enum(['sma_smk', 'd3', 'd4', 's1', 's2', 's3'])
  .nullable();

export const CvExtractionEducationSchema = z
  .object({
    institution: z.string().min(1, 'Institusi wajib diisi'),
    degree: cvDegreeSchema,
    major: z.string().nullable(),
    start_date: cvDateStringSchema,
    end_date: cvDateStringSchema,
  })
  .strict();

export const CvExtractionExperienceSchema = z
  .object({
    company_name: z.string().min(1, 'Nama perusahaan wajib diisi'),
    position: z.string().min(1, 'Posisi wajib diisi'),
    description: z.string().nullable(),
    start_date: cvDateStringSchema,
    end_date: cvDateStringSchema,
  })
  .strict();

export const CvExtractionSkillSchema = z
  .object({
    name: z.string().min(1, 'Nama keterampilan wajib diisi'),
    level: z.number().int().min(1).max(5).nullable(),
    years: z.number().min(0).nullable(),
  })
  .strict();

export const CvExtractionCertificationSchema = z
  .object({
    name: z.string().min(1, 'Nama sertifikasi wajib diisi'),
    issuer: z.string().nullable(),
    issued_date: cvDateStringSchema,
    expiry_date: cvDateStringSchema,
  })
  .strict();

export const CvExtractionSchema = z
  .object({
    education: z.array(CvExtractionEducationSchema),
    experience: z.array(CvExtractionExperienceSchema),
    skills: z.array(CvExtractionSkillSchema),
    certifications: z.array(CvExtractionCertificationSchema),
  })
  .strict();

export const CvBuilderDraftSchema = z
  .object({
    summary: z.string().min(1, 'Ringkasan CV wajib diisi'),
    sections: z.array(
      z
        .object({
          heading: z.string().min(1, 'Judul bagian wajib diisi'),
          content: z.string().min(1, 'Isi bagian wajib diisi'),
        })
        .strict(),
    ),
    missing_info: z.array(z.string()),
  })
  .strict();

export const ListMyCvsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const CvBuilderRequestSchema = z.preprocess(
  (value: unknown) => (value === undefined || value === null ? {} : value),
  z
    .object({
      target_role: z
        .string()
        .trim()
        .max(255, 'Target posisi maksimal 255 karakter')
        .nullable()
        .optional(),
    })
    .strict(),
);

export const CvReviewUpdateSchema = z
  .object({
    parsed_data: CvExtractionSchema,
  })
  .strict();

export type CvExtractionDataInput = z.infer<typeof CvExtractionSchema>;
export type CvBuilderDraftDataInput = z.infer<typeof CvBuilderDraftSchema>;
export type ListMyCvsQuery = z.infer<typeof ListMyCvsQuerySchema>;
export type CvBuilderRequest = z.infer<typeof CvBuilderRequestSchema>;
export type CvReviewUpdate = z.infer<typeof CvReviewUpdateSchema>;
