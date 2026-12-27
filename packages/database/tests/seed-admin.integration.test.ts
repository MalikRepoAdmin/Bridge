import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { verify as argon2Verify } from 'argon2';
import {
  AdminSeedConflictError,
  createDatabaseClient,
  createPrismaAdminSeedRepository,
  seedAdmin,
  type DatabaseClient,
} from '../src/index.js';

const execFileAsync = promisify(execFile);
const databaseUrl = process.env.TEST_DATABASE_URL;
const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const skip = databaseUrl ? false : 'TEST_DATABASE_URL tidak diisi';

describe('T-ARC-12 integrasi seed admin PostgreSQL', { skip }, () => {
  it('seedAdmin create → unchanged → update → tolak konflik peran terhadap DB nyata', async () => {
    assert.ok(databaseUrl);
    const prisma: DatabaseClient = createDatabaseClient({ connectionString: databaseUrl });
    const repo = createPrismaAdminSeedRepository(prisma);
    const suffix = randomUUID().slice(0, 8);
    const adminEmail = `admin.seed.${suffix}@example.com`;
    const seekerEmail = `seeker.seed.${suffix}@example.com`;

    try {
      const created = await seedAdmin(repo, { email: adminEmail, password: 'Rahasia123' });
      assert.equal(created.action, 'created');
      assert.equal(created.user.email, adminEmail);

      const firstRow = await prisma.user.findUnique({ where: { email: adminEmail } });
      assert.ok(firstRow);
      assert.equal(firstRow.role, 'admin');
      assert.match(firstRow.passwordHash, /^\$argon2id\$/);
      assert.equal(await argon2Verify(firstRow.passwordHash, 'Rahasia123'), true);

      const unchanged = await seedAdmin(repo, { email: adminEmail, password: 'Rahasia123' });
      assert.equal(unchanged.action, 'unchanged');
      assert.equal(unchanged.user.id, created.user.id);
      assert.equal(await prisma.user.count({ where: { email: adminEmail } }), 1);

      const updated = await seedAdmin(repo, { email: adminEmail, password: 'SandiBaru456' });
      assert.equal(updated.action, 'updated');
      assert.equal(updated.user.id, created.user.id);
      assert.equal(await prisma.user.count({ where: { email: adminEmail } }), 1);

      const updatedRow = await prisma.user.findUnique({ where: { email: adminEmail } });
      assert.ok(updatedRow);
      assert.equal(await argon2Verify(updatedRow.passwordHash, 'SandiBaru456'), true);
      assert.equal(await argon2Verify(updatedRow.passwordHash, 'Rahasia123'), false);

      await prisma.user.create({
        data: {
          email: seekerEmail,
          passwordHash: firstRow.passwordHash,
          role: 'seeker',
          consentAt: new Date(),
        },
      });

      await assert.rejects(
        () => seedAdmin(repo, { email: seekerEmail, password: 'Rahasia123' }),
        AdminSeedConflictError,
      );
      const seekerRow = await prisma.user.findUnique({ where: { email: seekerEmail } });
      assert.equal(seekerRow?.role, 'seeker');
      assert.equal(seekerRow?.passwordHash, firstRow.passwordHash);
    } finally {
      await prisma.user.deleteMany({
        where: { email: { in: [adminEmail, seekerEmail] } },
      });
      await prisma.$disconnect();
    }
  });

  it('perintah seed:admin idempoten saat dijalankan dua kali dan tidak mencetak sandi', async () => {
    assert.ok(databaseUrl);
    const prisma = createDatabaseClient({ connectionString: databaseUrl });
    const suffix = randomUUID().slice(0, 8);
    const adminEmail = `admin.cli.${suffix}@example.com`;
    const adminPassword = 'RahasiaCli123';
    const env = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPassword,
    };

    try {
      const first = await execFileAsync(
        process.execPath,
        ['--import', 'tsx', 'src/seed-admin.ts'],
        { cwd: packageRoot, env },
      );
      assert.match(first.stdout, /dibuat/);
      assert.equal(first.stdout.includes(adminPassword), false);
      assert.equal(first.stderr.includes(adminPassword), false);

      const second = await execFileAsync(
        process.execPath,
        ['--import', 'tsx', 'src/seed-admin.ts'],
        { cwd: packageRoot, env },
      );
      assert.match(second.stdout, /tidak berubah \(idempoten\)/);
      assert.equal(second.stdout.includes(adminPassword), false);

      const rows = await prisma.user.findMany({ where: { email: adminEmail } });
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.role, 'admin');
      assert.equal(rows[0]?.email, adminEmail);
    } finally {
      await prisma.user.deleteMany({ where: { email: adminEmail } });
      await prisma.$disconnect();
    }
  });
});
