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

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
