import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().email('Format email tidak valid');

const passwordSchema = z
  .string()
  .min(8, 'Kata sandi minimal 8 karakter')
  .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/, 'Kata sandi harus memuat huruf dan angka');

export const RegisterSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(['seeker', 'employer'], {
    message: 'Peran harus seeker atau employer',
  }),
  consent: z.literal(true, {
    message: 'Persetujuan pemrosesan data pribadi wajib diberikan',
  }),
});

export const LoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Kata sandi wajib diisi'),
});

export const ForgotPasswordSchema = z.object({
  email: emailSchema,
});

export const ResetPasswordSchema = z.object({
  token: z.string().trim().min(1, 'Token reset wajib diisi'),
  new_password: passwordSchema,
});

export const AdminUsersQuerySchema = z.object({
  q: z.string().trim().max(255, 'Kata kunci maksimal 255 karakter').optional(),
  role: z.enum(['seeker', 'employer'], {
    message: 'Peran harus seeker atau employer',
  }).optional(),
  status: z.enum(['active', 'disabled'], {
    message: 'Status harus active atau disabled',
  }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;
export type AdminUsersQuery = z.infer<typeof AdminUsersQuerySchema>;
