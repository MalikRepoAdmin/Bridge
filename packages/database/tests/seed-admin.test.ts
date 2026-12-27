import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { verify as argon2Verify } from 'argon2';
import {
  AdminSeedConflictError,
  AdminSeedValidationError,
  seedAdmin,
  validateAdminSeedInput,
  type AdminSeedRepository,
  type StoredAdminSeedUser,
} from '../src/admin-seed.js';

class InMemoryAdminSeedRepository implements AdminSeedRepository {
  readonly users = new Map<string, StoredAdminSeedUser>();
  createCalls = 0;
  updateCalls = 0;
  simulateRaceOnNextCreate = false;
  private sequence = 1;

  async findByEmail(email: string): Promise<StoredAdminSeedUser | null> {
    const user = this.users.get(email);
    return user ? { ...user } : null;
  }

  async createAdmin(input: {
    email: string;
    passwordHash: string;
    consentAt: Date;
  }): Promise<StoredAdminSeedUser> {
    this.createCalls += 1;

    if (this.simulateRaceOnNextCreate) {
      this.simulateRaceOnNextCreate = false;
      const concurrentUser: StoredAdminSeedUser = {
        id: `user-${this.sequence++}`,
        email: input.email,
        role: 'admin',
        passwordHash: input.passwordHash,
        deletedAt: null,
      };
      this.users.set(input.email, concurrentUser);
      throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    }

    if (this.users.has(input.email)) {
      throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    }

    const created: StoredAdminSeedUser = {
      id: `user-${this.sequence++}`,
      email: input.email,
      role: 'admin',
      passwordHash: input.passwordHash,
      deletedAt: null,
    };
    this.users.set(input.email, created);
    return { ...created };
  }

  async updateAdmin(
    email: string,
    changes: { passwordHash?: string; deletedAt?: Date | null },
  ): Promise<StoredAdminSeedUser> {
    this.updateCalls += 1;
    const existing = this.users.get(email);
    if (!existing) throw new Error('User tidak ditemukan');

    const updated: StoredAdminSeedUser = {
      ...existing,
      ...(changes.passwordHash !== undefined ? { passwordHash: changes.passwordHash } : {}),
      ...(changes.deletedAt !== undefined ? { deletedAt: changes.deletedAt } : {}),
    };
    this.users.set(email, updated);
    return { ...updated };
  }
}

describe('T-ARC-12 validasi input seed admin', () => {
  it('menormalisasi email lowercase + trim dan menerima sandi valid', () => {
    assert.deepEqual(
      validateAdminSeedInput({
        email: '  Admin@Bridge.Local ',
        password: 'Rahasia123',
      }),
      { email: 'admin@bridge.local', password: 'Rahasia123' },
    );
  });

  it('menolak email tidak valid dan sandi lemah (FR-AUT-02)', () => {
    assert.throws(
      () => validateAdminSeedInput({ email: 'bukan-email', password: 'Rahasia123' }),
      AdminSeedValidationError,
    );
    assert.throws(
      () => validateAdminSeedInput({ email: 'admin@bridge.local', password: 'pendek1' }),
      AdminSeedValidationError,
    );
    assert.throws(
      () => validateAdminSeedInput({ email: 'admin@bridge.local', password: 'hanyahuruf' }),
      AdminSeedValidationError,
    );
    assert.throws(
      () => validateAdminSeedInput({ email: '', password: 'Rahasia123' }),
      AdminSeedValidationError,
    );
  });
});

describe('T-ARC-12 seed admin idempoten', () => {
  it('create → unchanged saat dijalankan ulang → updated saat sandi berubah (argon2id)', async () => {
    const repo = new InMemoryAdminSeedRepository();
    const now = new Date('2026-12-28T00:00:00.000Z');

    const first = await seedAdmin(
      repo,
      { email: 'Admin@Bridge.Local', password: 'Rahasia123' },
      { now: () => now },
    );
    assert.equal(first.action, 'created');
    assert.deepEqual(first.user, {
      id: 'user-1',
      email: 'admin@bridge.local',
      role: 'admin',
    });

    const createdUser = repo.users.get('admin@bridge.local');
    assert.ok(createdUser);
    assert.match(createdUser.passwordHash, /^\$argon2id\$/);
    assert.equal(await argon2Verify(createdUser.passwordHash, 'Rahasia123'), true);
    assert.equal(createdUser.passwordHash.includes('Rahasia123'), false);

    const second = await seedAdmin(repo, {
      email: 'admin@bridge.local',
      password: 'Rahasia123',
    });
    assert.equal(second.action, 'unchanged');
    assert.equal(repo.users.size, 1);
    assert.equal(repo.updateCalls, 0);
    assert.equal(repo.users.get('admin@bridge.local')?.passwordHash, createdUser.passwordHash);

    const third = await seedAdmin(repo, {
      email: 'admin@bridge.local',
      password: 'SandiBaru456',
    });
    assert.equal(third.action, 'updated');
    assert.equal(third.user.id, first.user.id);
    assert.equal(repo.users.size, 1);

    const updatedUser = repo.users.get('admin@bridge.local');
    assert.ok(updatedUser);
    assert.notEqual(updatedUser.passwordHash, createdUser.passwordHash);
    assert.equal(await argon2Verify(updatedUser.passwordHash, 'Rahasia123'), false);
    assert.equal(await argon2Verify(updatedUser.passwordHash, 'SandiBaru456'), true);
  });

  it('mengaktifkan kembali admin soft-deleted dan mempertahankan hash bila sandi sama', async () => {
    const repo = new InMemoryAdminSeedRepository();
    await seedAdmin(repo, { email: 'admin@bridge.local', password: 'Rahasia123' });
    const createdUser = repo.users.get('admin@bridge.local');
    assert.ok(createdUser);

    repo.users.set('admin@bridge.local', {
      ...createdUser,
      deletedAt: new Date('2026-12-01T00:00:00.000Z'),
    });

    const result = await seedAdmin(repo, {
      email: 'admin@bridge.local',
      password: 'Rahasia123',
    });
    assert.equal(result.action, 'updated');
    const restored = repo.users.get('admin@bridge.local');
    assert.ok(restored);
    assert.equal(restored.deletedAt, null);
    assert.equal(restored.passwordHash, createdUser.passwordHash);
  });

  it('menolak email yang sudah dipakai peran non-admin tanpa mengubah pengguna', async () => {
    const repo = new InMemoryAdminSeedRepository();
    const existing: StoredAdminSeedUser = {
      id: 'user-seeker',
      email: 'seeker@bridge.local',
      role: 'seeker',
      passwordHash: '$argon2id$hash-asli-seeker',
      deletedAt: null,
    };
    repo.users.set(existing.email, existing);

    await assert.rejects(
      () => seedAdmin(repo, { email: 'seeker@bridge.local', password: 'Rahasia123' }),
      AdminSeedConflictError,
    );
    assert.deepEqual(repo.users.get('seeker@bridge.local'), existing);
    assert.equal(repo.updateCalls, 0);
  });

  it('aman terhadap balapan seed (unique constraint P2002) dengan memuat ulang akun admin', async () => {
    const repo = new InMemoryAdminSeedRepository();
    repo.simulateRaceOnNextCreate = true;

    const result = await seedAdmin(repo, {
      email: 'admin@bridge.local',
      password: 'Rahasia123',
    });
    assert.equal(result.action, 'unchanged');
    assert.equal(repo.users.size, 1);
    assert.equal(repo.updateCalls, 0);
  });
});
