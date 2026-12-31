import { z } from 'zod';
import { AiOutputInvalidError } from '@bridge/shared';

const DATE_PATTERN = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;
const dateStringSchema = z.string().regex(DATE_PATTERN).nullable();

const degreeSchema = z
  .enum(['sma_smk', 'd3', 'd4', 's1', 's2', 's3'])
  .nullable();

const nonEmptyStringSchema = z.string().min(1);
const finiteNumberSchema = z.number().finite();

export const cvParseDataSchema = z
  .object({
    education: z.array(
      z
        .object({
          institution: nonEmptyStringSchema,
          degree: degreeSchema,
          major: z.string().nullable(),
          start_date: dateStringSchema,
          end_date: dateStringSchema,
        })
        .strict(),
    ),
    experience: z.array(
      z
        .object({
          company_name: nonEmptyStringSchema,
          position: nonEmptyStringSchema,
          description: z.string().nullable(),
          start_date: dateStringSchema,
          end_date: dateStringSchema,
        })
        .strict(),
    ),
    skills: z.array(
      z
        .object({
          name: nonEmptyStringSchema,
          level: z.number().int().min(1).max(5).nullable(),
          years: z.number().min(0).nullable(),
        })
        .strict(),
    ),
    certifications: z.array(
      z
        .object({
          name: nonEmptyStringSchema,
          issuer: z.string().nullable(),
          issued_date: dateStringSchema,
          expiry_date: dateStringSchema,
        })
        .strict(),
    ),
  })
  .strict();

export const cvParseResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    data: cvParseDataSchema,
  })
  .strict();

export const cvBuildResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    cv: z
      .object({
        summary: nonEmptyStringSchema,
        sections: z.array(
          z
            .object({
              heading: nonEmptyStringSchema,
              content: nonEmptyStringSchema,
            })
            .strict(),
        ),
        missing_info: z.array(nonEmptyStringSchema),
      })
      .strict(),
  })
  .strict();

export const jobAnalyzeResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    cleaned_description: nonEmptyStringSchema,
    suggested_indicators: z
      .array(
        z
          .object({
            type: z.enum([
              'skill',
              'experience',
              'technical',
              'education',
              'certification',
              'special',
            ]),
            description: nonEmptyStringSchema,
            weight: z.number().min(0).max(100),
            is_mandatory: z.boolean(),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export const embeddingsResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    dimension: z.number().int().positive(),
    embedding: z.array(finiteNumberSchema).min(1),
  })
  .strict()
  .refine((value) => value.embedding.length === value.dimension, {
    message: 'Panjang embedding tidak sesuai dengan dimension',
    path: ['embedding'],
  });

export const evaluateIndicatorsResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    indicators: z.array(
      z
        .object({
          criterion_id: nonEmptyStringSchema,
          score: z.number().min(0).max(100).nullable(),
          reason: nonEmptyStringSchema,
          evidence: z.string().nullable(),
        })
        .strict(),
    ),
  })
  .strict();

export const coverLetterResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    text: nonEmptyStringSchema,
  })
  .strict();

export const cvAnalysisResponseSchema = z
  .object({
    model_version: nonEmptyStringSchema,
    score: z.number().min(0).max(100).optional(),
    analysis: z
      .object({
        strengths: z.array(z.string()),
        gaps: z.array(z.string()),
        suggestions: z.array(z.string()),
        score: z.number().min(0).max(100).optional(),
      })
      .strict(),
  })
  .strict();

/**
 * Skema pemecahan klaim sengaja tidak strict: LLM tidak boleh menaikkan status
 * klaim (FR-CLM-02, AC-21). Field `status` atau field ekstra lain dari LLM
 * diabaikan (di-strip), status selalu dipaksa `UNVERIFIED_CLAIM` oleh worker.
 */
export const claimSplitResponseSchema = z.object({
  model_version: nonEmptyStringSchema,
  claims: z.array(
    z.object({
      claim_type: z.enum(['skill', 'experience', 'education', 'certification']),
      claim_text: nonEmptyStringSchema,
      source_quote: nonEmptyStringSchema,
    }),
  ),
});

export function parseAiPayload<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  label: string,
): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const first = result.error.issues[0];
    const detail = first ? `${first.path.join('.') || 'root'}: ${first.message}` : 'skema tidak valid';
    throw new AiOutputInvalidError(`Keluaran layanan AI tidak sesuai skema (${label}): ${detail}`, {
      backendCode: 'AI_OUTPUT_INVALID',
      details: [
        {
          field: 'ai',
          code: 'AI_OUTPUT_INVALID',
          message: detail,
        },
      ],
    });
  }
  return result.data;
}
