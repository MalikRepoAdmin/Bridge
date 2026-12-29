import { z } from 'zod';
import {
  DEGREE_LEVELS,
  JOB_TYPES,
  VERIFICATION_STATUSES,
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

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal harus berformat YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Tanggal tidak valid');

export const SeekerProfileInputSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(1, 'Nama lengkap wajib diisi')
    .max(255, 'Nama lengkap maksimal 255 karakter'),
  phone: optionalNullableString(50),
  location: optionalNullableString(255),
  preferred_job_type: z
    .enum(JOB_TYPES, { message: 'Jenis pekerjaan yang diinginkan tidak valid' })
    .nullable()
    .optional(),
  expected_salary: z
    .number()
    .int('Ekspektasi gaji harus bilangan bulat')
    .min(0, 'Ekspektasi gaji minimal 0')
    .max(2147483647, 'Ekspektasi gaji terlalu besar')
    .nullable()
    .optional(),
  headline: optionalNullableText(),
});

export const EducationInputSchema = z
  .object({
    institution: z
      .string()
      .trim()
      .min(1, 'Institusi wajib diisi')
      .max(255, 'Institusi maksimal 255 karakter'),
    degree: z.enum(DEGREE_LEVELS, { message: 'Jenjang pendidikan tidak valid' }),
    major: optionalNullableString(255),
    start_date: dateOnlySchema.nullable().optional(),
    end_date: dateOnlySchema.nullable().optional(),
  })
  .refine(
    (data) =>
      !data.start_date ||
      !data.end_date ||
      data.start_date <= data.end_date,
    {
      path: ['end_date'],
      message: 'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
    },
  );

export const ExperienceInputSchema = z
  .object({
    company_name: z
      .string()
      .trim()
      .min(1, 'Nama perusahaan wajib diisi')
      .max(255, 'Nama perusahaan maksimal 255 karakter'),
    position: z
      .string()
      .trim()
      .min(1, 'Posisi wajib diisi')
      .max(255, 'Posisi maksimal 255 karakter'),
    description: optionalNullableText(),
    start_date: dateOnlySchema,
    end_date: dateOnlySchema.nullable().optional(),
  })
  .refine(
    (data) =>
      !data.end_date || data.start_date <= data.end_date,
    {
      path: ['end_date'],
      message: 'Tanggal selesai harus sama dengan atau setelah tanggal mulai',
    },
  );

export const CertificationInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Nama sertifikasi wajib diisi')
      .max(255, 'Nama sertifikasi maksimal 255 karakter'),
    issuer: optionalNullableString(255),
    issued_date: dateOnlySchema.nullable().optional(),
    expiry_date: dateOnlySchema.nullable().optional(),
  })
  .refine(
    (data) =>
      !data.issued_date ||
      !data.expiry_date ||
      data.issued_date <= data.expiry_date,
    {
      path: ['expiry_date'],
      message: 'Tanggal kedaluwarsa harus sama dengan atau setelah tanggal terbit',
    },
  );

export const SkillResourceSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Judul sumber belajar wajib diisi')
    .max(255, 'Judul sumber belajar maksimal 255 karakter'),
  url: z
    .string()
    .trim()
    .max(2048, 'URL maksimal 2048 karakter')
    .refine((value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    }, 'URL tidak valid')
    .optional(),
  type: z
    .string()
    .trim()
    .min(1, 'Tipe sumber belajar tidak boleh kosong')
    .max(100, 'Tipe sumber belajar maksimal 100 karakter')
    .optional(),
});

export const SkillInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Nama skill wajib diisi')
    .max(255, 'Nama skill maksimal 255 karakter'),
  category: optionalNullableString(255),
  learning_resources: z.array(SkillResourceSchema).max(100).nullable().optional(),
});

export const SeekerSkillInputSchema = z.object({
  skill_id: z.string().regex(UUID_PATTERN, 'skill_id harus berupa UUID yang valid'),
  level: z
    .number()
    .int('Level harus bilangan bulat')
    .min(1, 'Level minimal 1')
    .max(5, 'Level maksimal 5')
    .nullable()
    .optional(),
  years: z
    .number()
    .min(0, 'Lama pengalaman minimal 0')
    .max(999.9, 'Lama pengalaman maksimal 999.9 tahun')
    .nullable()
    .optional(),
});

export const SeekerSkillsUpdateSchema = z.object({
  skills: z.array(SeekerSkillInputSchema),
});

export const VisibilityUpdateSchema = z.object({
  is_searchable: z.boolean({ message: 'is_searchable harus berupa boolean' }),
});

export const SearchSkillsQuerySchema = z.object({
  q: z.string().trim().max(255, 'Kata kunci maksimal 255 karakter').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const ListVerificationsQuerySchema = z.object({
  status: z
    .enum(VERIFICATION_STATUSES, { message: 'Status verifikasi tidak valid' })
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const CompanyInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Nama perusahaan wajib diisi')
    .max(255, 'Nama perusahaan maksimal 255 karakter'),
  industry: optionalNullableString(255),
  location: optionalNullableString(255),
  description: optionalNullableText(),
});

export const CompanyVerificationDecisionSchema = z.object({
  decision: z.enum(['verified', 'rejected'], {
    message: 'Keputusan verifikasi harus verified atau rejected',
  }),
  reason: optionalNullableText(),
});

export const IdParamsSchema = z.object({
  id: uuidSchema,
});

export const CompanyIdParamsSchema = z.object({
  companyId: uuidSchema,
});

export type SeekerProfileInput = z.infer<typeof SeekerProfileInputSchema>;
export type EducationInput = z.infer<typeof EducationInputSchema>;
export type ExperienceInput = z.infer<typeof ExperienceInputSchema>;
export type CertificationInput = z.infer<typeof CertificationInputSchema>;
export type SkillInput = z.infer<typeof SkillInputSchema>;
export type SeekerSkillInput = z.infer<typeof SeekerSkillInputSchema>;
export type SeekerSkillsUpdate = z.infer<typeof SeekerSkillsUpdateSchema>;
export type VisibilityUpdate = z.infer<typeof VisibilityUpdateSchema>;
export type SearchSkillsQuery = z.infer<typeof SearchSkillsQuerySchema>;
export type ListVerificationsQuery = z.infer<typeof ListVerificationsQuerySchema>;
export type CompanyInput = z.infer<typeof CompanyInputSchema>;
export type CompanyVerificationDecision = z.infer<
  typeof CompanyVerificationDecisionSchema
>;
export type IdParams = z.infer<typeof IdParamsSchema>;
export type CompanyIdParams = z.infer<typeof CompanyIdParamsSchema>;
