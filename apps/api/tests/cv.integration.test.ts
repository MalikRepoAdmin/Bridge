import { createHash, randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import { createCvService } from '@bridge/core/cv';
import { createApp } from '../src/app.js';
import { createPrismaCvRepository } from '../src/modules/cv/prisma-repository.js';
import { ACCESS_COOKIE, CSRF_COOKIE } from '../src/modules/auth/cookies.js';
import { InMemoryLoginRateLimiter } from './helpers/in-memory-rate-limiter.js';
import { createRecordingNotificationPort } from './helpers/in-memory-notifications.js';
import {
  InMemoryCvStorage,
  InMemoryCvTaskQueue,
} from './helpers/in-memory-cv.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const PDF_MIME = 'application/pdf';
const PDF_BUFFER = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'latin1');

function cookieValue(setCookie: string): string {
  const [pair] = setCookie.split(';');
  return pair.slice(pair.indexOf('=') + 1);
}

function findCookie(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) throw new Error(`Cookie ${name} tidak ditemukan`);
  return cookieValue(found);
}

describe.skipIf(!databaseUrl)('T-CV-02 integrasi unggah CV PostgreSQL', () => {
  const suffix = randomUUID().slice(0, 8);
  const email = `cv.int.seeker.${suffix}@example.com`;
  const password = 'Rahasia123';
  let prisma: DatabaseClient | undefined;

  afterAll(async () => {
    if (!databaseUrl) return;
    prisma ??= createDatabaseClient({ connectionString: databaseUrl });
    await prisma.user.deleteMany({ where: { email } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it('POST /cvs menyimpan baris cvs pending + key privat di DB, enqueue parse_cv, GET /tasks dan signed URL', async () => {
    if (!databaseUrl) return;

    prisma = createDatabaseClient({ connectionString: databaseUrl });
    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      FRONTEND_URL: 'https://app.bridge.id',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: databaseUrl,
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const taskQueue = new InMemoryCvTaskQueue();
    const cvStorage = new InMemoryCvStorage();
    const cvService = createCvService(createPrismaCvRepository(() => prisma!), {
      storage: cvStorage,
      taskQueue,
      signedUrlTtlSeconds: 300,
    });
    const app = createApp(env, {
      loginRateLimiter: new InMemoryLoginRateLimiter(),
      notificationService: createRecordingNotificationPort(),
      taskQueue,
      cvService,
      cvStorage,
    });

    const registered = await request(app).post('/api/v1/auth/register').send({
      email,
      password,
      role: 'seeker',
      consent: true,
    });
    expect(registered.status).toBe(201);
    const userId = registered.body.user.id as string;

    const login = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    const rawSetCookies = login.headers['set-cookie'];
    const setCookies = Array.isArray(rawSetCookies)
      ? rawSetCookies
      : rawSetCookies
        ? [rawSetCookies]
        : [];
    const access = findCookie(setCookies, ACCESS_COOKIE);
    const csrf = findCookie(setCookies, CSRF_COOKIE);
    const authedCookie = `${ACCESS_COOKIE}=${access}; ${CSRF_COOKIE}=${csrf}`;

    const upload = await request(app)
      .post('/api/v1/cvs')
      .set('Cookie', authedCookie)
      .set('X-CSRF-Token', csrf)
      .set('X-Request-ID', `req-cv-int-${suffix}`)
      .attach('file', PDF_BUFFER, { filename: 'cv-integrasi.pdf', contentType: PDF_MIME });
    expect(upload.status).toBe(202);
    expect(Object.keys(upload.body).sort()).toEqual(['cv_id', 'task_id']);
    const cvId = upload.body.cv_id as string;
    const taskId = upload.body.task_id as string;

    const seekerProfile = await prisma.seekerProfile.findUniqueOrThrow({
      where: { userId },
    });
    const dbCv = await prisma.cv.findUniqueOrThrow({ where: { id: cvId } });
    expect(dbCv).toMatchObject({
      seekerId: seekerProfile.id,
      source: 'upload',
      parseStatus: 'pending',
      parsedData: null,
      embeddingModelVersion: null,
      deletedAt: null,
    });
    expect(dbCv.fileUrl).toBe(cvStorage.uploads[0]!.file.key);
    expect(dbCv.fileUrl).toMatch(
      new RegExp(`^cloudinary/raw/private/pdf/bridge/cvs/${cvId}/[0-9a-f]{32}$`),
    );
    expect(cvStorage.uploads[0]!.buffer.equals(PDF_BUFFER)).toBe(true);

    const uploadHash = createHash('sha256').update(PDF_BUFFER).digest('hex');
    expect(taskQueue.enqueued).toHaveLength(1);
    expect(taskQueue.enqueued[0]).toMatchObject({
      name: 'parse_cv',
      payload: { cvId, fileKey: dbCv.fileUrl, uploadHash },
      userId,
      role: 'seeker',
      requestId: `req-cv-int-${suffix}`,
      idempotencyKey: `parse_cv_${cvId}_${uploadHash}`,
    });

    const task = await request(app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Cookie', `${ACCESS_COOKIE}=${access}`);
    expect(task.status).toBe(200);
    expect(task.body).toMatchObject({
      task_id: taskId,
      status: 'pending',
      owner: { user_id: userId, role: 'seeker' },
    });

    const file = await request(app)
      .get(`/api/v1/cvs/${cvId}/file`)
      .set('Cookie', `${ACCESS_COOKIE}=${access}`);
    expect(file.status).toBe(200);
    expect(file.body.url).toBe(
      `https://signed.bridge.test/${encodeURIComponent(dbCv.fileUrl!)}?ttl=300`,
    );
    expect(typeof file.body.expires_at).toBe('string');

    // Validasi magic bytes tetap 422 dan tidak menambah baris di DB.
    const invalid = await request(app)
      .post('/api/v1/cvs')
      .set('Cookie', authedCookie)
      .set('X-CSRF-Token', csrf)
      .attach('file', Buffer.from('bukan-pdf'), {
        filename: 'palsu.pdf',
        contentType: PDF_MIME,
      });
    expect(invalid.status).toBe(422);
    const cvCount = await prisma.cv.count({ where: { seekerId: seekerProfile.id } });
    expect(cvCount).toBe(1);
  });
});
