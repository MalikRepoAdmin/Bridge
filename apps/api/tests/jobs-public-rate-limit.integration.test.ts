import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { Redis } from 'ioredis';
import { loadConfig } from '@bridge/config';
import {
  buildPublicJobsRateLimitKey,
  createJobsService,
} from '@bridge/core/jobs';
import { createAuditService } from '@bridge/core/audit';
import { createApp } from '../src/app.js';
import {
  createRedisPublicJobsRateLimiter,
  type RedisPublicJobsRateLimiter,
} from '../src/modules/jobs/redis-public-jobs-rate-limiter.js';
import { InMemoryJobsRepository } from './helpers/in-memory-jobs.js';
import { InMemoryAuditRepository } from './helpers/in-memory-profiles.js';

const redisUrl = process.env.TEST_REDIS_URL;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cleanPublicJobsRateLimitKeys(raw: Redis): Promise<void> {
  const keys = await raw.keys('public_jobs_rl:*');
  if (keys.length > 0) {
    await raw.del(...keys);
  }
}

describe.skipIf(!redisUrl)('T-LOW-06 integrasi Redis rate limit endpoint lowongan publik', () => {
  const url = redisUrl ?? '';
  let raw: Redis;
  let limiter: RedisPublicJobsRateLimiter;

  beforeAll(async () => {
    raw = new Redis(url, { maxRetriesPerRequest: 1 });
    await cleanPublicJobsRateLimitKeys(raw);
    limiter = createRedisPublicJobsRateLimiter({
      redisUrl: url,
      maxRequests: 2,
      windowSeconds: 1,
    });
  });

  afterAll(async () => {
    if (raw) {
      await cleanPublicJobsRateLimitKeys(raw).catch(() => undefined);
      await raw.quit().catch(() => raw.disconnect());
    }
    if (limiter) {
      await limiter.close();
    }
  });

  it('2 permintaan diizinkan, ke-3 429; kunci public_jobs_rl:search:{ip} TTL 1 dan scope detail terpisah', async () => {
    await cleanPublicJobsRateLimitKeys(raw);
    const env = loadConfig({
      NODE_ENV: 'test',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      APP_NAME: 'bridge-api',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/bridge',
      JWT_SECRET: 'integration-secret-yang-panjangnya-minimal-32-karakter',
    });
    const jobsRepo = new InMemoryJobsRepository();
    const jobsService = createJobsService(jobsRepo, {
      audit: createAuditService(new InMemoryAuditRepository()),
    });
    const app = createApp(env, {
      jobsService,
      publicJobsRateLimiter: limiter,
    });

    try {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        const res = await request(app)
          .get('/api/v1/public/jobs')
          .set('X-Request-ID', `req-redis-pub-${attempt}`);
        expect(res.status).toBe(200);
      }

      const blocked = await request(app)
        .get('/api/v1/public/jobs')
        .set('X-Request-ID', 'req-redis-pub-3');
      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBe('1');
      expect(blocked.body.error).toMatchObject({
        code: 'RATE_LIMITED',
        request_id: 'req-redis-pub-3',
      });
      expect(blocked.body.error.details[0]).toMatchObject({
        field: 'search',
        code: 'PUBLIC_JOBS_RATE_LIMITED',
      });

      const searchKeys = await raw.keys('public_jobs_rl:search:*');
      expect(searchKeys.length).toBeGreaterThan(0);
      const searchKey = searchKeys[0];
      expect(await raw.get(searchKey)).toBe('3');
      const ttl = await raw.ttl(searchKey);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(1);

      // Scope detail memakai kunci terpisah.
      const detailKey = buildPublicJobsRateLimitKey('detail', '127.0.0.1');
      expect(await raw.exists(detailKey)).toBe(0);
      await request(app)
        .get('/api/v1/public/jobs/00000000-0000-4000-8000-000000000000')
        .expect(404);

      await sleep(1_100);
      const afterExpiry = await request(app).get('/api/v1/public/jobs');
      expect(afterExpiry.status).toBe(200);
    } finally {
      await cleanPublicJobsRateLimitKeys(raw);
    }
  }, 15_000);
});
