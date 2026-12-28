import { AppError, type ErrorDetail } from '@bridge/shared';
import { sanitizeAuditMetadata } from './sanitize.js';
import type { AuditEntryInput, CreateAuditLogInput } from './types.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const MAX_EVENT_FIELD_LENGTH = 100;

function validateEventField(
  value: unknown,
  field: 'action' | 'entity',
  details: ErrorDetail[],
): string {
  if (typeof value !== 'string') {
    details.push({ field, message: `${field} wajib berupa teks` });
    return '';
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    details.push({ field, message: `${field} wajib diisi` });
  } else if (trimmed.length > MAX_EVENT_FIELD_LENGTH) {
    details.push({
      field,
      message: `${field} maksimal ${MAX_EVENT_FIELD_LENGTH} karakter`,
    });
  } else if (!EVENT_NAME_PATTERN.test(trimmed)) {
    details.push({
      field,
      message: `${field} hanya boleh memuat huruf, angka, titik, garis bawah, titik dua, atau tanda hubung`,
    });
  }

  return trimmed;
}

function validateOptionalUuid(
  value: unknown,
  field: 'userId' | 'entityId',
  details: ErrorDetail[],
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    details.push({ field, message: `${field} harus berupa UUID yang valid` });
    return null;
  }
  return value;
}

export function validateAuditEntryInput(input: AuditEntryInput): CreateAuditLogInput {
  if (!input || typeof input !== 'object') {
    throw AppError.validation('Data audit tidak valid', [
      { field: 'input', message: 'Data audit wajib berupa objek' },
    ]);
  }

  const details: ErrorDetail[] = [];
  const action = validateEventField(input.action, 'action', details);
  const entity = validateEventField(input.entity, 'entity', details);
  const userId = validateOptionalUuid(input.userId, 'userId', details);
  const entityId = validateOptionalUuid(input.entityId, 'entityId', details);

  let metadata: Record<string, unknown> | null = null;
  if (input.metadata !== undefined && input.metadata !== null) {
    try {
      metadata = sanitizeAuditMetadata(input.metadata);
    } catch (error) {
      if (error instanceof AppError) {
        details.push(
          ...(error.details.length > 0
            ? error.details
            : [{ field: 'metadata', message: error.message }]),
        );
      } else {
        throw error;
      }
    }
  }

  if (details.length > 0) {
    throw AppError.validation('Data audit tidak valid', details);
  }

  return { userId, action, entity, entityId, metadata };
}
