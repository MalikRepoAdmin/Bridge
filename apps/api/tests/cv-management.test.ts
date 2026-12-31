import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { CvExtractionData } from '@bridge/core/cv';
import {
  createCvTestContext,
  seedCvEmployer,
  seedCvSeeker,
  type CvTestContext,
} from './helpers/in-memory-cv.js';

const PARSED: CvExtractionData = {
  education: [
    {
      institution: 'Universitas Contoh',
      degree: 's1',
      major: 'Informatika',
      start_date: '2018-09-01',
      end_date: '2022-08-01',
    },
  ],
  experience: [],
  skills: [{ name: 'TypeScript', level: 3, years: 2 }],
  certifications: [],
};

async function seedCv(
  ctx: CvTestContext,
  userId: string,
  options: {
    source?: 'upload' | 'builder';
    parseStatus?: 'pending' | 'processing' | 'success' | 'failed';
    createdAt?: Date;
    fileUrl?: string | null;
    parsedData?: unknown;
    deletedAt?: Date;
  } = {},
) {
  const seekerId = await ctx.cvRepo.ensureSeekerProfileId(userId);
  const cv = await ctx.cvRepo.createCv({
    seekerId,
    source: options.source ?? 'upload',
    parseStatus: options.parseStatus ?? 'success',
    createdAt: options.createdAt ?? ctx.clock,
  });
  if (options.parsedData !== undefined) {
    await ctx.cvRepo.saveParsedData(cv.id, options.parsedData);
  }
  if (options.fileUrl) {
    await ctx.cvRepo.updateFileUrl(cv.id, options.fileUrl);
  }
  if (options.deletedAt) {
    await ctx.cvRepo.softDeleteCv(cv.id, options.deletedAt);
  }
  return (await ctx.cvRepo.findCvById(cv.id))!;
}

describe('T-CV-07 manajemen banyak CV, hapus soft/hard, akses file HR', () => {
  let ctx: CvTestContext;

  beforeEach(() => {
    ctx = createCvTestContext();
  });

  it('GET /cvs menampilkan daftar CV milik sendiri, paginasi, tanpa soft-deleted & tanpa file_url', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.list@example.com');
    const other = await seedCvSeeker(ctx, 'cv.list.other@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.list.hr@example.com');

    const oldest = await seedCv(ctx, seeker.user.id, {
      createdAt: new Date('2026-12-27T00:00:00.000Z'),
      parsedData: PARSED,
      fileUrl: 'cloudinary/raw/private/pdf/bridge/cvs/a/random',
    });
    const middle = await seedCv(ctx, seeker.user.id, {
      source: 'builder',
      parseStatus: 'pending',
      createdAt: new Date('2026-12-28T00:00:00.000Z'),
      parsedData: null,
    });
    const newest = await seedCv(ctx, seeker.user.id, {
      createdAt: new Date('2026-12-29T00:00:00.000Z'),
      parsedData: PARSED,
    });
    await seedCv(ctx, seeker.user.id, {
      createdAt: new Date('2026-12-29T01:00:00.000Z'),
      deletedAt: ctx.clock,
      fileUrl: 'cloudinary/raw/private/pdf/bridge/cvs/deleted/random',
    });
    await seedCv(ctx, other.user.id, { createdAt: ctx.clock });

    const res = await request(ctx.app)
      .get('/api/v1/cvs')
      .set('Cookie', seeker.auth.accessCookie);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 3 });
    expect(res.body.data.map((item: { id: string }) => item.id)).toEqual([
      newest.id,
      middle.id,
      oldest.id,
    ]);
    for (const item of res.body.data as Array<Record<string, unknown>>) {
      expect(item).not.toHaveProperty('file_url');
      expect(Object.keys(item).sort()).toEqual([
        'created_at',
        'deleted_at',
        'embedding_model_version',
        'id',
        'parse_status',
        'parsed_data',
        'seeker_id',
        'source',
      ]);
    }

    const page2 = await request(ctx.app)
      .get('/api/v1/cvs?page=2&limit=2')
      .set('Cookie', seeker.auth.accessCookie);
    expect(page2.status).toBe(200);
    expect(page2.body.meta).toEqual({ page: 2, limit: 2, total: 3 });
    expect(page2.body.data.map((item: { id: string }) => item.id)).toEqual([oldest.id]);

    const invalidQuery = await request(ctx.app)
      .get('/api/v1/cvs?page=0&limit=500')
      .set('Cookie', seeker.auth.accessCookie);
    expect(invalidQuery.status).toBe(422);

    const employerRes = await request(ctx.app)
      .get('/api/v1/cvs')
      .set('Cookie', employer.auth.accessCookie);
    expect(employerRes.status).toBe(403);

    const noAuth = await request(ctx.app).get('/api/v1/cvs');
    expect(noAuth.status).toBe(401);
  });

  it('GET /cvs/{id} hanya untuk pemilik; metadata tidak membocorkan file_url', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.detail@example.com');
    const other = await seedCvSeeker(ctx, 'cv.detail.other@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.detail.hr@example.com');
    const cv = await seedCv(ctx, seeker.user.id, {
      parsedData: PARSED,
      fileUrl: 'cloudinary/raw/private/pdf/bridge/cvs/detail/random',
    });
    const deleted = await seedCv(ctx, seeker.user.id, { deletedAt: ctx.clock });

    const res = await request(ctx.app)
      .get(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: cv.id,
      seeker_id: cv.seekerId,
      source: 'upload',
      parse_status: 'success',
      parsed_data: PARSED,
      embedding_model_version: null,
      deleted_at: null,
    });
    expect(res.body).not.toHaveProperty('file_url');
    expect(JSON.stringify(res.body)).not.toContain('cloudinary');

    expect(
      (
        await request(ctx.app)
          .get(`/api/v1/cvs/${cv.id}`)
          .set('Cookie', other.auth.accessCookie)
      ).status,
    ).toBe(403);

    expect(
      (
        await request(ctx.app)
          .get(`/api/v1/cvs/${cv.id}`)
          .set('Cookie', employer.auth.accessCookie)
      ).status,
    ).toBe(403);

    expect(
      (
        await request(ctx.app)
          .get(`/api/v1/cvs/${deleted.id}`)
          .set('Cookie', seeker.auth.accessCookie)
      ).status,
    ).toBe(404);

    expect(
      (
        await request(ctx.app)
          .get('/api/v1/cvs/00000000-0000-4000-8000-000000000000')
          .set('Cookie', seeker.auth.accessCookie)
      ).status,
    ).toBe(404);

    expect(
      (
        await request(ctx.app)
          .get('/api/v1/cvs/bukan-uuid')
          .set('Cookie', seeker.auth.accessCookie)
      ).status,
    ).toBe(422);
  });

  it('DELETE /cvs/{id} menghapus permanen baris + berkas bila belum dipakai lamaran', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.delete.hard@example.com');
    const fileKey = 'cloudinary/raw/private/pdf/bridge/cvs/hard/random';
    ctx.cvStorage.files.set(fileKey, Buffer.from('%PDF-1.4\n%%EOF', 'latin1'));
    const cv = await seedCv(ctx, seeker.user.id, {
      parsedData: PARSED,
      fileUrl: fileKey,
    });
    const builderCv = await seedCv(ctx, seeker.user.id, {
      source: 'builder',
      parsedData: PARSED,
      fileUrl: null,
    });

    const res = await request(ctx.app)
      .delete(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(res.status).toBe(204);
    expect(await ctx.cvRepo.findCvById(cv.id)).toBeNull();
    expect(ctx.cvStorage.deleted).toEqual([fileKey]);

    const builderRes = await request(ctx.app)
      .delete(`/api/v1/cvs/${builderCv.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(builderRes.status).toBe(204);
    expect(await ctx.cvRepo.findCvById(builderCv.id)).toBeNull();
    expect(ctx.cvStorage.deleted).toEqual([fileKey]);
  });

  it('DELETE /cvs/{id} melakukan soft delete bila CV dipakai lamaran dan tetap dapat diakses HR pelamar (O-18)', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.delete.soft@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.delete.hr@example.com');
    const fileKey = 'cloudinary/raw/private/pdf/bridge/cvs/soft/random';
    ctx.cvStorage.files.set(fileKey, Buffer.from('%PDF-1.4\n%%EOF', 'latin1'));
    const cv = await seedCv(ctx, seeker.user.id, {
      parsedData: PARSED,
      fileUrl: fileKey,
    });
    ctx.cvRepo.applications.push({ cvId: cv.id, hrUserId: employer.user.id });

    const res = await request(ctx.app)
      .delete(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(res.status).toBe(204);

    const row = await ctx.cvRepo.findCvById(cv.id);
    expect(row).not.toBeNull();
    expect(row?.deletedAt).toEqual(ctx.clock);
    expect(ctx.cvStorage.deleted).toEqual([]);

    const list = await request(ctx.app)
      .get('/api/v1/cvs')
      .set('Cookie', seeker.auth.accessCookie);
    expect(list.body.data).toHaveLength(0);
    expect(list.body.meta.total).toBe(0);

    const detail = await request(ctx.app)
      .get(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(detail.status).toBe(404);

    const review = await request(ctx.app)
      .get(`/api/v1/cvs/${cv.id}/review`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(review.status).toBe(404);

    // Berkas soft-deleted tetap dapat diakses HR pelamar.
    const hrFile = await request(ctx.app)
      .get(`/api/v1/cvs/${cv.id}/file`)
      .set('Cookie', employer.auth.accessCookie);
    expect(hrFile.status).toBe(200);
    expect(hrFile.body.url).toContain(encodeURIComponent(fileKey));
  });

  it('DELETE menolak pengguna lain, tanpa CSRF/UUID valid, dan mengembalikan 404 untuk baris yang sudah dihapus', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.delete.auth@example.com');
    const other = await seedCvSeeker(ctx, 'cv.delete.other@example.com');
    const cv = await seedCv(ctx, seeker.user.id, { fileUrl: null });
    const deleted = await seedCv(ctx, seeker.user.id, { deletedAt: ctx.clock });

    const otherRes = await request(ctx.app)
      .delete(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', other.auth.authedCookie)
      .set('X-CSRF-Token', other.auth.csrf);
    expect(otherRes.status).toBe(403);

    const noCsrf = await request(ctx.app)
      .delete(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(noCsrf.status).toBe(403);

    const invalidId = await request(ctx.app)
      .delete('/api/v1/cvs/bukan-uuid')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(invalidId.status).toBe(422);

    const already = await request(ctx.app)
      .delete(`/api/v1/cvs/${deleted.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(already.status).toBe(404);
  });

  it('kegagalan storage saat hard delete → 503 dan baris tidak terhapus', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.delete.storagefail@example.com');
    const fileKey = 'cloudinary/raw/private/pdf/bridge/cvs/fail/random';
    ctx.cvStorage.files.set(fileKey, Buffer.from('%PDF-1.4\n%%EOF', 'latin1'));
    const cv = await seedCv(ctx, seeker.user.id, {
      parsedData: PARSED,
      fileUrl: fileKey,
    });
    ctx.cvStorage.failDelete = true;

    const res = await request(ctx.app)
      .delete(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.details[0]).toMatchObject({
      field: 'file',
      code: 'storage_unavailable',
    });
    expect(await ctx.cvRepo.findCvById(cv.id)).not.toBeNull();

    ctx.cvStorage.failDelete = false;
    const retry = await request(ctx.app)
      .delete(`/api/v1/cvs/${cv.id}`)
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf);
    expect(retry.status).toBe(204);
    expect(await ctx.cvRepo.findCvById(cv.id)).toBeNull();
  });
});
