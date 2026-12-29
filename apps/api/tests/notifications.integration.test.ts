import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  EmailDeliveryError,
  createInMemoryEmailDedupeStore,
  createNotificationService,
  createPrismaNotificationRepository,
  type EmailProvider,
} from '@bridge/notifications';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('T-NOT-02 integrasi Prisma notifications + email Brevo', () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `notif.${suffix}@example.com`;
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user.deleteMany({ where: { email } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('mencatat status pending→sent/failed di tabel notifications dan tidak melempar saat Brevo gagal', async () => {
    if (!databaseUrl) return;
    prisma = createDatabaseClient({ connectionString: databaseUrl });

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: '$argon2id$dummy-hash',
        role: 'seeker',
        consentAt: new Date(),
      },
    });

    const repository = createPrismaNotificationRepository(prisma);
    let call = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        call += 1;
        if (call === 2) {
          throw new EmailDeliveryError('Brevo API menolak email (HTTP 500)', {
            providerStatus: 500,
            providerCode: 'internal_error',
            retryable: true,
          });
        }
        return { providerMessageId: `<msg-${call}@brevo>` };
      },
    };

    const fixedNow = new Date('2026-12-28T12:00:00.000Z');
    const service = createNotificationService({
      provider,
      repository,
      now: () => fixedNow,
    });

    const sentResult = await service.sendEmail({
      to: email,
      template: 'registration_confirmation',
      params: { name: 'Budi', role: 'seeker' },
      userId: user.id,
      type: 'auth.registration_confirmation',
      entityId: user.id,
      idempotencyKey: `registration:${user.id}:${email}`,
      requestId: 'req-int-1',
    });
    expect(sentResult).toMatchObject({
      status: 'sent',
      providerMessageId: '<msg-1@brevo>',
    });

    const failedResult = await service.sendEmail({
      to: email,
      template: 'password_reset',
      params: { resetUrl: 'https://app.bridge.id/reset-password?token=token-rahasia' },
      userId: user.id,
      type: 'auth.password_reset',
      requestId: 'req-int-2',
    });
    expect(failedResult.status).toBe('failed');
    expect(failedResult.error).toContain('HTTP 500');

    const rows = await prisma.notification.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(2);

    const sentRow = rows.find((row) => row.type === 'auth.registration_confirmation');
    expect(sentRow).toBeDefined();
    expect(sentRow).toMatchObject({
      userId: user.id,
      channel: 'email',
      status: 'sent',
      sentAt: fixedNow,
      errorMessage: null,
    });
    expect(sentRow?.title).toContain('Pendaftaran');
    expect(sentRow?.body).not.toContain(email);
    expect(sentRow?.data).toMatchObject({
      template: 'registration_confirmation',
      entity_id: user.id,
      idempotency_key: `registration:${user.id}:${email}`,
    });

    const failedRow = rows.find((row) => row.type === 'auth.password_reset');
    expect(failedRow).toBeDefined();
    expect(failedRow).toMatchObject({
      userId: user.id,
      channel: 'email',
      status: 'failed',
      sentAt: null,
    });
    expect(failedRow?.errorMessage).toContain('HTTP 500');
    expect(failedRow?.errorMessage).not.toContain('token-rahasia');
    expect(failedRow?.body).not.toContain('token-rahasia');
    expect(failedRow?.data).toMatchObject({ template: 'password_reset' });
  });
});

describe.skipIf(!databaseUrl)('T-NOT-02 integrasi Prisma dedupe idempotencyKey', () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `notif.dedupe.${suffix}@example.com`;
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user.deleteMany({ where: { email } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('sendEmail ganda dengan idempotencyKey sama hanya membuat 1 baris & mengembalikan id baris tersimpan', async () => {
    if (!databaseUrl) return;
    prisma = createDatabaseClient({ connectionString: databaseUrl });

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: '$argon2id$dummy-hash',
        role: 'seeker',
        consentAt: new Date(),
      },
    });
    const repository = createPrismaNotificationRepository(prisma);
    let providerCalls = 0;
    const provider: EmailProvider = {
      async sendEmail() {
        providerCalls += 1;
        return { providerMessageId: `<dedupe-${providerCalls}@brevo>` };
      },
    };
    const fixedNow = new Date('2026-12-29T12:00:00.000Z');
    const service = createNotificationService({
      provider,
      repository,
      dedupe: { store: createInMemoryEmailDedupeStore(), windowSeconds: 60 },
      now: () => fixedNow,
    });
    const idempotencyKey = `auth.registration_confirmation:${user.id}:${email}`;
    const input = {
      to: email,
      template: 'registration_confirmation' as const,
      params: { role: 'seeker', loginUrl: 'https://app.bridge.id/login' },
      userId: user.id,
      type: 'auth.registration_confirmation',
      entityId: user.id,
      idempotencyKey,
      requestId: 'req-prisma-dedupe',
    };

    const first = await service.sendEmail(input);
    expect(first).toMatchObject({ status: 'sent', providerMessageId: '<dedupe-1@brevo>' });
    expect(first.deduplicated).toBeUndefined();

    const second = await service.sendEmail({ ...input, requestId: 'req-prisma-dedupe-2' });
    expect(second).toMatchObject({
      id: first.id,
      status: 'sent',
      deduplicated: true,
      providerMessageId: null,
    });
    expect(providerCalls).toBe(1);

    const rows = await prisma.notification.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(first.id);

    const found = await repository.findEmailByIdempotencyKey(idempotencyKey);
    expect(found).toMatchObject({
      id: first.id,
      userId: user.id,
      type: 'auth.registration_confirmation',
      channel: 'email',
      status: 'sent',
    });
  });
});
