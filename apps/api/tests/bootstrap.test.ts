import { describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import { z } from 'zod';
import { loadConfig } from '@bridge/config';
import { AppError } from '@bridge/shared';
import { createApp } from '../src/app.js';
import { requestIdMiddleware } from '../src/http/middleware/request-id.js';
import { validate } from '../src/http/middleware/validate.js';
import { notFoundHandler } from '../src/http/middleware/not-found.js';
import { errorHandler } from '../src/http/middleware/error-handler.js';

const testEnv = loadConfig({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGINS: 'http://localhost:5173',
  LOG_LEVEL: 'silent',
  APP_NAME: 'bridge-api',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
  JWT_SECRET: 'test-secret-yang-panjangnya-minimal-32-karakter',
});

const app = createApp(testEnv);

function createValidationApp() {
  const mini = express();
  mini.use(requestIdMiddleware);
  mini.use(express.json());
  mini.post(
    '/echo',
    validate({ body: z.object({ name: z.string().min(1) }) }),
    (req, res) => {
      res.status(200).json({ validated: req.validated });
    },
  );
  mini.get('/conflict', () => {
    throw AppError.conflict('Data sudah ada');
  });
  mini.use(notFoundHandler);
  mini.use(errorHandler);
  return mini;
}

describe('T-ARC-03 bootstrap API', () => {
  it('GET /health → 200 dan meneruskan X-Request-ID', async () => {
    const res = await request(app).get('/health').set('X-Request-ID', 'req-test-1');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('req-test-1');
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('bridge-api');
    expect(res.body.request_id).toBe('req-test-1');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('membuat X-Request-ID otomatis bila tidak dikirim', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);
    expect(res.body.request_id).toBe(res.headers['x-request-id']);
  });

  it('menolak/mengganti X-Request-ID yang tidak aman', async () => {
    const res = await request(app).get('/health').set('X-Request-ID', 'bad id <script>');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).not.toBe('bad id <script>');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('route tidak ada → 404 dengan format galat seragam', async () => {
    const res = await request(app).get('/tidak-ada').set('X-Request-ID', 'req-404');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Endpoint tidak ditemukan: GET /tidak-ada',
        details: [],
        request_id: 'req-404',
      },
    });
    expect(res.headers['x-request-id']).toBe('req-404');
  });

  it('memasang header helmet dan menyembunyikan x-powered-by', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('CORS mengizinkan origin yang terdaftar dan menolak origin lain', async () => {
    const allowed = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app)
      .get('/health')
      .set('Origin', 'http://evil.example');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
  });

  it('body JSON tidak valid → 400 VALIDATION_ERROR dengan format seragam', async () => {
    const res = await request(app)
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{"bad"');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.request_id).toBe(res.headers['x-request-id']);
  });

  it('middleware validate: lolos untuk input valid, 422 untuk input tidak valid', async () => {
    const mini = createValidationApp();

    const ok = await request(mini).post('/echo').send({ name: 'Budi' });
    expect(ok.status).toBe(200);
    expect(ok.body.validated).toEqual({ body: { name: 'Budi' } });

    const bad = await request(mini).post('/echo').set('X-Request-ID', 'req-val').send({ name: '' });
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    expect(bad.body.error.details[0]).toMatchObject({ field: 'body.name' });
    expect(bad.body.error.request_id).toBe('req-val');
  });

  it('error handler memetakan AppError ke status dan kode yang benar', async () => {
    const mini = createValidationApp();

    const res = await request(mini).get('/conflict');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'CONFLICT',
      message: 'Data sudah ada',
      details: [],
    });
  });
});
