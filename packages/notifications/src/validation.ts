import { EMAIL_TEMPLATES, type EmailTemplate, type SendEmailInput } from '@bridge/shared';
import { NotificationValidationError } from './errors.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
