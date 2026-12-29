import {
  EMAIL_TEMPLATES,
  type EmailTemplate,
  type NotifyInAppInput,
  type SendEmailInput,
} from '@bridge/shared';
import { NotificationValidationError } from './errors.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTIFICATION_TYPE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const MAX_TYPE_LENGTH = 100;
const MAX_TITLE_LENGTH = 200;
const MAX_DATA_DEPTH = 5;
const MAX_DATA_STRING_LENGTH = 500;
const MAX_DATA_ARRAY_LENGTH = 100;
const REDACTED_VALUE = '[REDACTED]';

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

const EMAIL_VALUE_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
const BREVO_KEY_PATTERN = /\bxkeysib-[A-Za-z0-9_-]+/gi;
const SENSITIVE_QUERY_PATTERN = /([?&](?:token|reset_token|access_token|refresh_token)=)[^&\s]+/gi;

export function isValidEmailAddress(value: string): boolean {
  return value.length > 0 && value.length <= 320 && EMAIL_PATTERN.test(value);
}

function optionalTrimmedString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new NotificationValidationError(`Field '${field}' harus berupa teks`, {
      code: 'INVALID_EMAIL_INPUT',
    });
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export interface NormalizedSendEmailInput {
  to: string;
  toName?: string;
  template: EmailTemplate;
  params: Record<string, unknown>;
  userId?: string;
  type: string;
  idempotencyKey?: string;
  entityId?: string;
  requestId?: string;
}

export function validateSendEmailInput(input: SendEmailInput): NormalizedSendEmailInput {
  if (!input || typeof input !== 'object') {
    throw new NotificationValidationError('Data pengiriman email tidak valid', {
      code: 'INVALID_EMAIL_INPUT',
    });
  }

  const to = typeof input.to === 'string' ? input.to.trim() : '';
  if (!isValidEmailAddress(to)) {
    throw new NotificationValidationError('Alamat email tujuan tidak valid', {
      code: 'INVALID_EMAIL_INPUT',
    });
  }

  const type = typeof input.type === 'string' ? input.type.trim() : '';
  if (type.length === 0 || type.length > 100) {
    throw new NotificationValidationError(
      "Field 'type' wajib diisi dan maksimal 100 karakter",
      { code: 'INVALID_EMAIL_INPUT' },
    );
  }

  if (
    typeof input.template !== 'string' ||
    !(EMAIL_TEMPLATES as readonly string[]).includes(input.template)
  ) {
    throw new NotificationValidationError(`Template email '${String(input.template)}' tidak dikenal`, {
      code: 'UNKNOWN_EMAIL_TEMPLATE',
    });
  }

  if (
    input.params === null ||
    typeof input.params !== 'object' ||
    Array.isArray(input.params)
  ) {
    throw new NotificationValidationError('Parameter template harus berupa objek', {
      code: 'INVALID_TEMPLATE_PARAM',
    });
  }

  return {
    to,
    toName: optionalTrimmedString(input.toName, 'toName'),
    template: input.template as EmailTemplate,
    params: input.params,
    userId: optionalTrimmedString(input.userId, 'userId'),
    type,
    idempotencyKey: optionalTrimmedString(input.idempotencyKey, 'idempotencyKey'),
    entityId: optionalTrimmedString(input.entityId, 'entityId'),
    requestId: optionalTrimmedString(input.requestId, 'requestId'),
  };
}

export interface NormalizedNotifyInAppInput {
  userId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  requestId?: string;
}

function normalizeDataKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveDataKey(key: string): boolean {
  const normalized = normalizeDataKey(key);
  if (!normalized) return false;
  if (SENSITIVE_EXACT_KEYS.has(normalized)) return true;
  return SENSITIVE_KEY_PATTERNS.some((pattern) => normalized.includes(pattern));
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function inAppDataError(message: string): NotificationValidationError {
  return new NotificationValidationError(`Data notifikasi in-app tidak valid: ${message}`, {
    code: 'INVALID_IN_APP_INPUT',
  });
}

function sanitizeDataString(value: string): string {
  const scrubbed = value
    .replace(EMAIL_VALUE_PATTERN, REDACTED_VALUE)
    .replace(BEARER_PATTERN, `Bearer ${REDACTED_VALUE}`)
    .replace(JWT_PATTERN, REDACTED_VALUE)
    .replace(BREVO_KEY_PATTERN, REDACTED_VALUE)
    .replace(SENSITIVE_QUERY_PATTERN, `$1${REDACTED_VALUE}`);

  if (scrubbed.length > MAX_DATA_STRING_LENGTH) {
    return `${scrubbed.slice(0, MAX_DATA_STRING_LENGTH)}...[TRUNCATED]`;
  }
  return scrubbed;
}

function sanitizeDataValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (depth > MAX_DATA_DEPTH) {
    throw inAppDataError(`kedalaman data melebihi batas maksimum (${MAX_DATA_DEPTH})`);
  }
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeDataString(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw inAppDataError('data tidak boleh memuat angka non-finite');
    }
    return value;
  }
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') {
    throw inAppDataError('data hanya boleh berisi tipe data JSON');
  }
  if (seen.has(value)) {
    throw inAppDataError('data tidak boleh mengandung referensi melingkar');
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_DATA_ARRAY_LENGTH) {
      throw inAppDataError(`array maksimal ${MAX_DATA_ARRAY_LENGTH} item`);
    }
    seen.add(value);
    const sanitizedArray = value.map((item) =>
      item === undefined ? null : sanitizeDataValue(item, depth + 1, seen),
    );
    seen.delete(value);
    return sanitizedArray;
  }
  if (!isPlainObject(value)) {
    throw inAppDataError('data hanya boleh berisi objek JSON biasa');
  }

  seen.add(value);
  const sanitized: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    const sanitizedItem = isSensitiveDataKey(key)
      ? REDACTED_VALUE
      : sanitizeDataValue(item, depth + 1, seen);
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
 * Menyaring metadata ringan notifikasi in-app agar tidak memuat sandi, token,
 * cookie, email, atau PII sensitif (TRD-14 §3, NFR-SEC-11).
 */
export function sanitizeInAppData(data: unknown): Record<string, unknown> | undefined {
  if (data === undefined || data === null) return undefined;
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new NotificationValidationError('Field data notifikasi in-app harus berupa objek JSON', {
      code: 'INVALID_IN_APP_INPUT',
    });
  }
  if (!isPlainObject(data)) {
    throw new NotificationValidationError('Field data notifikasi in-app harus berupa objek JSON biasa', {
      code: 'INVALID_IN_APP_INPUT',
    });
  }

  const seen = new WeakSet<object>();
  return sanitizeDataValue(data, 0, seen) as Record<string, unknown>;
}

export function validateNotifyInAppInput(input: NotifyInAppInput): NormalizedNotifyInAppInput {
  if (!input || typeof input !== 'object') {
    throw new NotificationValidationError('Data notifikasi in-app tidak valid', {
      code: 'INVALID_IN_APP_INPUT',
    });
  }

  const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
  if (!UUID_PATTERN.test(userId)) {
    throw new NotificationValidationError("Field 'userId' harus berupa UUID yang valid", {
      code: 'INVALID_IN_APP_INPUT',
    });
  }

  const type = typeof input.type === 'string' ? input.type.trim() : '';
  if (
    type.length === 0 ||
    type.length > MAX_TYPE_LENGTH ||
    !NOTIFICATION_TYPE_PATTERN.test(type)
  ) {
    throw new NotificationValidationError(
      `Field 'type' wajib diisi (maksimal ${MAX_TYPE_LENGTH} karakter) dengan format yang valid`,
      { code: 'INVALID_IN_APP_INPUT' },
    );
  }

  const title =
    typeof input.title === 'string'
      ? input.title
          .replace(/[\u0000-\u001f\u007f]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';
  if (title.length === 0 || title.length > MAX_TITLE_LENGTH) {
    throw new NotificationValidationError(
      `Field 'title' wajib diisi dan maksimal ${MAX_TITLE_LENGTH} karakter`,
      { code: 'INVALID_IN_APP_INPUT' },
    );
  }

  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (body.length === 0) {
    throw new NotificationValidationError("Field 'body' wajib diisi", {
      code: 'INVALID_IN_APP_INPUT',
    });
  }

  const data = sanitizeInAppData(input.data);
  const requestId = optionalTrimmedString(input.requestId, 'requestId');

  return {
    userId,
    type,
    title,
    body,
    ...(data !== undefined ? { data } : {}),
    ...(requestId !== undefined ? { requestId } : {}),
  };
}
