export type NotificationErrorCode =
  | 'INVALID_NOTIFICATION_CONFIG'
  | 'INVALID_EMAIL_INPUT'
  | 'INVALID_IN_APP_INPUT'
  | 'UNKNOWN_EMAIL_TEMPLATE'
  | 'INVALID_TEMPLATE_PARAM'
  | 'EMAIL_NOT_CONFIGURED'
  | 'EMAIL_PROVIDER_ERROR'
  | 'EMAIL_TIMEOUT'
  | 'EMAIL_DELIVERY_FAILED'
  | 'NOTIFICATION_REPOSITORY_ERROR';

export interface NotificationErrorOptions {
  code?: NotificationErrorCode;
  cause?: unknown;
}

export class NotificationError extends Error {
  readonly code: NotificationErrorCode;
  readonly operation: string;

  constructor(operation: string, message: string, options: NotificationErrorOptions = {}) {
    super(message);
    this.name = 'NotificationError';
    this.operation = operation;
    this.code = options.code ?? 'EMAIL_DELIVERY_FAILED';
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export class NotificationConfigError extends NotificationError {
  constructor(message: string, options: Omit<NotificationErrorOptions, 'code'> = {}) {
    super('config', message, { ...options, code: 'INVALID_NOTIFICATION_CONFIG' });
    this.name = 'NotificationConfigError';
  }
}

export class NotificationValidationError extends NotificationError {
  constructor(message: string, options: NotificationErrorOptions = {}) {
    super('validate', message, { ...options, code: options.code ?? 'INVALID_EMAIL_INPUT' });
    this.name = 'NotificationValidationError';
  }
}

export interface EmailDeliveryErrorOptions extends NotificationErrorOptions {
  provider?: string;
  providerStatus?: number;
  providerCode?: string;
  retryable?: boolean;
}

export class EmailDeliveryError extends NotificationError {
  readonly provider: string;
  readonly providerStatus?: number;
  readonly providerCode?: string;
  readonly retryable: boolean;

  constructor(message: string, options: EmailDeliveryErrorOptions = {}) {
    super('send', message, {
      ...options,
      code: options.code ?? 'EMAIL_PROVIDER_ERROR',
    });
    this.name = 'EmailDeliveryError';
    this.provider = options.provider ?? 'brevo';
    this.retryable = options.retryable ?? false;
    if (options.providerStatus !== undefined) {
      this.providerStatus = options.providerStatus;
    }
    if (options.providerCode !== undefined) {
      this.providerCode = options.providerCode;
    }
  }
}

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BREVO_KEY_PATTERN = /\bxkeysib-[A-Za-z0-9_-]+/gi;

export interface SanitizedNotificationError {
  code: NotificationErrorCode;
  message: string;
  retryable?: boolean;
}

/**
 * Membersihkan pesan galat sebelum dicatat ke log/DB: tanpa email mentah,
 * tanpa API key Brevo, tanpa baris baru, dan dipotong maksimal 300 karakter.
 */
export function sanitizeNotificationErrorMessage(error: unknown): SanitizedNotificationError {
  let code: NotificationErrorCode = 'EMAIL_DELIVERY_FAILED';
  let message = 'Pengiriman email gagal.';
  let retryable: boolean | undefined;

  if (error instanceof EmailDeliveryError) {
    code = error.code;
    message = error.message;
    retryable = error.retryable;
  } else if (error instanceof NotificationError) {
    code = error.code;
    message = error.message;
  } else if (error instanceof Error && error.message.trim().length > 0) {
    message = error.message;
  }

  const sanitized = message
    .replace(/[\r\n]+/g, ' ')
    .replace(EMAIL_PATTERN, '[REDACTED_EMAIL]')
    .replace(BREVO_KEY_PATTERN, '[REDACTED]')
    .trim()
    .slice(0, 300);

  return {
    code,
    message: sanitized.length > 0 ? sanitized : 'Pengiriman email gagal.',
    ...(retryable !== undefined ? { retryable } : {}),
  };
}
