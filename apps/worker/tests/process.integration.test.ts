import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const redisUrl = process.env.TEST_REDIS_URL;
const workerDir = fileURLToPath(new URL('..', import.meta.url));
const tsxBin = path.join(workerDir, 'node_modules', '.bin', 'tsx');

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Alamat port bebas tidak tersedia'));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForReady(
  child: ChildProcessWithoutNullStreams,
  baseUrl: string,
  getStderr: () => string,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Worker berhenti terlalu awal (exit=${child.exitCode}): ${getStderr()}`);
    }

    try {
      const res = await fetch(`${baseUrl}/health/ready`);
      if (res.status === 200) return;
    } catch {
      // server belum siap
    }

    await sleep(50);
  }

  throw new Error(`Worker tidak siap dalam ${timeoutMs} ms: ${getStderr()}`);
}

async function verifySignalShutdown(signal: NodeJS.Signals): Promise<void> {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const child = spawn(tsxBin, ['src/index.ts'], {
    cwd: workerDir,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      WORKER_PORT: String(port),
      WORKER_HOST: '127.0.0.1',
      LOG_LEVEL: 'info',
      APP_NAME: 'bridge-worker-proc',
      REDIS_URL: redisUrl,
      WORKER_CONCURRENCY: '1',
      MATCH_WORKER_CONCURRENCY: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer | string) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk: Buffer | string) => {
    stderr += chunk.toString();
  });

  try {
    await waitForReady(child, baseUrl, () => stderr);

    const live = await fetch(`${baseUrl}/health`);
    expect(live.status).toBe(200);

    const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error(`Timeout menunggu proses keluar. stdout=${stdout} stderr=${stderr}`));
        }, 8_000);

        child.once('close', (code, closeSignal) => {
          clearTimeout(timer);
          resolve({ code, signal: closeSignal });
        });
      },
    );

    const sent = child.kill(signal);
    expect(sent).toBe(true);

    const exit = await exitPromise;
    expect(exit.code).toBe(0);
    expect(exit.signal).toBeNull();

    const lines = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

    expect(lines.length).toBeGreaterThan(0);

    for (const line of lines) {
      expect(typeof line.timestamp).toBe('string');
      expect(Number.isNaN(Date.parse(String(line.timestamp)))).toBe(false);
      expect(typeof line.level).toBe('string');
      expect(line.service).toBe('bridge-worker-proc');
    }

    const events = lines.map((line) => line.event);
    expect(events).toEqual(
      expect.arrayContaining([
        'worker_starting',
        'worker_started',
        'worker_ready',
        'worker_shutdown_started',
        'worker_shutdown_completed',
        'worker_process_exit',
      ]),
    );

    expect(lines.find((line) => line.event === 'worker_shutdown_started')).toMatchObject({
      reason: signal,
      service: 'bridge-worker-proc',
    });
    expect(lines.find((line) => line.event === 'worker_shutdown_completed')).toMatchObject({
      reason: signal,
      service: 'bridge-worker-proc',
    });
    expect(lines.find((line) => line.event === 'worker_process_exit')).toMatchObject({
      reason: signal,
      exit_code: 0,
      service: 'bridge-worker-proc',
    });
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGKILL');
    }
  }
}

describe.skipIf(!redisUrl)('T-ARC-07 entrypoint apps/worker (proses nyata + sinyal)', () => {
  it('SIGTERM memicu graceful shutdown dan exit 0 dengan log JSON', async () => {
    expect(existsSync(tsxBin)).toBe(true);
    await verifySignalShutdown('SIGTERM');
  }, 20_000);

  it('SIGINT memicu graceful shutdown dan exit 0 dengan log JSON', async () => {
    expect(existsSync(tsxBin)).toBe(true);
    await verifySignalShutdown('SIGINT');
  }, 20_000);
});
