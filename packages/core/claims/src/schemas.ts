import { z } from 'zod';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validasi tautan bukti (TRD-11 §6): wajib https, hostname valid, tanpa
 * kredensial di URL. Server tidak melakukan fetch terhadap tautan.
 */
export function isSafeHttpsProofUrl(value: string): boolean {
  const candidate = value.trim();
  if (candidate.length === 0 || candidate.length > 2048) return false;
  if (!/^https:\/\//i.test(candidate)) return false;
  try {
    const parsed = new URL(candidate);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.length > 0 &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  } catch {
    return false;
  }
}

export const ProofUpdateRequestSchema = z
  .object({
    proof_url: z
      .string()
      .trim()
      .min(1, 'proof_url wajib diisi')
      .max(2048, 'proof_url terlalu panjang')
      .refine(isSafeHttpsProofUrl, {
        message: 'proof_url harus berupa URL https yang valid tanpa kredensial',
      }),
  })
  .strict();

export type ProofUpdateRequest = z.infer<typeof ProofUpdateRequestSchema>;

export const EvidenceRequestCreateSchema = z
  .object({
    reference_name: z.string().trim().min(1, 'reference_name wajib diisi').max(255),
    reference_email: z
      .string()
      .trim()
      .min(3, 'reference_email tidak valid')
      .max(320, 'reference_email terlalu panjang')
      .regex(EMAIL_PATTERN, 'Format email tidak valid'),
    message: z.string().max(2000, 'message terlalu panjang').nullable().optional(),
  })
  .strict();

export type EvidenceRequestCreateRequest = z.infer<typeof EvidenceRequestCreateSchema>;

export const EvidenceRespondRequestSchema = z
  .object({
    decision: z.enum(['respond', 'decline']),
    note: z.string().max(2000, 'note terlalu panjang').nullable().optional(),
    evidence_text: z
      .string()
      .max(5000, 'evidence_text terlalu panjang')
      .nullable()
      .optional(),
  })
  .strict();

export type EvidenceRespondRequest = z.infer<typeof EvidenceRespondRequestSchema>;

export const EvidenceTokenParamsSchema = z.object({
  token: z.string().min(1).max(512),
});
