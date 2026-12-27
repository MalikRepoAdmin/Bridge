import { randomUUID } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Logger } from 'pino';
import { buildErrorResponse, type MetricsRegistry } from '@bridge/shared';
import { errorLogFields } from './logger.js';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

export type WorkerRuntimeState = 'idle' | 'starting' | 'running' | 'stopping' | 'stopped';

export interface WorkerHealthSnapshot {
  state: WorkerRuntimeState;
  redisReady: boolean;
  shuttingDown: boolean;
  concurrency: number;
  queue: string;
}

export interface HealthServerOptions {
  serviceName: string;
  logger: Logger;
  getSnapshot: () => WorkerHealthSnapshot;
  /** Registry metrik untuk endpoint `GET /metrics` (NFR-OBS-02). */
  metricsRegistry?: MetricsRegistry;
  startedAt?: number;
}

export interface HealthServerListenInfo {
  host: string;
  port: number;
  baseUrl: string;
}

export interface HealthServerHandle {
  readonly server: Server;
  start(port: number, host?: string): Promise<HealthServerListenInfo>;
  close(): Promise<void>;
}

function resolveRequestId(req: IncomingMessage): string {
  const header = req.headers['x-request-id'];
  const candidate = Array.isArray(header) ? header[0] : header;

  if (candidate && SAFE_REQUEST_ID.test(candidate)) {
    return candidate;
  }

  return randomUUID();
}

function resolveBaseHost(host: string): string {
  if (host === '0.0.0.0' || host === '::') {
    return '127.0.0.1';
  }
  return host.includes(':') ? `[${host}]` : host;
}

/**
 * Server HTTP ringan untuk liveness/readiness `apps/worker` (TRD-00 §9):
 * - `GET /health` → liveness (200 selama proses hidup)
 * - `GET /health/ready` → readiness (200 bila worker siap & Redis terhubung, 503 bila belum)
 */
export function createHealthServer(options: HealthServerOptions): HealthServerHandle {
  const startedAt = options.startedAt ?? Date.now();
  const logger = options.logger;

  function sendJson(
    res: ServerResponse,
    statusCode: number,
    requestId: string,
    body: Record<string, unknown>,
  ): void {
    const payload = JSON.stringify(body);
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', Buffer.byteLength(payload));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Request-ID', requestId);
    res.end(payload);
  }

  function sendText(
    res: ServerResponse,
    statusCode: number,
    requestId: string,
    contentType: string,
    payload: string,
  ): void {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', Buffer.byteLength(payload));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Request-ID', requestId);
    res.end(payload);
  }

  function handleRequest(req: IncomingMessage, res: ServerResponse): void {
    const started = Date.now();
    const requestId = resolveRequestId(req);
    const method = req.method ?? 'GET';

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    } catch {
      parsedUrl = new URL('/', 'http://localhost');
    }
    const pathname = parsedUrl.pathname;

    const snapshot = options.getSnapshot();
    const uptimeSeconds = Math.floor((Date.now() - startedAt) / 1000);

    let statusCode = 404;

    if (method === 'GET' && pathname === '/health') {
      statusCode = 200;
      sendJson(res, statusCode, requestId, {
        status: 'ok',
        service: options.serviceName,
        role: 'worker',
        state: snapshot.state,
        timestamp: new Date().toISOString(),
        request_id: requestId,
        uptime_seconds: uptimeSeconds,
      });
    } else if (method === 'GET' && pathname === '/health/ready') {
      const ready = snapshot.state === 'running' && snapshot.redisReady && !snapshot.shuttingDown;
      statusCode = ready ? 200 : 503;
      sendJson(res, statusCode, requestId, {
        status: ready ? 'ok' : 'unavailable',
        service: options.serviceName,
        role: 'worker',
        state: snapshot.state,
        timestamp: new Date().toISOString(),
        request_id: requestId,
        uptime_seconds: uptimeSeconds,
        checks: {
          redis: snapshot.redisReady ? 'ok' : 'unavailable',
        },
      });
    } else if (method === 'GET' && pathname === '/metrics') {
      statusCode = 200;
      const registry = options.metricsRegistry;
      if (!registry) {
        sendText(res, statusCode, requestId, 'text/plain; version=0.0.4; charset=utf-8', '');
      } else {
        const accept = String(req.headers.accept ?? '');
        const wantsJson =
          parsedUrl.searchParams.get('format') === 'json' ||
          accept.includes('application/json');

        if (wantsJson) {
          sendJson(
            res,
            statusCode,
            requestId,
            registry.snapshot() as unknown as Record<string, unknown>,
          );
        } else {
          sendText(
            res,
            statusCode,
            requestId,
            'text/plain; version=0.0.4; charset=utf-8',
            registry.toPrometheus(),
          );
        }
      }
    } else {
      const errorBody = buildErrorResponse('NOT_FOUND', 'Sumber daya tidak ditemukan', requestId);
      sendJson(res, statusCode, requestId, errorBody as unknown as Record<string, unknown>);
    }

    logger.debug(
      {
        event: pathname === '/metrics' ? 'worker_metrics_request' : 'worker_health_request',
        method,
        path: pathname,
        status_code: statusCode,
        request_id: requestId,
        duration_ms: Date.now() - started,
      },
      pathname === '/metrics' ? 'worker_metrics_request' : 'worker_health_request',
    );
  }

  const server = createServer(handleRequest);
  server.requestTimeout = 5_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 5_000;

  let startPromise: Promise<HealthServerListenInfo> | null = null;
  let closePromise: Promise<void> | null = null;

  function start(port: number, host = '0.0.0.0'): Promise<HealthServerListenInfo> {
    if (startPromise) {
      return startPromise;
    }
    if (closePromise) {
      return Promise.reject(new Error('Server health sudah ditutup'));
    }

    startPromise = new Promise<HealthServerListenInfo>((resolve, reject) => {
      const onError = (err: Error): void => {
        server.off('listening', onListening);
        reject(err);
      };

      const onListening = (): void => {
        server.off('error', onError);
        server.on('error', (err) => {
          logger.error(
            {
              event: 'worker_health_server_error',
              service: options.serviceName,
              ...errorLogFields(err),
            },
            'worker_health_server_error',
          );
        });

        const address = server.address() as AddressInfo | null;
        if (!address) {
          reject(new Error('Alamat server health tidak tersedia'));
          return;
        }

        resolve({
          host,
          port: address.port,
          baseUrl: `http://${resolveBaseHost(host)}:${address.port}`,
        });
      };

      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });

    return startPromise;
  }

  function close(): Promise<void> {
    if (closePromise) {
      return closePromise;
    }

    closePromise = new Promise<void>((resolve, reject) => {
      if (!server.listening) {
        resolve();
        return;
      }

      server.close((err?: Error) => {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (err && code !== 'ERR_SERVER_NOT_RUNNING') {
          logger.warn(
            {
              event: 'worker_health_close_error',
              service: options.serviceName,
              ...errorLogFields(err),
            },
            'worker_health_close_error',
          );
          reject(err);
          return;
        }
        resolve();
      });

      server.closeIdleConnections?.();
    });

    return closePromise;
  }

  return { server, start, close };
}
