import { z } from 'zod';

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isoDateTimeSchema = z.iso
  .datetime({ offset: true, message: 'Waktu harus berformat ISO 8601' })
  .transform((value) => new Date(value));

/**
 * Query `GET /analytics/recruitment` (TRD-08 §4, §5.1, T-ANA-04).
 * Field asing seperti `company_id` diabaikan (cakupan selalu perusahaan sesi).
 */
export const RecruitmentAnalyticsQuerySchema = z
  .object({
    from: isoDateTimeSchema.optional(),
    to: isoDateTimeSchema.optional(),
    job_id: z
      .string()
      .regex(UUID_PATTERN, 'job_id harus berupa UUID yang valid')
      .optional(),
  })
  .refine(
    (data) =>
      data.from === undefined ||
      data.to === undefined ||
      data.from.getTime() <= data.to.getTime(),
    {
      path: ['to'],
      message: 'Waktu mulai tidak boleh melebihi waktu akhir',
    },
  );

export type RecruitmentAnalyticsQuery = z.infer<typeof RecruitmentAnalyticsQuerySchema>;
