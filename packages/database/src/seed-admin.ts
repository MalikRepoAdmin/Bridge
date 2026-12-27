import 'dotenv/config';
import {
  AdminSeedConflictError,
  AdminSeedValidationError,
  createPrismaAdminSeedRepository,
  seedAdmin,
  validateAdminSeedInput,
} from './admin-seed.js';
import { createDatabaseClient } from './client.js';

async function main(): Promise<void> {
  const input = validateAdminSeedInput({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });

  const prisma = createDatabaseClient();

  try {
    const result = await seedAdmin(createPrismaAdminSeedRepository(prisma), input);
    const statusLabel =
      result.action === 'created'
        ? 'dibuat'
        : result.action === 'updated'
          ? 'diperbarui'
          : 'tidak berubah (idempoten)';

    // Jangan pernah mencatat ADMIN_PASSWORD atau hash sandi ke log.
    console.log(`[seed:admin] Akun admin ${result.user.email} ${statusLabel} (argon2id).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  if (err instanceof AdminSeedValidationError || err instanceof AdminSeedConflictError) {
    console.error(`[seed:admin] ${err.message}`);
  } else {
    console.error('[seed:admin] Gagal:', err instanceof Error ? err.message : err);
  }
  process.exit(1);
});
