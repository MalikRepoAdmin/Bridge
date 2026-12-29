import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { CV_MIME_TYPES } from '@bridge/storage';
import { createInMemoryCvUploadRateLimiter } from '../src/modules/cv/in-memory-cv-rate-limiter.js';
import {
  createCvTestContext,
  seedCvEmployer,
  seedCvSeeker,
  type CvTestContext,
} from './helpers/in-memory-cv.js';

const PDF_MIME = CV_MIME_TYPES.pdf;
const DOCX_MIME = CV_MIME_TYPES.docx;
const PDF_BUFFER = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'latin1');
const DOCX_BUFFER = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('docx-content'),
]);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function postCv(
  ctx: CvTestContext,
  auth: { authedCookie: string; csrf: string },
  buffer: Buffer,
  filename: string,
  contentType: string,
) {
  return request(ctx.app)
    .post('/api/v1/cvs')
    .set('Cookie', auth.authedCookie)
    .set('X-CSRF-Token', auth.csrf)
    .attach('file', buffer, { filename, contentType });
}

describe('T-CV-02 API unggah CV multipart, validasi, storage privat, antrean parse_cv, signed URL', () => {
  let ctx: CvTestContext;

  beforeEach(() => {
    ctx = createCvTestContext();
  });

  it('menerima PDF valid → 202 {task_id, cv_id}, baris pending, file privat, task deterministik, GET /tasks & signed URL', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.seeker@example.com');
    const profile = ctx.profilesRepo.seekerProfiles.find(
      (item) => item.userId === seeker.user.id,
    );
    expect(profile).toBeTruthy();

    const res = await request(ctx.app)
      .post('/api/v1/cvs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .set('X-Request-ID', 'req-cv-upload-1')
      .attach('file', PDF_BUFFER, { filename: 'cv saya.pdf', contentType: PDF_MIME });

    expect(res.status).toBe(202);
    expect(Object.keys(res.body).sort()).toEqual(['cv_id', 'task_id']);
    expect(res.body.task_id).toMatch(UUID_PATTERN);
    expect(res.body.cv_id).toMatch(UUID_PATTERN);
    expect(res.body).not.toHaveProperty('file_url');
    expect(JSON.stringify(res.body)).not.toContain('cloudinary');

    const cvId = res.body.cv_id as string;
    const taskId = res.body.task_id as string;

    expect(ctx.cvRepo.cvs).toHaveLength(1);
    const row = ctx.cvRepo.cvs[0]!;
    expect(row).toMatchObject({
      id: cvId,
      seekerId: profile!.id,
      seekerUserId: seeker.user.id,
      source: 'upload',
      parseStatus: 'pending',
      parsedData: null,
      embeddingModelVersion: null,
      deletedAt: null,
    });
    expect(row.fileUrl).toMatch(
      new RegExp(`^cloudinary/raw/private/pdf/bridge/cvs/${cvId}/[0-9a-f]{32}$`),
    );

    expect(ctx.cvStorage.uploads).toHaveLength(1);
    expect(ctx.cvStorage.uploads[0]!.buffer.equals(PDF_BUFFER)).toBe(true);
    expect(ctx.cvStorage.uploads[0]!.meta).toMatchObject({
      cvId,
      originalName: 'cv saya.pdf',
      mimeType: PDF_MIME,
      extension: 'pdf',
    });
    expect(ctx.cvStorage.uploads[0]!.file.key).toBe(row.fileUrl);

    const uploadHash = sha256(PDF_BUFFER);
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
    expect(ctx.taskQueue.enqueued[0]).toMatchObject({
      name: 'parse_cv',
      payload: { cvId, fileKey: row.fileUrl, uploadHash },
      userId: seeker.user.id,
      role: 'seeker',
      requestId: 'req-cv-upload-1',
      idempotencyKey: `parse_cv_${cvId}_${uploadHash}`,
    });
    expect(taskId).not.toContain(':');

    // GET /tasks/{task_id} oleh pemilik tugas.
    const taskRes = await request(ctx.app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(taskRes.status).toBe(200);
    expect(taskRes.body).toMatchObject({
      task_id: taskId,
      status: 'pending',
      owner: { user_id: seeker.user.id, role: 'seeker' },
      error: null,
    });

    // Pengguna lain tidak boleh melihat status tugas.
    const otherSeeker = await seedCvSeeker(ctx, 'cv.other@example.com');
    const forbiddenTask = await request(ctx.app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Cookie', otherSeeker.auth.accessCookie);
    expect(forbiddenTask.status).toBe(403);

    // Signed URL untuk pemilik CV (berkas privat tidak pernah diekspos mentah).
    const fileRes = await request(ctx.app)
      .get(`/api/v1/cvs/${cvId}/file`)
      .set('Cookie', seeker.auth.accessCookie);
    expect(fileRes.status).toBe(200);
    expect(fileRes.body).toEqual({
      url: `https://signed.bridge.test/${encodeURIComponent(row.fileUrl!)}?ttl=300`,
      expires_at: '2026-12-29T12:05:00.000Z',
    });
    expect(ctx.cvStorage.signedRequests).toEqual([{ key: row.fileUrl, ttlSec: 300 }]);

    // Pengguna lain ditolak.
    const forbiddenFile = await request(ctx.app)
      .get(`/api/v1/cvs/${cvId}/file`)
      .set('Cookie', otherSeeker.auth.accessCookie);
    expect(forbiddenFile.status).toBe(403);

    // HR pelamar lowongan terkait boleh meminta signed URL; HR lain ditolak.
    const employer = await seedCvEmployer(ctx, 'cv.hr@example.com');
    const otherEmployer = await seedCvEmployer(ctx, 'cv.hr2@example.com');
    const employerForbidden = await request(ctx.app)
      .get(`/api/v1/cvs/${cvId}/file`)
      .set('Cookie', employer.auth.accessCookie);
    expect(employerForbidden.status).toBe(403);
    ctx.cvRepo.applications.push({ cvId, hrUserId: employer.user.id });
    const employerAllowed = await request(ctx.app)
      .get(`/api/v1/cvs/${cvId}/file`)
      .set('Cookie', employer.auth.accessCookie);
    expect(employerAllowed.status).toBe(200);
    expect(employerAllowed.body.url).toContain('https://signed.bridge.test/');
    const otherEmployerRes = await request(ctx.app)
      .get(`/api/v1/cvs/${cvId}/file`)
      .set('Cookie', otherEmployer.auth.accessCookie);
    expect(otherEmployerRes.status).toBe(403);
  });

  it('menerima DOCX valid', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.docx@example.com');
    const res = await postCv(ctx, seeker.auth, DOCX_BUFFER, 'riwayat.docx', DOCX_MIME);
    expect(res.status).toBe(202);
    expect(ctx.cvStorage.uploads[0]!.meta.extension).toBe('docx');
    expect(ctx.cvRepo.cvs[0]).toMatchObject({
      source: 'upload',
      parseStatus: 'pending',
    });
    expect(ctx.taskQueue.enqueued[0]!.name).toBe('parse_cv');
    expect(ctx.taskQueue.enqueued[0]!.payload).toMatchObject({
      cvId: res.body.cv_id,
      uploadHash: sha256(DOCX_BUFFER),
    });
  });

  it('menolak ekstensi/MIME tidak didukung → 415, magic bytes/berkas kosong → 422 tanpa membuat baris', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.invalid@example.com');

    const unsupportedExt = await postCv(
      ctx,
      seeker.auth,
      Buffer.from('catatan'),
      'cv.txt',
      'text/plain',
    );
    expect(unsupportedExt.status).toBe(415);
    expect(unsupportedExt.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(unsupportedExt.body.error.details[0]).toMatchObject({
      field: 'file',
      code: 'unsupported_extension',
    });

    const unsupportedMime = await postCv(ctx, seeker.auth, PDF_BUFFER, 'cv.pdf', 'image/png');
    expect(unsupportedMime.status).toBe(415);
    expect(unsupportedMime.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(unsupportedMime.body.error.details[0]).toMatchObject({
      field: 'file',
      code: 'unsupported_mime',
    });

    const badMagicPdf = await postCv(
      ctx,
      seeker.auth,
      Buffer.from('bukan pdf sama sekali'),
      'cv.pdf',
      PDF_MIME,
    );
    expect(badMagicPdf.status).toBe(422);
    expect(badMagicPdf.body.error.code).toBe('VALIDATION_ERROR');
    expect(badMagicPdf.body.error.details[0]).toMatchObject({
      field: 'file',
      code: 'invalid_magic_bytes',
    });

    const badMagicDocx = await postCv(ctx, seeker.auth, PDF_BUFFER, 'cv.docx', DOCX_MIME);
    expect(badMagicDocx.status).toBe(422);
    expect(badMagicDocx.body.error.code).toBe('VALIDATION_ERROR');

    const emptyFile = await postCv(ctx, seeker.auth, Buffer.alloc(0), 'cv.pdf', PDF_MIME);
    expect(emptyFile.status).toBe(422);
    expect(emptyFile.body.error.code).toBe('VALIDATION_ERROR');

    const noFile = await request(ctx.app)
      .post('/api/v1/cvs')
      .set('Cookie', seeker.auth.authedCookie)
      .set('X-CSRF-Token', seeker.auth.csrf)
      .send({});
    expect(noFile.status).toBe(422);
    expect(noFile.body.error.code).toBe('VALIDATION_ERROR');
    expect(noFile.body.error.details[0]).toMatchObject({ field: 'file', code: 'required' });

    expect(ctx.cvRepo.cvs).toHaveLength(0);
    expect(ctx.cvStorage.uploads).toHaveLength(0);
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
  });

  it('menolak berkas >5 MB → 413 PAYLOAD_TOO_LARGE tanpa menyimpan baris/berkas', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.large@example.com');
    const oversized = Buffer.concat([
      Buffer.from('%PDF-1.7\n', 'latin1'),
      Buffer.alloc(5 * 1024 * 1024, 0x20),
    ]);
    expect(oversized.length).toBeGreaterThan(5 * 1024 * 1024);

    const res = await postCv(ctx, seeker.auth, oversized, 'besar.pdf', PDF_MIME);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(res.body.error.details[0]).toMatchObject({ field: 'file', code: 'too_large' });
    expect(ctx.cvRepo.cvs).toHaveLength(0);
    expect(ctx.cvStorage.uploads).toHaveLength(0);
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
  });

  it('menegakkan autentikasi, role seeker, CSRF, dan validasi UUID', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.auth@example.com');
    const employer = await seedCvEmployer(ctx, 'cv.employer@example.com');

    const noAuth = await request(ctx.app)
      .post('/api/v1/cvs')
      .set('Cookie', 'bridge_csrf=csrf-uji')
      .set('X-CSRF-Token', 'csrf-uji')
      .attach('file', PDF_BUFFER, { filename: 'cv.pdf', contentType: PDF_MIME });
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.error.code).toBe('UNAUTHORIZED');

    const noCsrf = await request(ctx.app)
      .post('/api/v1/cvs')
      .set('Cookie', seeker.auth.accessCookie)
      .attach('file', PDF_BUFFER, { filename: 'cv.pdf', contentType: PDF_MIME });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('FORBIDDEN');

    const employerUpload = await postCv(
      ctx,
      employer.auth,
      PDF_BUFFER,
      'cv.pdf',
      PDF_MIME,
    );
    expect(employerUpload.status).toBe(403);
    expect(employerUpload.body.error.code).toBe('FORBIDDEN');

    const invalidId = await request(ctx.app)
      .get('/api/v1/cvs/bukan-uuid/file')
      .set('Cookie', seeker.auth.accessCookie);
    expect(invalidId.status).toBe(422);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const missingCv = await request(ctx.app)
      .get('/api/v1/cvs/00000000-0000-4000-8000-000000000000/file')
      .set('Cookie', seeker.auth.accessCookie);
    expect(missingCv.status).toBe(404);
    expect(missingCv.body.error.code).toBe('NOT_FOUND');
  });

  it('storage gagal → 503, baris dibersihkan, tidak enqueue parse_cv', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.storage.fail@example.com');
    ctx.cvStorage.failUpload = true;

    const res = await postCv(ctx, seeker.auth, PDF_BUFFER, 'cv.pdf', PDF_MIME);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.details[0]).toMatchObject({
      field: 'file',
      code: 'storage_unavailable',
    });
    expect(ctx.cvRepo.cvs).toHaveLength(0);
    expect(ctx.cvStorage.uploads).toHaveLength(0);
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
  });

  it('antrean gagal → 503, berkas dan baris dibersihkan', async () => {
    const seeker = await seedCvSeeker(ctx, 'cv.queue.fail@example.com');
    ctx.taskQueue.failNext = true;

    const res = await postCv(ctx, seeker.auth, PDF_BUFFER, 'cv.pdf', PDF_MIME);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.details[0]).toMatchObject({
      field: 'task',
      code: 'queue_unavailable',
    });
    expect(ctx.cvRepo.cvs).toHaveLength(0);
    expect(ctx.cvStorage.uploads).toHaveLength(1);
    expect(ctx.cvStorage.deleted).toEqual([ctx.cvStorage.uploads[0]!.file.key]);
    expect(ctx.taskQueue.enqueued).toHaveLength(0);
  });

  it('rate limit unggah per pengguna → 429 RATE_LIMITED dengan Retry-After dan reset_at', async () => {
    const fixedNow = new Date('2026-12-29T12:00:00.000Z');
    ctx = createCvTestContext({
      uploadRateLimiter: createInMemoryCvUploadRateLimiter({
        maxRequests: 1,
        windowSeconds: 60,
        now: () => fixedNow,
      }),
    });
    const seeker = await seedCvSeeker(ctx, 'cv.ratelimit@example.com');

    const first = await postCv(ctx, seeker.auth, PDF_BUFFER, 'cv.pdf', PDF_MIME);
    expect(first.status).toBe(202);

    const second = await postCv(ctx, seeker.auth, PDF_BUFFER, 'cv.pdf', PDF_MIME);
    expect(second.status).toBe(429);
    expect(second.headers['retry-after']).toBe('60');
    expect(second.body.error.code).toBe('RATE_LIMITED');
    expect(second.body.error.details[0]).toMatchObject({
      field: 'upload',
      code: 'CV_UPLOAD_RATE_LIMITED',
      reset_at: '2026-12-29T12:01:00.000Z',
    });
    expect(ctx.cvRepo.cvs).toHaveLength(1);
    expect(ctx.cvStorage.uploads).toHaveLength(1);
    expect(ctx.taskQueue.enqueued).toHaveLength(1);
  });
});
