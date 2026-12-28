import {
  createBrevoEmailAdapterFromEnv,
  type BrevoEmailEnv,
  type BrevoEmailEnvExtras,
} from './brevo.js';
import { EmailDeliveryError } from './errors.js';
import {
  createSmtpEmailAdapterFromEnv,
  type SmtpEmailEnv,
  type SmtpEmailEnvExtras,
} from './smtp.js';
import type { EmailProvider } from './types.js';

export type NotificationEmailEnv = BrevoEmailEnv & SmtpEmailEnv;

export interface NotificationEmailEnvExtras {
  fetchImpl?: BrevoEmailEnvExtras['fetchImpl'];
  createSmtpTransport?: SmtpEmailEnvExtras['createTransport'];
}

export function isBrevoConfigured(env: NotificationEmailEnv): boolean {
  const hasApiKey = Boolean(env.BREVO_API_KEY?.trim());
  const hasFrom = Boolean(env.EMAIL_FROM_ADDRESS?.trim() || env.EMAIL_FROM?.trim());
  return hasApiKey && hasFrom;
}

export function isSmtpConfigured(env: NotificationEmailEnv): boolean {
  const hasHost = Boolean(env.SMTP_HOST?.trim());
  const hasFrom = Boolean(env.EMAIL_FROM_ADDRESS?.trim() || env.EMAIL_FROM?.trim());
  return hasHost && hasFrom;
}

/** Provider pengganti saat email belum dikonfigurasi: selalu gagal tercatat, bukan crash. */
export function createUnconfiguredEmailProvider(): EmailProvider {
  return {
    async sendEmail() {
      throw new EmailDeliveryError(
        'Konfigurasi email belum diisi (BREVO_API_KEY/EMAIL_FROM_ADDRESS atau SMTP_HOST)',
        {
          code: 'EMAIL_NOT_CONFIGURED',
          provider: 'brevo',
          retryable: false,
        },
      );
    },
  };
}

/**
 * Memilih provider email dari environment: SMTP Brevo bila `SMTP_HOST` diisi,
 * selain itu Brevo HTTP API bila `BREVO_API_KEY` + alamat pengirim tersedia;
 * bila keduanya kosong memakai provider "belum dikonfigurasi" agar pengiriman
 * gagal secara tercatat tanpa menjatuhkan aplikasi.
 */
export function createEmailProviderFromEnv(
  env: NotificationEmailEnv,
  extras: NotificationEmailEnvExtras = {},
): EmailProvider {
  if (isSmtpConfigured(env)) {
    return createSmtpEmailAdapterFromEnv(env, {
      ...(extras.createSmtpTransport
        ? { createTransport: extras.createSmtpTransport }
        : {}),
    });
  }

  if (isBrevoConfigured(env)) {
    return createBrevoEmailAdapterFromEnv(env, {
      ...(extras.fetchImpl ? { fetchImpl: extras.fetchImpl } : {}),
    });
  }

  return createUnconfiguredEmailProvider();
}
