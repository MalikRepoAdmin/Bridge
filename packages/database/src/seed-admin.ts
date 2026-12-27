import 'dotenv/config';
import argon2 from 'argon2';
import { createDatabaseClient } from './client.js';

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(message: string): never {
  console.error(`[seed:admin] ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const rawEmail = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!rawEmail || !EMAIL_PATTERN.test(rawEmail.trim())) {
    fail('ADMIN_EMAIL wajib diisi dan berformat email yang valid.');
  }
  if (!password || password.length < PASSWORD_MIN_LENGTH || !PASSWORD_PATTERN.test(password)) {
    fail('ADMIN_PASSWORD minimal 8 karakter dan memuat huruf serta angka (FR-AUT-02).');
  }

  const email = rawEmail.trim().toLowerCase();
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const prisma = createDatabaseClient();

  try {
    const existing = await prisma.user.findUnique({ where: { email } });

    if (existing) {
      if (existing.role !== 'admin') {
        fail(`Email ${email} sudah terdaftar dengan peran ${existing.role}; tidak dapat dijadikan admin.`);
      }

      await prisma.user.update({
        where: { email },
        data: { passwordHash, deletedAt: null },
      });
      console.log(`[seed:admin] Akun admin ${email} diperbarui (argon2id).`);
      return;
    }

    await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: 'admin',
        consentAt: new Date(),
      },
    });
    console.log(`[seed:admin] Akun admin ${email} dibuat.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed:admin] Gagal:', err instanceof Error ? err.message : err);
  process.exit(1);
});
