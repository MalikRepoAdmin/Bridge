import { z } from 'zod';
import { APPLICATION_STATUSES } from './types.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const uuidSchema = z.string().regex(UUID_PATTERN, 'Harus berupa UUID yang valid');

export const CoverLetterRequestSchema = z
  .object({
    cv_id: uuidSchema.nullable().optional(),
  })
  .strict()
  .optional();

export type CoverLetterRequest = z.infer<typeof CoverLetterRequestSchema>;

export const CreateDraftRequestSchema = z
  .object({
    cv_id: uuidSchema,
  })
  .strict();

export type CreateDraftRequest = z.infer<typeof CreateDraftRequestSchema>;

export const DraftFieldActionSchema = z
  .object({
    field: z.string().trim().min(1),
    op: z.enum(['+', '~', '-']).nullable().optional(),
    action: z.enum(['accept', 'edit', 'reject']),
    value: z.unknown().optional(),
  })
  .strict();

export type DraftFieldAction = z.infer<typeof DraftFieldActionSchema>;

export const DraftUpdateRequestSchema = z
  .object({
    field_actions: z.array(DraftFieldActionSchema).optional(),
    release_claim_ids: z.array(uuidSchema).optional(),
    content: z.record(z.string(), z.unknown()).optional(),
    status_action: z.enum(['approve', 'discard']).optional(),
  })
  .strict();

export type DraftUpdateRequest = z.infer<typeof DraftUpdateRequestSchema>;

export const SubmitApplicationRequestSchema = z
  .object({
    cv_id: uuidSchema,
    cover_letter: z.string().nullable().optional(),
    expected_salary: z
      .number()
      .int('Ekspektasi gaji harus bilangan bulat')
      .min(0, 'Ekspektasi gaji minimal 0')
      .max(2147483647, 'Ekspektasi gaji terlalu besar')
      .nullable()
      .optional(),
    draft_id: uuidSchema.nullable().optional(),
    confirmed: z.literal(true),
  })
  .strict();

export type SubmitApplicationRequest = z.infer<typeof SubmitApplicationRequestSchema>;

export const UpdateApplicationStatusRequestSchema = z
  .object({
    status: z.enum(APPLICATION_STATUSES),
    note: z.string().max(2000).nullable().optional(),
  })
  .strict();

export type UpdateApplicationStatusRequest = z.infer<
  typeof UpdateApplicationStatusRequestSchema
>;

export const ApplicationPaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ApplicationPaginationQuery = z.infer<
  typeof ApplicationPaginationQuerySchema
>;
