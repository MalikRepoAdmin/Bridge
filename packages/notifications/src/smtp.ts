import { createTransport, type SendMailOptions, type SMTPTransportOptions } from 'nodemailer';
import {
  DEFAULT_EMAIL_FROM_NAME,
  parseEmailFrom,
} from './brevo.js';
import {
  EmailDeliveryError,
  NotificationConfigError,
  NotificationValidationError,
  sanitizeNotificationErrorMessage,
} from './errors.js';
import type { EmailProvider, EmailProviderResult, OutgoingEmail } from './types.js';
import { isValidEmailAddress } from './validation.js';

export const DEFAULT_SMTP_PORT = 587;

export interface SmtpTransportLike {
  sendMail(message: SendMailOptions): Promise<{ messageId?: string }>;
}

export interface SmtpEmailAdapterConfig {
  host: string;
  port?: number;
  secure?: boolean;
  user?: string;
  password?: string;
  fromAddress: string;
  fromName?: string;
  createTransport?: (options: Record<string, unknown>) => SmtpTransportLike;
}

function stripHeaderControl(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Adapter SMTP Brevo (alternatif HTTP API, TRD-14 §4). Memakai nodemailer
 * sebagai transport dan mendukung injeksi transport untuk pengujian.
 */
export class SmtpEmailAdapter implements EmailProvider {
  private readonly transporter: SmtpTransportLike;
  private readonly fromAddress: string;
  private readonly fromName: string;

  constructor(config: SmtpEmailAdapterConfig) {
    const host = config.host?.trim();
    if (!host) {
      throw new NotificationConfigError('SMTP_HOST wajib diisi untuk adapter SMTP Brevo');
    }

    const fromAddress = config.fromAddress?.trim();
    if (!fromAddress || !isValidEmailAddress(fromAddress)) {
      throw new NotificationConfigError(
        'EMAIL_FROM_ADDRESS wajib diisi dengan alamat email yang valid',
      );
    }

    const port = config.port ?? DEFAULT_SMTP_PORT;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new NotificationConfigError('SMTP_PORT harus bilangan bulat 1–65535');
    }

    const user = config.user?.trim();
    const password = config.password?.trim();
    if ((user && !password) || (!user && password)) {
      throw new NotificationConfigError(
        'SMTP_USER dan SMTP_PASSWORD harus diisi bersamaan untuk autentikasi SMTP',
      );
    }

    const secure = config.secure ?? port === 465;
    const fromName =
      stripHeaderControl(config.fromName ?? DEFAULT_EMAIL_FROM_NAME) || DEFAULT_EMAIL_FROM_NAME;

    const transportOptions: Record<string, unknown> = {
      host,
      port,
      secure,
      ...(user && password ? { auth: { user, pass: password } } : {}),
    };

    const factory =
      config.createTransport ??
      ((options: Record<string, unknown>) =>
        createTransport(options as SMTPTransportOptions) as unknown as SmtpTransportLike);

    this.transporter = factory(transportOptions);
    this.fromAddress = fromAddress;
    this.fromName = fromName;
  }

  async sendEmail(message: OutgoingEmail): Promise<EmailProviderResult> {
    const to = message.to.trim();
    if (!isValidEmailAddress(to)) {
      throw new NotificationValidationError('Alamat email tujuan tidak valid', {
        code: 'INVALID_EMAIL_INPUT',
      });
    }

    const toName = message.toName?.trim();

    try {
      const info = await this.transporter.sendMail({
        from: { name: this.fromName, address: this.fromAddress },
        to: toName ? { name: stripHeaderControl(toName), address: to } : to,
        subject: stripHeaderControl(message.subject),
        html: message.html,
        text: message.text,
      });
      return {
        providerMessageId: typeof info.messageId === 'string' && info.messageId.length > 0
          ? info.messageId
          : null,
      };
    } catch (error) {
      const safeError = sanitizeNotificationErrorMessage(error);
      const responseCode =
        error && typeof error === 'object' && 'responseCode' in error
          ? (error as { responseCode?: unknown }).responseCode
          : undefined;
      const retryable =
        typeof responseCode === 'number'
          ? responseCode >= 400 && responseCode < 500
          : true;

      throw new EmailDeliveryError(`Pengiriman email via SMTP gagal: ${safeError.message}`, {
        provider: 'brevo_smtp',
        retryable,
        cause: error,
      });
    }
  }
}

export interface SmtpEmailEnv {
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_SECURE?: boolean;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  EMAIL_FROM_ADDRESS?: string;
  EMAIL_FROM_NAME?: string;
  EMAIL_FROM?: string;
}

export type SmtpEmailEnvExtras = Omit<
  SmtpEmailAdapterConfig,
  'host' | 'port' | 'secure' | 'user' | 'password' | 'fromAddress' | 'fromName'
>;

export function createSmtpEmailAdapterFromEnv(
  env: SmtpEmailEnv,
  extras: SmtpEmailEnvExtras = {},
): SmtpEmailAdapter {
  const host = env.SMTP_HOST?.trim();
  if (!host) {
    throw new NotificationConfigError(
      'SMTP_HOST wajib diisi untuk mengaktifkan pengiriman email via SMTP Brevo',
    );
  }

  const fallbackFrom = parseEmailFrom(env.EMAIL_FROM);
  const fromAddress = env.EMAIL_FROM_ADDRESS?.trim() || fallbackFrom.address;
  const fromName =
    env.EMAIL_FROM_NAME?.trim() || fallbackFrom.name || DEFAULT_EMAIL_FROM_NAME;

  if (!fromAddress) {
    throw new NotificationConfigError(
      'EMAIL_FROM_ADDRESS (atau EMAIL_FROM) wajib diisi untuk pengiriman email Brevo',
    );
  }

  return new SmtpEmailAdapter({
    host,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    user: env.SMTP_USER,
    password: env.SMTP_PASSWORD,
    fromAddress,
    fromName,
    ...extras,
  });
}
