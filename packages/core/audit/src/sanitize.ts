import { AppError } from '@bridge/shared';

export const REDACTED_VALUE = '[REDACTED]';
const REDACTED_BEARER = `Bearer ${REDACTED_VALUE}`;
const MAX_METADATA_DEPTH = 5;
const MAX_STRING_LENGTH = 500;
const MAX_ARRAY_LENGTH = 100;

const SENSITIVE_KEY_PATTERNS = [
  'password',
  'passwd',
  'passphrase',
  'secret',
  'token',
  'cookie',
  'authorization',
  'credential',
  'apikey',
  'privatekey',
  'email',
  'phone',
  'telepon',
  'whatsapp',
  'fullname',
  'firstname',
  'lastname',
  'displayname',
  'username',
  'cvcontent',
  'cvtext',
  'cvdata',
  'cvfile',
  'parseddata',
  'rawdata',
  'rawtext',
  'filecontent',
  'resume',
  'coverletter',
  'prompt',
  'message',
  'conversation',
  'chat',
  'completion',
] as const;

const SENSITIVE_EXACT_KEYS = new Set([
  'name',
  'nama',
  'address',
  'alamat',
  'nik',
  'birthdate',
  'tanggallahir',
  'location',
  'lokasi',
  'dob',
]);

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;

function metadataValidationError(message: string): AppError {
  return AppError.validation('Data audit tidak valid', [{ field: 'metadata', message }]);
}

export function normalizeAuditKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isSensitiveAuditKey(key: string): boolean {
  const normalized = normalizeAuditKey(key);
  if (!normalized) return false;
  if (SENSITIVE_EXACT_KEYS.has(normalized)) return true;
  return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized.includes(pattern));
}

function sanitizeString(value: string): string {
  const scrubbed = value
    .replace(EMAIL_PATTERN, REDACTED_VALUE)
    .replace(BEARER_PATTERN, REDACTED_BEARER)
    .replace(JWT_PATTERN, REDACTED_VALUE);

  if (scrubbed.length > MAX_STRING_LENGTH) {
    return `${scrubbed.slice(0, MAX_STRING_LENGTH)}...[TRUNCATED]`;
  }
  return scrubbed;
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function sanitizeValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (depth > MAX_METADATA_DEPTH) {
    throw metadataValidationError(
      `metadata melebihi kedalaman maksimum (${MAX_METADATA_DEPTH})`,
    );
  }
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeString(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw metadataValidationError('metadata tidak boleh memuat angka non-finite');
    }
    return value;
  }
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') {
    throw metadataValidationError('metadata hanya boleh berisi tipe data JSON');
  }
  if (seen.has(value)) {
    throw metadataValidationError('metadata tidak boleh mengandung referensi melingkar');
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY_LENGTH) {
      throw metadataValidationError(`metadata array maksimal ${MAX_ARRAY_LENGTH} item`);
    }
    seen.add(value);
    const sanitizedArray = value.map((item) =>
      item === undefined ? null : sanitizeValue(item, depth + 1, seen),
    );
    seen.delete(value);
    return sanitizedArray;
  }
  if (!isPlainObject(value)) {
    throw metadataValidationError('metadata hanya boleh berisi objek JSON biasa');
  }

  seen.add(value);
  const sanitized: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    const sanitizedItem = isSensitiveAuditKey(key)
      ? REDACTED_VALUE
      : sanitizeValue(item, depth + 1, seen);
    Object.defineProperty(sanitized, key, {
      value: sanitizedItem,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  seen.delete(value);
  return sanitized;
}

/**
 * Menyaring metadata audit agar tidak pernah memuat sandi, token, cookie, isi CV,
 * pesan AI, atau PII mentah (NFR-SEC-11, TRD-08 §6).
 */
export function sanitizeAuditMetadata(metadata: unknown): Record<string, unknown> | null {
  if (metadata === null || metadata === undefined) return null;
  if (typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw metadataValidationError('metadata harus berupa objek JSON atau null');
  }

  const seen = new WeakSet<object>();
  return sanitizeValue(metadata, 0, seen) as Record<string, unknown>;
}
