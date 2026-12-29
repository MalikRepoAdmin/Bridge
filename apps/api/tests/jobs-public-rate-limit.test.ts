import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig } from '@bridge/config';
import {
  DEFAULT_PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS,
  PUBLIC_JOBS_RATE_LIMIT_KEY_PREFIX,
  buildPublicJobsRateLimitKey,
} from '@bridge/core/jobs';
import {
  InMemoryPublicJobsRateLimiter,
  createInMemoryPublicJobsRateLimiter,
} from '../src/modules/jobs/in-memory-public-jobs-rate-limiter.js';
import { PUBLIC_JOBS_RATE_LIMIT_ERROR_MESSAGE } from '../src/http/middleware/public-jobs-rate-limit.js';
import { createJobsTestContext, type JobsTestContext } from './helpers/in-memory-jobs.js';

describe('T-LOW-06 rate limit endpoint lowongan publik (TRD-04 §5.7, NFR-SEC-05)', () => {
  let ctx: JobsTestContext;
  let currentMs: number;
  let limiter: InMemoryPublicJobsRateLimiter;

  beforeEach(() => {
    currentMs = Date.parse('2026-12-29T12:00:00.000Z');
    limiter = createInMemoryPublicJobsRateLimiter({
      maxRequests: 2,
      windowSeconds: 60,
      now: () => new Date(currentMs),
    });
    ctx = createJobsTestContext({ publicJobsRateLimiter: limiter });
  });

  it('konfigurasi env PUBLIC_JOBS_RATE_LIMIT_* memiliki default 60/60 dan mendukung override', () => {
    const defaults = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
    });
    expect(defaults.PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS).toBe(60);
    expect(defaults.PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS).toBe(60);
    expect(DEFAULT_PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS).toBe(60);
    expect(DEFAULT_PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS).toBe(60);

    const custom = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
      PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS: '10',
      PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS: '30',
    });
    expect(custom.PUBLIC_JOBS_RATE_LIMIT_MAX_REQUESTS).toBe(10);
    expect(custom.PUBLIC_JOBS_RATE_LIMIT_WINDOW_SECONDS).toBe(30);
  });

  it('membangun kunci Redis public_jobs_rl:{scope}:{ip} dan scope terpisah', () => {
    expect(PUBLIC_JOBS_RATE_LIMIT_KEY_PREFIX).toBe('public_jobs_rl');
    expect(buildPublicJobsRateLimitKey('search', ' 203.0.113.10 ')).toBe(
      'public_jobs_rl:search:203.0.113.10',
    );
    expect(buildPublicJobsRateLimitKey('detail', '')).toBe(
      'public_jobs_rl:detail:unknown',
    );
    expect(buildPublicJobsRateLimitKey('search', '203.0.113.10')).not.toBe(
      buildPublicJobsRateLimitKey('detail', '203.0.113.10'),
    );
  });

  it('2 permintaan diizinkan, ke-3 429 RATE_LIMITED dengan Retry-After & reset_at; detail scope terpisah', async () => {
    const ip = '203.0.113.55';
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const res = await request(ctx.app)
        .get('/api/v1/public/jobs')
        .set('X-Forwarded-For', ip)
        .set('X-Request-ID', `req-pub-rl-${attempt}`);
      expect(res.status).toBe(200);
      expect(res.body.meta.total).toBe(0);
    }

    const blocked = await request(ctx.app)
      .get('/api/v1/public/jobs')
      .set('X-Forwarded-For', ip)
      .set('X-Request-ID', 'req-pub-rl-3');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBe('60');
    expect(blocked.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      message: PUBLIC_JOBS_RATE_LIMIT_ERROR_MESSAGE,
      request_id: 'req-pub-rl-3',
    });
    expect(blocked.body.error.details[0]).toMatchObject({
      field: 'search',
      code: 'PUBLIC_JOBS_RATE_LIMITED',
    });
    expect(blocked.body.error.details[0].reset_at).toBe(
      new Date(currentMs + 60 * 1000).toISOString(),
    );

    // Scope detail tidak ikut terblokir.
    const detail = await request(ctx.app)
      .get(`/api/v1/public/jobs/${randomUUID()}`)
      .set('X-Forwarded-For', ip);
    expect(detail.status).not.toBe(429);
  });

  it('jendela in-memory berakhir setelah windowSeconds', async () => {
    const decision1 = await limiter.consume('search', '203.0.113.56');
    const decision2 = await limiter.consume('search', '203.0.113.56');
    expect(decision1.allowed).toBe(true);
    expect(decision2.allowed).toBe(true);
    const blocked = await limiter.consume('search', '203.0.113.56');
    expect(blocked.allowed).toBe(false);

    currentMs += 61 * 1000;
    const afterExpiry = await limiter.consume('search', '203.0.113.56');
    expect(afterExpiry.allowed).toBe(true);
    expect(afterExpiry.remaining).toBe(1);
  });
});
