import {
  EmailDeliveryError,
  NotificationConfigError,
  NotificationValidationError,
  sanitizeNotificationErrorMessage,
} from './errors.js';
import type { EmailProvider, EmailProviderResult, OutgoingEmail } from './types.js';
import { isValidEmailAddress } from './validation.js';

export const DEFAULT_BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
export const DEFAULT_EMAIL_FROM_NAME = 'Bridge';
export const DEFAULT_EMAIL_SEND_TIMEOUT_MS = 10_000;

export interface BrevoFetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export type BrevoFetch = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<BrevoFetchResponse>;

export interface BrevoEmailAdapterConfig {
  apiKey: string;
  fromAddress: string;
  fromName?: string;
  apiUrl?: string;
  timeoutMs?: number;
  fetchImpl?: BrevoFetch;
}

function stripHeaderControl(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function parseBrevoErrorBody(rawBody: string): { code?: string; message?: string } {
  const trimmed = rawBody.trim();
  if (!trimmed) return {};

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      return {
        code: typeof record.code === 'string' ? record.code : undefined,
        message: typeof record.message === 'string' ? record.message : undefined,
      };
    }
  } catch {
    // Body bukan JSON; perlakukan sebagai pesan teks biasa.
  }

  return { message: trimmed };
}

function extractMessageId(rawBody: string): string | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;
      const candidate = record.messageId ?? record.message_id;
      return typeof candidate === 'string' && candidate.length > 0 ? candidate : null;
    }
  } catch {
    // Respons sukses non-JSON; tidak wajib memiliki messageId.
  }
  return null;
}

/**
 * Adapter Brevo HTTP API (`POST https://api.brevo.com/v3/smtp/email`) untuk
 * `EmailProvider` (TRD-14 §4, NFR-SEC-07). API key hanya dikirim di header
 * `api-key` dan tidak pernah dimasukkan ke pesan galat/log.
 */
export class BrevoEmailAdapter implements EmailProvider {
  private readonly apiKey: string;
  private readonly fromAddress: string;
  private readonly fromName: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: BrevoFetch;

  constructor(config: BrevoEmailAdapterConfig) {
    const apiKey = config.apiKey?.trim();
    const fromAddress = config.fromAddress?.trim();
    const fromName = stripHeaderControl(config.fromName ?? DEFAULT_EMAIL_FROM_NAME);

    if (!apiKey) {
      throw new NotificationConfigError('BREVO_API_KEY wajib diisi untuk adapter Brevo');
    }
    if (!fromAddress || !isValidEmailAddress(fromAddress)) {
      throw new NotificationConfigError(
        'EMAIL_FROM_ADDRESS wajib diisi dengan alamat email yang valid',
      );
    }

    const apiUrl = (config.apiUrl ?? DEFAULT_BREVO_API_URL).trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(apiUrl);
    } catch {
      throw new NotificationConfigError('BREVO_API_URL harus berupa URL yang valid');
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new NotificationConfigError('BREVO_API_URL harus memakai protokol http atau https');
    }

    const timeoutMs = config.timeoutMs ?? DEFAULT_EMAIL_SEND_TIMEOUT_MS;
    if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
      throw new NotificationConfigError('EMAIL_SEND_TIMEOUT_MS harus bilangan bulat positif');
    }

    this.apiKey = apiKey;
    this.fromAddress = fromAddress;
    this.fromName = fromName.length > 0 ? fromName : DEFAULT_EMAIL_FROM_NAME;
    this.apiUrl = apiUrl;
    this.timeoutMs = timeoutMs;
    this.fetchImpl =
      config.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  async sendEmail(message: OutgoingEmail): Promise<EmailProviderResult> {
    const to = message.to.trim();
    if (!isValidEmailAddress(to)) {
      throw new NotificationValidationError('Alamat email tujuan tidak valid', {
        code: 'INVALID_EMAIL_INPUT',
      });
    }

    const payload = {
      sender: {
        email: this.fromAddress,
        name: this.fromName,
      },
      to: [
        {
          email: to,
          ...(message.toName?.trim() ? { name: stripHeaderControl(message.toName) } : {}),
        },
      ],
      subject: stripHeaderControl(message.subject),
      htmlContent: message.html,
      textContent: message.text,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();

    try {
      const response = await this.fetchImpl(this.apiUrl, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': this.apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawBody = await response.text();

      if (response.ok && response.status >= 200 && response.status < 300) {
        return { providerMessageId: extractMessageId(rawBody) };
      }

      const providerError = parseBrevoErrorBody(rawBody);
      const safeProviderMessage = sanitizeNotificationErrorMessage(
        new Error(providerError.message ?? ''),
      ).message;
      const status = response.status;
      const retryable = status === 408 || status === 429 || status >= 500;
      const detail =
        providerError.message !== undefined
          ? `: ${safeProviderMessage}`
          : '';

      throw new EmailDeliveryError(`Brevo API menolak email (HTTP ${status})${detail}`, {
        provider: 'brevo',
        providerStatus: status,
        providerCode: providerError.code,
        retryable,
      });
    } catch (error) {
      if (error instanceof EmailDeliveryError || error instanceof NotificationValidationError) {
        throw error;
      }

      if (
        controller.signal.aborted ||
        (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))
      ) {
        throw new EmailDeliveryError(`Pengiriman email ke Brevo melewati batas waktu`, {
          code: 'EMAIL_TIMEOUT',
          provider: 'brevo',
          retryable: true,
          cause: error,
        });
      }

      throw new EmailDeliveryError('Tidak dapat menghubungi API Brevo', {
        code: 'EMAIL_PROVIDER_ERROR',
        provider: 'brevo',
        retryable: true,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

export interface BrevoEmailEnv {
  BREVO_API_KEY?: string;
  EMAIL_FROM_ADDRESS?: string;
  EMAIL_FROM_NAME?: string;
  /** Alias lama TRD-00: `email@domain` atau `Nama <email@domain>`. */
  EMAIL_FROM?: string;
  BREVO_API_URL?: string;
  EMAIL_SEND_TIMEOUT_MS?: number;
}

export type BrevoEmailEnvExtras = Omit<
  BrevoEmailAdapterConfig,
  'apiKey' | 'fromAddress' | 'fromName' | 'apiUrl' | 'timeoutMs'
>;

export function parseEmailFrom(value: string | undefined): { address?: string; name?: string } {
  const trimmed = value?.trim();
  if (!trimmed) return {};

  const bracketMatch = trimmed.match(/^(.*?)<([^>]+)>$/);
  if (bracketMatch) {
    const name = bracketMatch[1]?.trim().replace(/^["']|["']$/g, '');
    const address = bracketMatch[2]?.trim();
    return { address, ...(name ? { name } : {}) };
  }

  return { address: trimmed };
}

export function createBrevoEmailAdapterFromEnv(
  env: BrevoEmailEnv,
  extras: BrevoEmailEnvExtras = {},
): BrevoEmailAdapter {
  const apiKey = env.BREVO_API_KEY?.trim();
  const fallbackFrom = parseEmailFrom(env.EMAIL_FROM);
  const fromAddress = env.EMAIL_FROM_ADDRESS?.trim() || fallbackFrom.address;
  const fromName =
    env.EMAIL_FROM_NAME?.trim() || fallbackFrom.name || DEFAULT_EMAIL_FROM_NAME;

  if (!apiKey) {
    throw new NotificationConfigError(
      'BREVO_API_KEY wajib diisi untuk mengaktifkan pengiriman email Brevo',
    );
  }
  if (!fromAddress) {
    throw new NotificationConfigError(
      'EMAIL_FROM_ADDRESS (atau EMAIL_FROM) wajib diisi untuk pengiriman email Brevo',
    );
  }

  return new BrevoEmailAdapter({
    apiKey,
    fromAddress,
    fromName,
    apiUrl: env.BREVO_API_URL,
    timeoutMs: env.EMAIL_SEND_TIMEOUT_MS,
    ...extras,
  });
}
