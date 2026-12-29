import { z } from 'zod';

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidSchema = z
  .string()
  .regex(UUID_PATTERN, 'ID harus berupa UUID yang valid');

function optionalTrimmedString(maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength, `Maksimal ${maxLength} karakter`)
    .optional()
    .transform((value) => {
      if (value === undefined || value.length === 0) return undefined;
      return value;
    });
}

const isoDateTimeSchema = z.iso
  .datetime({ offset: true, message: 'Waktu harus berformat ISO 8601' })
  .transform((value) => new Date(value));

/**
 * Query `GET /admin/audit-logs` (TRD-08 §4, §5.3; FR-ANA-05):
 * filter `user_id`, `action`, `entity`, `entity_id`, `from`, `to` + paginasi.
 */
export const ListAuditLogsQuerySchema = z
  .object({
    user_id: uuidSchema.optional(),
    action: optionalTrimmedString(100),
    entity: optionalTrimmedString(100),
    entity_id: uuidSchema.optional(),
    from: isoDateTimeSchema.optional(),
    to: isoDateTimeSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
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

/** Alias penamaan agar konsisten dengan tipe OpenAPI `AuditLogList`. */
export const AuditLogListQuerySchema = ListAuditLogsQuerySchema;

export type ListAuditLogsQuery = z.infer<typeof ListAuditLogsQuerySchema>;
export type AuditLogListQuery = ListAuditLogsQuery;
