import { z } from 'zod';
import {
  CRITERION_TYPES,
  JOB_STATUSES,
  JOB_TYPES,
} from './types.js';

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidSchema = z
  .string()
  .regex(UUID_PATTERN, 'ID harus berupa UUID yang valid');

function optionalNullableString(maxLength?: number) {
  const base = z.string().trim();
  const withMax = maxLength
    ? base.max(maxLength, `Maksimal ${maxLength} karakter`)
    : base;
  return withMax
    .nullable()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      return value.length === 0 ? null : value;
    });
}

function optionalNullableText() {
  return z
    .string()
    .trim()
    .nullable()
    .optional()
    .transform((value) => {
      if (value === undefined) return undefined;
      if (value === null) return null;
      return value.length === 0 ? null : value;
    });
}

const salarySchema = z
  .number()
  .int('Gaji harus bilangan bulat')
  .min(0, 'Gaji minimal 0')
  .max(2147483647, 'Gaji terlalu besar')
  .nullable()
  .optional();

export const JobInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Judul lowongan wajib diisi')
      .max(255, 'Judul lowongan maksimal 255 karakter'),
    responsibilities: optionalNullableText(),
    qualifications: optionalNullableText(),
    location: optionalNullableString(255),
    is_remote: z.boolean({ message: 'is_remote harus berupa boolean' }).default(false),
    job_type: z.enum(JOB_TYPES, { message: 'Jenis pekerjaan tidak valid' }),
    salary_min: salarySchema,
    salary_max: salarySchema,
  })
  .refine(
    (data) =>
      data.salary_min === undefined ||
      data.salary_min === null ||
      data.salary_max === undefined ||
      data.salary_max === null ||
      data.salary_min <= data.salary_max,
    {
      path: ['salary_max'],
      message: 'Gaji minimum tidak boleh melebihi gaji maksimum',
    },
  );

export const JobSkillInputSchema = z.object({
  skill_id: z.string().regex(UUID_PATTERN, 'skill_id harus berupa UUID yang valid'),
  is_required: z.boolean({ message: 'is_required harus berupa boolean' }),
  min_level: z
    .number()
    .int('Level minimal harus bilangan bulat')
    .min(1, 'Level minimal 1')
    .max(5, 'Level minimal maksimal 5')
    .nullable()
    .optional(),
});

export const JobSkillsUpdateSchema = z.object({
  skills: z.array(JobSkillInputSchema),
});

export const JobCriterionInputSchema = z.object({
  type: z.enum(CRITERION_TYPES, { message: 'Tipe indikator tidak valid' }),
  description: z
    .string()
    .trim()
    .min(1, 'Deskripsi indikator wajib diisi'),
  weight: z
    .number()
    .min(0, 'Bobot minimal 0')
    .max(100, 'Bobot maksimal 100')
    .refine(
      (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6,
      'Bobot maksimal 2 angka desimal',
    ),
  is_mandatory: z.boolean({ message: 'is_mandatory harus berupa boolean' }),
});

export const JobCriteriaUpdateSchema = z.object({
  criteria: z
    .array(JobCriterionInputSchema)
    .min(1, 'Minimal satu indikator seleksi wajib diisi'),
});

export const ListMyJobsQuerySchema = z.object({
  status: z
    .enum(JOB_STATUSES, { message: 'Status lowongan tidak valid' })
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const queryBooleanSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    return value === true || value === 'true' || value === '1';
  });

export const SearchPublicJobsQuerySchema = z
  .object({
    q: z.string().trim().max(255, 'Kata kunci maksimal 255 karakter').optional(),
    location: z.string().trim().max(255, 'Lokasi maksimal 255 karakter').optional(),
    job_type: z
      .enum(JOB_TYPES, { message: 'Jenis pekerjaan tidak valid' })
      .optional(),
    salary_min: z.coerce
      .number()
      .int('Gaji minimum harus bilangan bulat')
      .min(0, 'Gaji minimum minimal 0')
      .max(2147483647, 'Gaji minimum terlalu besar')
      .optional(),
    salary_max: z.coerce
      .number()
      .int('Gaji maksimum harus bilangan bulat')
      .min(0, 'Gaji maksimum minimal 0')
      .max(2147483647, 'Gaji maksimum terlalu besar')
      .optional(),
    is_remote: queryBooleanSchema,
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine(
    (data) =>
      data.salary_min === undefined ||
      data.salary_max === undefined ||
      data.salary_min <= data.salary_max,
    {
      path: ['salary_max'],
      message: 'Gaji minimum tidak boleh melebihi gaji maksimum',
    },
  );

export const JobIdParamsSchema = z.object({
  id: uuidSchema,
});

export type JobInput = z.infer<typeof JobInputSchema>;
export type JobSkillInput = z.infer<typeof JobSkillInputSchema>;
export type JobSkillsUpdate = z.infer<typeof JobSkillsUpdateSchema>;
export type JobCriterionInput = z.infer<typeof JobCriterionInputSchema>;
export type JobCriteriaUpdate = z.infer<typeof JobCriteriaUpdateSchema>;
export type ListMyJobsQuery = z.infer<typeof ListMyJobsQuerySchema>;
export type SearchPublicJobsQuery = z.infer<typeof SearchPublicJobsQuerySchema>;
export type JobIdParams = z.infer<typeof JobIdParamsSchema>;
