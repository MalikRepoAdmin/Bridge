import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '@bridge/config';
import {
  BrevoEmailAdapter,
  EMAIL_TEMPLATE_NAMES,
  EMAIL_TEMPLATES,
  EmailDeliveryError,
  NotificationConfigError,
  NotificationValidationError,
  SmtpEmailAdapter,
  createBrevoEmailAdapterFromEnv,
  createEmailProviderFromEnv,
  createNotificationService,
  createSmtpEmailAdapterFromEnv,
  escapeHtml,
  renderEmailTemplate,
  type BrevoFetch,
  type EmailProvider,
  type EmailTemplate,
  type OutgoingEmail,
  type SendEmailInput,
  type SmtpTransportLike,
} from '@bridge/notifications';
import {
  createCapturingNotificationLogger,
  InMemoryNotificationRepository,
} from './helpers/in-memory-notifications.js';

const SAMPLE_PARAMS: Record<EmailTemplate, Record<string, unknown>> = {
  registration_confirmation: {
    name: 'Budi',
    role: 'seeker',
    loginUrl: 'https://app.bridge.id/login',
  },
  password_reset: {
    name: 'Budi',
    resetUrl: 'https://app.bridge.id/reset-password?token=rahasia-sekali',
    expiresMinutes: 30,
  },
  password_reset_confirmation: {
    name: 'Budi',
  },
  company_verification: {
    companyName: 'PT Maju Jaya',
    status: 'verified',
    dashboardUrl: 'https://app.bridge.id/employer',
  },
  application_submitted: {
    seekerName: 'Budi',
    jobTitle: 'Backend Engineer',
    companyName: 'PT Maju Jaya',
    applicationUrl: 'https://app.bridge.id/applications/123',
  },
  application_status_changed: {
    seekerName: 'Budi',
    jobTitle: 'Backend Engineer',
    companyName: 'PT Maju Jaya',
    previousStatus: 'screening',
    newStatus: 'interview',
    note: 'Wawancara Senin pukul 10.00',
    applicationUrl: 'https://app.bridge.id/applications/123',
  },
  evidence_request: {
    referenceName: 'Andi Wijaya',
    seekerName: 'Budi Santoso',
    claimText: 'Menguasai TypeScript',
    message: 'Mohon konfirmasi pengalaman kerja',
    evidenceUrl: 'https://app.bridge.id/evidence/token-contoh-rahasia',
    expiresAt: '2027-01-06T10:00:00.000Z',
  },
  account_deletion: {
    name: 'Budi',
  },
  admin_job_closed: {
    jobTitle: 'Backend Engineer',
    companyName: 'PT Maju Jaya',
    reason: 'Persyaratan diskriminatif',
    dashboardUrl: 'https://app.bridge.id/employer/jobs',
  },
};

function makeFetchResponse(status: number, body: unknown): {
  ok: boolean;
  status: number;
  text(): Promise<string>;
} {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => raw,
  };
}

function expectNotificationError(
  fn: () => unknown,
  errorClass: new (...args: never[]) => Error,
  code?: string,
): Error {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(errorClass);
    if (code) {
      expect((error as { code?: string }).code).toBe(code);
    }
    return error as Error;
  }
  throw new Error('Fungsi seharusnya melempar error');
}

describe('T-NOT-02 konfigurasi env notifikasi & adapter Brevo', () => {
  it('loadConfig/loadWorkerConfig memiliki default email aman dan mendukung override', () => {
    const apiEnv = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
    });
    expect(apiEnv.EMAIL_FROM_NAME).toBe('Bridge');
    expect(apiEnv.BREVO_API_URL).toBe('https://api.brevo.com/v3/smtp/email');
    expect(apiEnv.EMAIL_SEND_TIMEOUT_MS).toBe(10_000);
    expect(apiEnv.BREVO_API_KEY).toBeUndefined();
    expect(apiEnv.EMAIL_FROM_ADDRESS).toBeUndefined();
    expect(apiEnv.SMTP_HOST).toBeUndefined();

    const customEnv = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
      BREVO_API_KEY: 'xkeysib-test',
      EMAIL_FROM_ADDRESS: 'no-reply@bridge.id',
      EMAIL_FROM_NAME: 'Bridge ID',
      BREVO_API_URL: 'http://127.0.0.1:9999/v3/smtp/email',
      EMAIL_SEND_TIMEOUT_MS: '5000',
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      SMTP_USER: 'smtp-user',
      SMTP_PASSWORD: 'smtp-pass',
    });
    expect(customEnv).toMatchObject({
      BREVO_API_KEY: 'xkeysib-test',
      EMAIL_FROM_ADDRESS: 'no-reply@bridge.id',
      EMAIL_FROM_NAME: 'Bridge ID',
      BREVO_API_URL: 'http://127.0.0.1:9999/v3/smtp/email',
      EMAIL_SEND_TIMEOUT_MS: 5000,
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: 'smtp-user',
      SMTP_PASSWORD: 'smtp-pass',
    });
  });

  it('factory env memvalidasi kredensial dan mendukung alias EMAIL_FROM', () => {
    expectNotificationError(
      () => createBrevoEmailAdapterFromEnv({}),
      NotificationConfigError,
      'INVALID_NOTIFICATION_CONFIG',
    );
    expectNotificationError(
      () => createBrevoEmailAdapterFromEnv({ BREVO_API_KEY: 'xkeysib-test' }),
      NotificationConfigError,
    );

    const adapter = createBrevoEmailAdapterFromEnv({
      BREVO_API_KEY: 'xkeysib-test',
      EMAIL_FROM: 'Bridge Resmi <no-reply@bridge.id>',
    });
    expect(adapter).toBeInstanceOf(BrevoEmailAdapter);

    const httpProvider = createEmailProviderFromEnv(
      { BREVO_API_KEY: 'xkeysib-test', EMAIL_FROM_ADDRESS: 'no-reply@bridge.id' },
      {
        fetchImpl: async () => makeFetchResponse(201, { messageId: '<factory-http@brevo>' }),
      },
    );
    expect(httpProvider).toBeInstanceOf(BrevoEmailAdapter);

    const unconfigured = createEmailProviderFromEnv({});
    return expect(
      unconfigured.sendEmail({
        to: 'budi@example.com',
        subject: 'Halo',
        html: '<p>Halo</p>',
        text: 'Halo',
        type: 'test.email',
      }),
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_CONFIGURED', retryable: false });
  });

  it('SmtpEmailAdapter (alternatif SMTP Brevo) mengirim via transport, memetakan error, dan dipilih factory saat SMTP_HOST diisi', async () => {
    const calls: Array<{
      from?: unknown;
      to?: unknown;
      subject?: string;
      html?: string;
      text?: string;
    }> = [];
    const createTransport = (options: Record<string, unknown>): SmtpTransportLike => {
      expect(options).toMatchObject({
        host: 'smtp-relay.brevo.com',
        port: 587,
        secure: false,
        auth: { user: 'smtp-user', pass: 'smtp-pass' },
      });
      return {
        async sendMail(message) {
          calls.push({
            from: message.from,
            to: message.to,
            subject: message.subject,
            html: message.html,
            text: message.text,
          });
          return { messageId: '<smtp-msg@brevo>' };
        },
      };
    };

    const adapter = new SmtpEmailAdapter({
      host: 'smtp-relay.brevo.com',
      port: 587,
      user: 'smtp-user',
      password: 'smtp-pass',
      fromAddress: 'no-reply@bridge.id',
      fromName: 'Bridge',
      createTransport,
    });

    const result = await adapter.sendEmail({
      to: 'budi@example.com',
      toName: 'Budi',
      subject: 'Halo SMTP',
      html: '<p>Halo</p>',
      text: 'Halo',
      type: 'test.smtp',
    });
    expect(result).toEqual({ providerMessageId: '<smtp-msg@brevo>' });
    expect(calls[0]).toMatchObject({
      from: { name: 'Bridge', address: 'no-reply@bridge.id' },
      to: { name: 'Budi', address: 'budi@example.com' },
      subject: 'Halo SMTP',
      html: '<p>Halo</p>',
      text: 'Halo',
    });

    const failing = new SmtpEmailAdapter({
      host: 'smtp-relay.brevo.com',
      fromAddress: 'no-reply@bridge.id',
      createTransport: () => ({
        async sendMail() {
          const error = Object.assign(
            new Error('535 auth gagal budi@example.com xkeysib-rahasia-sekali'),
            { responseCode: 535 },
          );
          throw error;
        },
      }),
    });
    const smtpError = await failing
      .sendEmail({
        to: 'budi@example.com',
        subject: 'Halo',
        html: '<p>Halo</p>',
        text: 'Halo',
        type: 'test.smtp',
      })
      .catch((error: unknown) => error);
    expect(smtpError).toBeInstanceOf(EmailDeliveryError);
    expect(smtpError).toMatchObject({ provider: 'brevo_smtp', retryable: false });
    expect((smtpError as Error).message).toContain('[REDACTED_EMAIL]');
    expect((smtpError as Error).message).not.toContain('budi@example.com');
    expect((smtpError as Error).message).not.toContain('xkeysib-rahasia-sekali');

    expectNotificationError(
      () => new SmtpEmailAdapter({ host: '', fromAddress: 'no-reply@bridge.id' }),
      NotificationConfigError,
    );
    expectNotificationError(
      () =>
        new SmtpEmailAdapter({
          host: 'smtp-relay.brevo.com',
          user: 'hanya-user',
          fromAddress: 'no-reply@bridge.id',
        }),
      NotificationConfigError,
    );

    const fromEnv = createSmtpEmailAdapterFromEnv(
      {
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_USER: 'smtp-user',
        SMTP_PASSWORD: 'smtp-pass',
        EMAIL_FROM: 'Bridge <no-reply@bridge.id>',
      },
      {
        createTransport: () => ({
          async sendMail() {
            return { messageId: '<env@smtp>' };
          },
        }),
      },
    );
    expect(fromEnv).toBeInstanceOf(SmtpEmailAdapter);

    const provider = createEmailProviderFromEnv(
      {
        SMTP_HOST: 'smtp-relay.brevo.com',
        SMTP_USER: 'smtp-user',
        SMTP_PASSWORD: 'smtp-pass',
        EMAIL_FROM_ADDRESS: 'no-reply@bridge.id',
      },
      {
        createSmtpTransport: () => ({
          async sendMail() {
            return { messageId: '<factory@smtp>' };
          },
        }),
      },
    );
    expect(provider).toBeInstanceOf(SmtpEmailAdapter);
    expect(
      await provider.sendEmail({
        to: 'budi@example.com',
        subject: 'Halo',
        html: '<p>Halo</p>',
        text: 'Halo',
        type: 'test.smtp',
      }),
    ).toEqual({ providerMessageId: '<factory@smtp>' });
  });

  it('BrevoEmailAdapter mengirim payload HTTP yang benar ke API Brevo dan mengembalikan messageId', async () => {
    const calls: Array<{
      url: string;
      init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal };
    }> = [];
    const fakeFetch: BrevoFetch = async (url, init) => {
      calls.push({ url, init });
      return makeFetchResponse(201, { messageId: '<msg-123@smtp-relay.mailin.fr>' });
    };
    const adapter = new BrevoEmailAdapter({
      apiKey: 'xkeysib-rahasia',
      fromAddress: 'no-reply@bridge.id',
      fromName: 'Bridge',
      fetchImpl: fakeFetch,
    });

    const result = await adapter.sendEmail({
      to: 'budi@example.com',
      toName: 'Budi',
      subject: 'Halo dari Bridge',
      html: '<p>Halo</p>',
      text: 'Halo',
      type: 'auth.registration_confirmation',
      template: 'registration_confirmation',
    });

    expect(result).toEqual({ providerMessageId: '<msg-123@smtp-relay.mailin.fr>' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers).toMatchObject({
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': 'xkeysib-rahasia',
    });
    expect(JSON.parse(calls[0].init.body)).toEqual({
      sender: { email: 'no-reply@bridge.id', name: 'Bridge' },
      to: [{ email: 'budi@example.com', name: 'Budi' }],
      subject: 'Halo dari Bridge',
      htmlContent: '<p>Halo</p>',
      textContent: 'Halo',
    });
  });

  it('BrevoEmailAdapter memetakan galat HTTP/network/timeout ke EmailDeliveryError tersanitasi', async () => {
    const baseConfig = {
      apiKey: 'xkeysib-rahasia-sekali',
      fromAddress: 'no-reply@bridge.id',
    };
    const message: OutgoingEmail = {
      to: 'budi@example.com',
      subject: 'Halo',
      html: '<p>Halo</p>',
      text: 'Halo',
      type: 'test.email',
    };

    const serverError = await new BrevoEmailAdapter({
      ...baseConfig,
      fetchImpl: async () =>
        makeFetchResponse(500, {
          code: 'internal_error',
          message: 'Gagal kirim ke budi@example.com dengan xkeysib-rahasia-sekali',
        }),
    })
      .sendEmail(message)
      .catch((error: unknown) => error);

    expect(serverError).toBeInstanceOf(EmailDeliveryError);
    expect(serverError).toMatchObject({
      code: 'EMAIL_PROVIDER_ERROR',
      provider: 'brevo',
      providerStatus: 500,
      providerCode: 'internal_error',
      retryable: true,
    });
    expect((serverError as Error).message).toContain('[REDACTED_EMAIL]');
    expect((serverError as Error).message).not.toContain('budi@example.com');
    expect((serverError as Error).message).not.toContain('xkeysib-rahasia-sekali');

    const clientError = await new BrevoEmailAdapter({
      ...baseConfig,
      fetchImpl: async () => makeFetchResponse(400, { code: 'invalid_parameter', message: 'Bad request' }),
    })
      .sendEmail(message)
      .catch((error: unknown) => error);
    expect(clientError).toMatchObject({
      code: 'EMAIL_PROVIDER_ERROR',
      providerStatus: 400,
      retryable: false,
    });

    const rateLimited = await new BrevoEmailAdapter({
      ...baseConfig,
      fetchImpl: async () => makeFetchResponse(429, { code: 'too_many_requests' }),
    })
      .sendEmail(message)
      .catch((error: unknown) => error);
    expect(rateLimited).toMatchObject({ providerStatus: 429, retryable: true });

    const networkError = await new BrevoEmailAdapter({
      ...baseConfig,
      fetchImpl: async () => {
        throw new Error('ECONNRESET');
      },
    })
      .sendEmail(message)
      .catch((error: unknown) => error);
    expect(networkError).toMatchObject({
      code: 'EMAIL_PROVIDER_ERROR',
      retryable: true,
    });
    expect((networkError as Error).message).not.toContain('xkeysib-rahasia-sekali');

    const timeoutAdapter = new BrevoEmailAdapter({
      ...baseConfig,
      timeoutMs: 20,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    });
    const timeoutError = await timeoutAdapter
      .sendEmail(message)
      .catch((error: unknown) => error);
    expect(timeoutError).toMatchObject({ code: 'EMAIL_TIMEOUT', retryable: true });
  });
});

describe('T-NOT-02 template email inti (registrasi, reset sandi, verifikasi, lamaran, status)', () => {
  it('merender 9 template inti dalam Bahasa Indonesia dengan HTML + teks + ringkasan aman', () => {
    expect(EMAIL_TEMPLATE_NAMES).toEqual([...EMAIL_TEMPLATES]);
    expect(EMAIL_TEMPLATES).toEqual([
      'registration_confirmation',
      'password_reset',
      'password_reset_confirmation',
      'company_verification',
      'application_submitted',
      'application_status_changed',
      'evidence_request',
      'account_deletion',
      'admin_job_closed',
    ]);

    for (const template of EMAIL_TEMPLATES) {
      const rendered = renderEmailTemplate(template, SAMPLE_PARAMS[template]);
      expect(rendered.subject.length).toBeGreaterThan(0);
      expect(rendered.html).toContain('<!doctype html>');
      expect(rendered.html).toContain('lang="id"');
      expect(rendered.text.length).toBeGreaterThan(0);
      expect(rendered.summary.length).toBeGreaterThan(0);
    }

    const reset = renderEmailTemplate('password_reset', SAMPLE_PARAMS.password_reset);
    expect(reset.subject).toContain('Atur Ulang Kata Sandi');
    expect(reset.html).toContain('https://app.bridge.id/reset-password?token=rahasia-sekali');
    expect(reset.text).toContain('https://app.bridge.id/reset-password?token=rahasia-sekali');
    expect(reset.text).toContain('30 menit');
    expect(reset.summary).not.toContain('rahasia-sekali');

    const verificationRejected = renderEmailTemplate('company_verification', {
      companyName: 'PT Contoh',
      status: 'rejected',
      reason: 'Dokumen badan usaha belum lengkap',
    });
    expect(verificationRejected.subject).toContain('Ditolak');
    expect(verificationRejected.text).toContain('Dokumen badan usaha belum lengkap');
    expect(verificationRejected.summary).toBe('Hasil verifikasi perusahaan: ditolak.');

    const submissionRejected = renderEmailTemplate('application_submitted', {
      jobTitle: 'Backend Engineer',
      status: 'rejected',
      reason: 'Berkas lamaran tidak lengkap',
    });
    expect(submissionRejected.subject).toContain('Tidak Dapat Diproses');
    expect(submissionRejected.text).toContain('Berkas lamaran tidak lengkap');

    const statusChanged = renderEmailTemplate('application_status_changed', {
      ...SAMPLE_PARAMS.application_status_changed,
      newStatus: 'accepted',
      note: 'Selamat, lamaran Anda diterima.',
    });
    expect(statusChanged.subject).toContain('Diterima');
    expect(statusChanged.text).toContain('Seleksi Berkas');
    expect(statusChanged.text).toContain('Diterima');
    expect(statusChanged.text).toContain('Selamat, lamaran Anda diterima.');

    const evidence = renderEmailTemplate('evidence_request', SAMPLE_PARAMS.evidence_request);
    expect(evidence.subject).toContain('Permintaan Konfirmasi Referensi');
    expect(evidence.html).toContain('https://app.bridge.id/evidence/token-contoh-rahasia');
    expect(evidence.text).toContain('https://app.bridge.id/evidence/token-contoh-rahasia');
    expect(evidence.text).toContain('Menguasai TypeScript');
    expect(evidence.summary).not.toContain('token-contoh-rahasia');

    const deletion = renderEmailTemplate('account_deletion', SAMPLE_PARAMS.account_deletion);
    expect(deletion.subject).toContain('Dihapus');
    expect(deletion.text).toContain('Budi');

    const adminClosed = renderEmailTemplate('admin_job_closed', SAMPLE_PARAMS.admin_job_closed);
    expect(adminClosed.subject).toContain('Ditutup');
    expect(adminClosed.text).toContain('Backend Engineer');
    expect(adminClosed.text).toContain('Persyaratan diskriminatif');
    expect(adminClosed.html).toContain('https://app.bridge.id/employer/jobs');
  });

  it('meng-escape HTML parameter dinamis, membersihkan CR/LF subjek, dan memvalidasi URL/parameter wajib', () => {
    const injection = '<script>alert("xss")</script> & "kutip"';
    expect(escapeHtml(injection)).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &quot;kutip&quot;',
    );

    const rendered = renderEmailTemplate('registration_confirmation', {
      name: injection,
      role: 'seeker',
    });
    expect(rendered.html).not.toContain('<script>alert');
    expect(rendered.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');

    const company = renderEmailTemplate('company_verification', {
      companyName: '<b>PT X</b>',
      status: 'verified',
    });
    expect(company.html).not.toContain('<b>PT X</b>');
    expect(company.html).toContain('&lt;b&gt;PT X&lt;/b&gt;');

    const subjectInjection = renderEmailTemplate('application_status_changed', {
      jobTitle: 'Backend\r\nBcc: evil@example.com',
      newStatus: 'screening',
    });
    expect(subjectInjection.subject).not.toMatch(/[\r\n]/);

    expectNotificationError(
      () => renderEmailTemplate('password_reset', { resetUrl: 'javascript:alert(1)' }),
      NotificationValidationError,
      'INVALID_TEMPLATE_PARAM',
    );
    expectNotificationError(
      () => renderEmailTemplate('password_reset', {}),
      NotificationValidationError,
      'INVALID_TEMPLATE_PARAM',
    );
    expectNotificationError(
      () => renderEmailTemplate('company_verification', { companyName: 'PT X', status: 'pending' }),
      NotificationValidationError,
      'INVALID_TEMPLATE_PARAM',
    );
    expectNotificationError(
      () => renderEmailTemplate('tidak_ada' as EmailTemplate, {}),
      NotificationValidationError,
      'UNKNOWN_EMAIL_TEMPLATE',
    );
  });
});

describe('T-NOT-02 NotificationService.sendEmail (persistensi status & kegagalan non-blocking)', () => {
  async function createFixture() {
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    const providerCalls: OutgoingEmail[] = [];
    let providerError: unknown = null;
    let providerMessageId: string | null = '<msg-1@brevo>';

    const provider: EmailProvider = {
      async sendEmail(message) {
        providerCalls.push(message);
        if (providerError) throw providerError;
        return { providerMessageId };
      },
    };

    const fixedNow = new Date('2026-12-28T12:00:00.000Z');
    const service = createNotificationService({
      provider,
      repository,
      logger,
      now: () => fixedNow,
    });

    return {
      repository,
      logs,
      logger,
      providerCalls,
      service,
      fixedNow,
      setProviderError(error: unknown) {
        providerError = error;
      },
      setProviderMessageId(id: string | null) {
        providerMessageId = id;
      },
    };
  }

  function buildInput(overrides: Partial<SendEmailInput> = {}): SendEmailInput {
    return {
      to: 'budi@example.com',
      toName: 'Budi',
      template: 'registration_confirmation',
      params: SAMPLE_PARAMS.registration_confirmation,
      userId: randomUUID(),
      type: 'auth.registration_confirmation',
      entityId: randomUUID(),
      idempotencyKey: 'auth.registration_confirmation:entity:budi@example.com',
      requestId: 'req-notif-1',
      ...overrides,
    };
  }

  it('mengirim semua template inti, mencatat pending→sent, dan log terstruktur tanpa PII/token', async () => {
    const fixture = await createFixture();
    const userId = randomUUID();

    for (const template of EMAIL_TEMPLATES) {
      const input = buildInput({
        template,
        params: SAMPLE_PARAMS[template],
        userId,
        type: `test.${template}`,
        entityId: userId,
        idempotencyKey: `test:${template}:${userId}`,
        requestId: `req-${template}`,
      });
      const result = await fixture.service.sendEmail(input);

      expect(result.status).toBe('sent');
      expect(result.providerMessageId).toBe('<msg-1@brevo>');
      expect(result.error).toBeNull();
    }

    expect(fixture.providerCalls).toHaveLength(9);
    expect(fixture.repository.records).toHaveLength(9);

    for (const [index, template] of EMAIL_TEMPLATES.entries()) {
      const record = fixture.repository.records[index];
      const rendered = renderEmailTemplate(template, SAMPLE_PARAMS[template]);
      expect(record).toMatchObject({
        userId,
        type: `test.${template}`,
        channel: 'email',
        title: rendered.subject,
        body: rendered.summary,
        status: 'sent',
        sentAt: fixture.fixedNow,
        errorMessage: null,
      });
      expect(record.data).toMatchObject({
        template,
        entity_id: userId,
        idempotency_key: `test:${template}:${userId}`,
      });

      const log = fixture.logs[index];
      expect(log.level).toBe('info');
      expect(log.data).toMatchObject({
        event: 'email_sent',
        request_id: `req-${template}`,
        notification_id: record.id,
        type: `test.${template}`,
        channel: 'email',
        status: 'sent',
        provider_message_id: '<msg-1@brevo>',
      });
      expect(typeof log.data.duration_ms).toBe('number');
    }

    const resetRecord = fixture.repository.records[1];
    const resetLog = fixture.logs[1];
    expect(resetRecord.body).not.toContain('rahasia-sekali');
    expect(JSON.stringify(resetLog)).not.toContain('rahasia-sekali');
    expect(JSON.stringify(fixture.logs)).not.toContain('budi@example.com');
  });

  it('provider gagal → 429/5xx tercatat failed, tersanitasi, tidak melempar, dan tidak memblokir aksi utama', async () => {
    const fixture = await createFixture();
    const input = buildInput({
      template: 'password_reset',
      params: SAMPLE_PARAMS.password_reset,
      type: 'auth.password_reset',
      requestId: 'req-fail-1',
    });
    fixture.setProviderError(
      new EmailDeliveryError(
        'Brevo API menolak email (HTTP 500): gagal budi@example.com xkeysib-rahasia',
        { providerStatus: 500, providerCode: 'internal_error', retryable: true },
      ),
    );

    const result = await fixture.service.sendEmail(input);

    expect(result).toMatchObject({
      id: fixture.repository.records[0].id,
      status: 'failed',
      providerMessageId: null,
    });
    expect(result.error).toContain('[REDACTED_EMAIL]');
    expect(result.error).not.toContain('budi@example.com');
    expect(result.error).not.toContain('xkeysib-rahasia');
    expect(result.error).not.toContain('rahasia-sekali');

    const record = fixture.repository.records[0];
    expect(record).toMatchObject({
      status: 'failed',
      sentAt: null,
      errorMessage: result.error,
    });
    expect(record.body).not.toContain('rahasia-sekali');

    const failLog = fixture.logs.find((log) => log.data.event === 'email_failed');
    expect(failLog?.level).toBe('error');
    expect(failLog?.data).toMatchObject({
      event: 'email_failed',
      request_id: 'req-fail-1',
      notification_id: record.id,
      type: 'auth.password_reset',
      channel: 'email',
      status: 'failed',
      provider_message_id: null,
      error_code: 'EMAIL_PROVIDER_ERROR',
      retryable: true,
    });
    expect(JSON.stringify(fixture.logs)).not.toContain('budi@example.com');
    expect(JSON.stringify(fixture.logs)).not.toContain('rahasia-sekali');
  });

  it('provider tanpa konfigurasi Brevo tetap tercatat failed tanpa melempar error', async () => {
    const repository = new InMemoryNotificationRepository();
    const { logs, logger } = createCapturingNotificationLogger();
    const service = createNotificationService({
      provider: createEmailProviderFromEnv({}),
      repository,
      logger,
    });

    const result = await service.sendEmail(buildInput());

    expect(result.status).toBe('failed');
    expect(result.error).toContain('Konfigurasi email belum diisi');
    expect(repository.records[0]).toMatchObject({
      status: 'failed',
      sentAt: null,
    });
    expect(repository.records[0].errorMessage).toContain('Konfigurasi email belum diisi');
    const failLog = logs.find((log) => log.data.event === 'email_failed');
    expect(failLog?.data).toMatchObject({ error_code: 'EMAIL_NOT_CONFIGURED' });
  });

  it('kegagalan repository (create/markSent) tidak menggagalkan pengiriman maupun aksi utama', async () => {
    const { logs, logger } = createCapturingNotificationLogger();
    const providerCalls: OutgoingEmail[] = [];
    const provider: EmailProvider = {
      async sendEmail(message) {
        providerCalls.push(message);
        return { providerMessageId: '<msg-repo@brevo>' };
      },
    };

    const createFailingRepo = {
      createPendingEmail: vi.fn(async () => {
        throw new Error('DB down');
      }),
      markSent: vi.fn(async () => undefined),
      markFailed: vi.fn(async () => undefined),
    };
    const createFailingService = createNotificationService({
      provider,
      repository: createFailingRepo,
      logger,
    });
    const createResult = await createFailingService.sendEmail(buildInput());
    expect(createResult.status).toBe('sent');
    expect(createResult.id).toBeTruthy();
    expect(providerCalls).toHaveLength(1);
    expect(logs.some((log) => log.data.event === 'notification_persist_failed')).toBe(true);

    const markFailingRepo = {
      createPendingEmail: vi.fn(async () => ({
        id: randomUUID(),
        userId: randomUUID(),
        type: 'auth.registration_confirmation',
        channel: 'email' as const,
        title: 'Judul',
        body: 'Ringkasan',
        data: null,
        status: 'pending' as const,
        readAt: null,
        sentAt: null,
        errorMessage: null,
        createdAt: new Date(),
      })),
      markSent: vi.fn(async () => {
        throw new Error('DB update gagal');
      }),
      markFailed: vi.fn(async () => undefined),
    };
    const markFailingService = createNotificationService({
      provider,
      repository: markFailingRepo,
      logger,
    });
    const markResult = await markFailingService.sendEmail(buildInput());
    expect(markResult.status).toBe('sent');
    expect(logs.some((log) => log.data.event === 'notification_repository_error')).toBe(true);
  });

  it('tanpa userId tetap mengirim email dan log, tanpa menyimpan baris notifikasi', async () => {
    const fixture = await createFixture();
    const input = buildInput({ userId: undefined });
    const result = await fixture.service.sendEmail(input);

    expect(result.status).toBe('sent');
    expect(fixture.repository.records).toHaveLength(0);
    expect(fixture.providerCalls).toHaveLength(1);
    expect(fixture.logs[0].data).toMatchObject({
      event: 'email_sent',
      notification_id: result.id,
      request_id: 'req-notif-1',
    });
  });

  it('menolak input tidak valid sebelum memanggil provider/repository', async () => {
    const fixture = await createFixture();
    const providerSpy = vi.spyOn(fixture.providerCalls, 'push');

    await expect(
      fixture.service.sendEmail(buildInput({ to: 'bukan-email' })),
    ).rejects.toBeInstanceOf(NotificationValidationError);
    await expect(
      fixture.service.sendEmail(buildInput({ type: '' })),
    ).rejects.toBeInstanceOf(NotificationValidationError);
    await expect(
      fixture.service.sendEmail(
        buildInput({ template: 'tidak_ada' as EmailTemplate }),
      ),
    ).rejects.toBeInstanceOf(NotificationValidationError);
    await expect(
      fixture.service.sendEmail(
        buildInput({ template: 'password_reset', params: {} }),
      ),
    ).rejects.toBeInstanceOf(NotificationValidationError);

    expect(providerSpy).not.toHaveBeenCalled();
    expect(fixture.providerCalls).toHaveLength(0);
    expect(fixture.repository.records).toHaveLength(0);
  });

  it('mengirim email nyata lewat fetch ke endpoint Brevo tiruan lokal (HTTP)', async () => {
    let received: {
      method?: string;
      url?: string;
      headers?: IncomingHttpHeaders;
      body?: string;
    } = {};

    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += String(chunk);
      });
      req.on('end', () => {
        received = {
          method: req.method,
          url: req.url,
          headers: req.headers,
          body,
        };
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ messageId: '<local-msg@smtp>' }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    try {
      const adapter = createBrevoEmailAdapterFromEnv({
        BREVO_API_KEY: 'xkeysib-local-test',
        EMAIL_FROM_ADDRESS: 'no-reply@bridge.id',
        BREVO_API_URL: `http://127.0.0.1:${port}/v3/smtp/email`,
        EMAIL_SEND_TIMEOUT_MS: 2_000,
      });
      const service = createNotificationService({ provider: adapter });

      const result = await service.sendEmail(
        buildInput({
          template: 'company_verification',
          params: SAMPLE_PARAMS.company_verification,
          type: 'company.verification_decided',
        }),
      );

      expect(result).toMatchObject({
        status: 'sent',
        providerMessageId: '<local-msg@smtp>',
      });
      expect(received.method).toBe('POST');
      expect(received.url).toBe('/v3/smtp/email');
      expect(received.headers?.['api-key']).toBe('xkeysib-local-test');
      const payload = JSON.parse(received.body ?? '{}');
      expect(payload).toMatchObject({
        sender: { email: 'no-reply@bridge.id', name: 'Bridge' },
        to: [{ email: 'budi@example.com', name: 'Budi' }],
      });
      expect(payload.htmlContent).toContain('PT Maju Jaya');
      expect(payload.textContent).toContain('PT Maju Jaya');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
