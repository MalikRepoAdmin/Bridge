import { z } from 'zod';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const AdminIdParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID harus berupa UUID yang valid'),
});

export const AdminReasonRequestSchema = z
  .object({
    reason: z.string().trim().min(1, 'Alasan wajib diisi').max(1000),
  })
  .strict();

export const ReportedJobsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdminIdParams = z.infer<typeof AdminIdParamsSchema>;
export type AdminReasonRequest = z.infer<typeof AdminReasonRequestSchema>;
export type ReportedJobsQuery = z.infer<typeof ReportedJobsQuerySchema>;
