import { randomUUID } from 'node:crypto';
import { AppError, type ErrorCode, type ErrorDetail } from './errors.js';
import { parseAiUsageHeaders, type AiUsageMetadata } from './observability/ai-usage.js';

/**
 * Endpoint internal `backend-ai` sesuai `packages/contracts/orchestrator.openapi.yaml`
 * (TRD-16 §3). Semua endpoint stateless dan hanya dipanggil dari backend-api.
 */
export const AI_ENDPOINTS = {
  cvParse: '/internal/v1/cv/parse',
  cvBuild: '/internal/v1/cv/build',
  jobAnalyze: '/internal/v1/jobs/analyze',
  embeddings: '/internal/v1/embeddings',
  evaluateIndicators: '/internal/v1/match/evaluate-indicators',
  coverLetter: '/internal/v1/applications/cover-letter',
  cvAnalysis: '/internal/v1/assistant/cv-analysis',
  interviewQuestions: '/internal/v1/assistant/interview/questions',
  interviewFeedback: '/internal/v1/assistant/interview/feedback',
  careerChat: '/internal/v1/assistant/chat',
  claimsSplit: '/internal/v1/claims/split',
  agentPropose: '/internal/v1/agent/propose',
} as const;

export type AiEndpoint = (typeof AI_ENDPOINTS)[keyof typeof AI_ENDPOINTS];

/**
 * Timeout per panggilan HTTP ke `backend-ai`, selaras TRD-16 §3 dan
 * TRD-00 §5.1. Nilai ini adalah batas atas di sisi `backend-api`; batas
 * internal provider di `backend-ai` lebih pendek (TRD-13 §4.2/§4.3).
 */
export const AI_TASK_TIMEOUTS_MS = Object.freeze({
  cv_parse: 60_000,
  cv_build: 120_000,
  embeddings: 30_000,
  job_analysis: 60_000,
  indicator_scoring: 30_000,
  cover_letter: 60_000,
  cv_analysis: 60_000,
  interview_questions: 20_000,
  interview_feedback: 20_000,
  career_chat: 20_000,
  claim_split: 60_000,
  agent_propose: 20_000,
});

export type AiTaskKey = keyof typeof AI_TASK_TIMEOUTS_MS;

export function isAiTaskKey(value: string): value is AiTaskKey {
  return Object.prototype.hasOwnProperty.call(AI_TASK_TIMEOUTS_MS, value);
}

export const DEFAULT_AI_CLIENT_TIMEOUT_MS = 30_000;
export const DEFAULT_ORCHESTRATOR_URL = 'http://localhost:8000';
export const AI_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export interface AiFetchResponse {
  status: number;
  headers: Headers;
  text(): Promise<string>;
}

export type AiFetch = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
) => Promise<AiFetchResponse>;

export interface AiClientConfig {
  /** Base URL `backend-ai` (`ORCHESTRATOR_URL`), mis. `http://localhost:8000`. */
  baseUrl: string;
  /** Shared secret `SERVICE_TOKEN` untuk header `Authorization: Bearer`. */
  serviceToken: string;
  /** Timeout default bila pemanggil tidak menentukan `timeoutMs`/`task`. */
  defaultTimeoutMs?: number;
  /** Override timeout per tugas AI (ms). */
  taskTimeoutsMs?: Partial<Record<AiTaskKey, number>>;
  /** Implementasi fetch kustom untuk pengujian. */
  fetchImpl?: AiFetch;
  /** Sumber waktu (ms epoch) untuk pengukuran durasi. */
  now?: () => number;
}

export interface AiClientEnv {
  ORCHESTRATOR_URL?: string;
  SERVICE_TOKEN?: string;
}

export interface AiRequestOptions {
  /** Diteruskan sebagai header `X-Request-ID`; dibuat UUID baru bila tidak valid/kosong. */
  requestId?: string;
  /** Override timeout (ms), prioritas di atas `task`. */
  timeoutMs?: number;
  /** Kunci tugas untuk memilih timeout default sesuai TRD-16 §3. */
  task?: AiTaskKey;
  /** Sinyal pembatalan eksternal (mis. `AbortSignal` timeout job worker). */
  signal?: AbortSignal;
}

export interface AiRequestInput extends AiRequestOptions {
  method: 'GET' | 'POST';
  /** Path relatif internal, mis. `/internal/v1/cv/parse`. */
  path: string;
  /** Payload JSON (untuk POST). */
  body?: unknown;
}

export interface AiResponse<T> {
  status: number;
  data: T;
  /** `X-Request-ID` yang dikirim ke backend-ai. */
  requestId: string;
  /** Nilai header `X-Request-ID` dari respons backend-ai, bila ada. */
  responseRequestId: string | null;
  /** Metadata header `X-AI-*` (model_version, token, biaya). */
  usage: AiUsageMetadata;
  durationMs: number;
  headers: Headers;
}

export type AiErrorClassification = 'transient' | 'permanent';

export interface AiClientErrorOptions {
  code: ErrorCode;
  status: number;
  message: string;
  classification: AiErrorClassification;
  details?: ErrorDetail[];
  backendCode?: string;
  httpStatus?: number;
  requestId?: string;
  responseRequestId?: string | null;
  durationMs?: number;
  cause?: unknown;
}

/**
 * Galat panggilan `backend-ai` yang sekaligus merupakan `AppError` agar dapat
 * dipetakan langsung oleh error handler API (`AI_UNAVAILABLE` 503,
 * `AI_OUTPUT_INVALID` 422, dsb.) dan dikenali worker sebagai transient/permanen.
 */
export class AiClientError extends AppError {
  readonly classification: AiErrorClassification;
  readonly transient: boolean;
  readonly retryable: boolean;
  readonly backendCode?: string;
  readonly httpStatus?: number;
  readonly requestId?: string;
  readonly responseRequestId?: string | null;
  readonly durationMs?: number;

  constructor(options: AiClientErrorOptions) {
    super(options.code, options.message, {
      status: options.status,
      details: options.details,
      cause: options.cause,
    });
    this.name = 'AiClientError';
    this.classification = options.classification;
    this.transient = options.classification === 'transient';
    this.retryable = this.transient;
    if (options.backendCode !== undefined) this.backendCode = options.backendCode;
    if (options.httpStatus !== undefined) this.httpStatus = options.httpStatus;
    if (options.requestId !== undefined) this.requestId = options.requestId;
    if (options.responseRequestId !== undefined) {
      this.responseRequestId = options.responseRequestId;
    }
    if (options.durationMs !== undefined) this.durationMs = options.durationMs;
  }
}

export interface AiUnavailableErrorOptions {
  details?: ErrorDetail[];
  backendCode?: string;
  httpStatus?: number;
  requestId?: string;
  responseRequestId?: string | null;
  durationMs?: number;
  cause?: unknown;
}

/**
 * Galat transient (5xx, timeout, 429, network error, `backend-ai` mati):
 * dipetakan ke `503 AI_UNAVAILABLE` dan layak di-retry oleh worker.
 */
export class AiUnavailableError extends AiClientError {
  constructor(
    message = 'Layanan AI sedang tidak tersedia.',
    options: AiUnavailableErrorOptions = {},
  ) {
    super({
      ...options,
      code: 'AI_UNAVAILABLE',
      status: 503,
      message,
      classification: 'transient',
      details: options.details ?? [
        { field: 'ai', code: 'AI_UNAVAILABLE', message },
      ],
    });
    this.name = 'AiUnavailableError';
  }
}

export type AiOutputInvalidErrorOptions = Omit<
  AiUnavailableErrorOptions,
  'backendCode'
> & {
  backendCode?: string;
};

/**
 * Keluaran model tidak valid setelah retry skema di backend-ai (`422
 * AI_OUTPUT_INVALID`) atau respons 2xx bukan JSON valid. Tidak di-retry
 * sebagai error transport; pemanggil menandai item/CV gagal secara lokal.
 */
export class AiOutputInvalidError extends AiClientError {
  constructor(
    message = 'Keluaran layanan AI tidak sesuai skema.',
    options: AiOutputInvalidErrorOptions = {},
  ) {
    super({
      ...options,
      code: 'AI_OUTPUT_INVALID',
      status: 422,
      message,
      classification: 'permanent',
      backendCode: options.backendCode ?? 'AI_OUTPUT_INVALID',
      details: options.details ?? [
        { field: 'ai', code: 'AI_OUTPUT_INVALID', message },
      ],
    });
    this.name = 'AiOutputInvalidError';
  }
}

export class AiClientConfigError extends AiClientError {
  constructor(
    message: string,
    options: { details?: ErrorDetail[]; requestId?: string; cause?: unknown } = {},
  ) {
    super({
      code: 'INTERNAL_ERROR',
      status: 500,
      message,
      classification: 'permanent',
      backendCode: 'AI_CLIENT_CONFIG_ERROR',
      details: options.details ?? [
        { field: 'ai_client', code: 'AI_CLIENT_CONFIG_ERROR', message },
      ],
      requestId: options.requestId,
      cause: options.cause,
    });
    this.name = 'AiClientConfigError';
  }
}

export function isAiClientError(value: unknown): value is AiClientError {
  return value instanceof AiClientError;
}

export function isTransientAiError(value: unknown): boolean {
  return isAiClientError(value) && value.transient;
}

export function isPermanentAiError(value: unknown): boolean {
  return isAiClientError(value) && value.classification === 'permanent';
}

export function resolveAiRequestId(
  requestId?: string,
  generate: () => string = randomUUID,
): string {
  if (typeof requestId === 'string') {
    const trimmed = requestId.trim();
    if (AI_REQUEST_ID_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return generate();
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    throw new AiClientConfigError('ORCHESTRATOR_URL wajib diisi untuk klien AI.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (error) {
    throw new AiClientConfigError('ORCHESTRATOR_URL harus berupa URL yang valid.', {
      cause: error,
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AiClientConfigError('ORCHESTRATOR_URL harus memakai protokol http atau https.');
  }
  if (!parsed.hostname) {
    throw new AiClientConfigError('ORCHESTRATOR_URL harus memuat host.');
  }

  return trimmed.replace(/\/+$/, '');
}

function normalizeServiceToken(raw: string): string {
  const token = typeof raw === 'string' ? raw.trim() : '';
  if (!token) {
    throw new AiClientConfigError(
      'SERVICE_TOKEN wajib diisi untuk autentikasi layanan ke backend-ai.',
    );
  }
  if (/\s/.test(token)) {
    throw new AiClientConfigError('SERVICE_TOKEN tidak boleh memuat spasi atau baris baru.');
  }
  return token;
}

function normalizeTimeoutMs(value: number, field: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new AiClientConfigError(`${field} harus berupa bilangan bulat positif (ms).`);
  }
  return value;
}

function normalizeRequestPath(path: string): string {
  const trimmed = typeof path === 'string' ? path.trim() : '';
  if (!trimmed) {
    throw new AiClientConfigError('Path endpoint layanan AI wajib diisi.');
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//')) {
    throw new AiClientConfigError(
      'Path endpoint layanan AI harus berupa path relatif internal.',
    );
  }
  const segments = trimmed.replace(/^\/+/, '').split('/');
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new AiClientConfigError('Path endpoint layanan AI tidak boleh memuat segmen relatif.');
  }
  return `/${segments.join('/')}`;
}

function readHeader(headers: Headers | null | undefined, name: string): string | null {
  if (!headers || typeof headers.get !== 'function') return null;
  const raw = headers.get(name);
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractNetworkErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code.trim().length > 0 ? code.trim() : undefined;
}

interface ParsedBackendError {
  code?: string;
  message?: string;
  details?: ErrorDetail[];
  requestId?: string;
}

function normalizeErrorDetails(value: unknown): ErrorDetail[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const details: ErrorDetail[] = [];

  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const detail: ErrorDetail = {};
    if (typeof record.field === 'string') detail.field = record.field;
    if (typeof record.code === 'string') detail.code = record.code;
    if (typeof record.message === 'string') detail.message = record.message;
    if (typeof record.reset_at === 'string') detail.reset_at = record.reset_at;
    if (Object.keys(detail).length > 0) details.push(detail);
  }

  return details.length > 0 ? details : undefined;
}

function parseBackendError(rawText: string): ParsedBackendError {
  if (!rawText.trim()) return {};

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const errorField = (parsed as Record<string, unknown>).error;
    if (!errorField || typeof errorField !== 'object' || Array.isArray(errorField)) {
      return {};
    }

    const record = errorField as Record<string, unknown>;
    const code =
      typeof record.code === 'string' && record.code.trim().length > 0
        ? record.code.trim()
        : undefined;
    const message =
      typeof record.message === 'string' && record.message.trim().length > 0
        ? record.message.trim()
        : undefined;
    const requestId =
      typeof record.request_id === 'string' && record.request_id.trim().length > 0
        ? record.request_id.trim()
        : undefined;

    return {
      code,
      message,
      requestId,
      details: normalizeErrorDetails(record.details),
    };
  } catch {
    return {};
  }
}

function mapBackendErrorResponse(input: {
  status: number;
  rawText: string;
  requestId: string;
  responseRequestId: string | null;
  durationMs: number;
}): AiClientError {
  const { status, rawText, requestId, responseRequestId, durationMs } = input;
  const parsed = parseBackendError(rawText);
  const effectiveResponseRequestId = responseRequestId ?? parsed.requestId ?? null;
  const detailsBase = {
    requestId,
    responseRequestId: effectiveResponseRequestId,
    durationMs,
    httpStatus: status,
  };

  // Transient: 5xx, 429 (rate limit provider), dan 408 (timeout upstream).
  if (status === 408 || status === 429 || status >= 500) {
    const message = parsed.message ?? 'Layanan AI sedang tidak tersedia.';
    const detailCode =
      status === 429
        ? 'AI_RATE_LIMITED'
        : status === 408
          ? 'AI_CLIENT_TIMEOUT'
          : 'AI_UNAVAILABLE';
    return new AiUnavailableError(message, {
      ...detailsBase,
      backendCode: parsed.code ?? `HTTP_${status}`,
      details: parsed.details ?? [
        {
          field: 'ai',
          code: detailCode,
          message,
        },
      ],
    });
  }

  // 422: AI_OUTPUT_INVALID (setelah retry skema backend-ai) atau VALIDATION_ERROR.
  if (status === 422) {
    if (parsed.code === 'VALIDATION_ERROR') {
      const message = parsed.message ?? 'Permintaan ke layanan AI tidak valid.';
      return new AiClientError({
        ...detailsBase,
        code: 'VALIDATION_ERROR',
        status: 422,
        message,
        classification: 'permanent',
        backendCode: 'VALIDATION_ERROR',
        details: parsed.details ?? [
          { field: 'ai', code: 'VALIDATION_ERROR', message },
        ],
      });
    }

    const message = parsed.message ?? 'Keluaran layanan AI tidak sesuai skema.';
    return new AiOutputInvalidError(message, {
      ...detailsBase,
      backendCode: parsed.code ?? 'AI_OUTPUT_INVALID',
      details: parsed.details ?? [
        { field: 'ai', code: 'AI_OUTPUT_INVALID', message },
      ],
    });
  }

  // 401/403: token layanan salah/tidak berizin — konfigurasi permanen.
  if (status === 401 || status === 403) {
    const message = 'Autentikasi ke layanan AI gagal.';
    return new AiClientError({
      ...detailsBase,
      code: 'INTERNAL_ERROR',
      status: 500,
      message,
      classification: 'permanent',
      backendCode: parsed.code ?? (status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN'),
      details: [
        {
          field: 'service_token',
          code: 'AI_SERVICE_AUTH_FAILED',
          message,
        },
      ],
    });
  }

  // 4xx lain: permintaan/endpoint salah — permanen, jangan di-retry.
  const message = parsed.message ?? 'Permintaan ke layanan AI tidak dapat diproses.';
  return new AiClientError({
    ...detailsBase,
    code: 'INTERNAL_ERROR',
    status: 500,
    message,
    classification: 'permanent',
    backendCode: parsed.code ?? `HTTP_${status}`,
    details: parsed.details ?? [
      { field: 'ai', code: 'AI_CLIENT_HTTP_ERROR', message },
    ],
  });
}

/**
 * Klien HTTP internal untuk `backend-ai` (`/internal/v1/*`, TRD-16 §3, §7, §11).
 *
 * - Mengirim `Authorization: Bearer <SERVICE_TOKEN>`, `X-Request-ID`, dan
 *   `Content-Type: application/json` pada setiap permintaan.
 * - Menerapkan timeout per panggilan (default per tugas atau override) dengan
 *   `AbortController`; meneruskan `AbortSignal` eksternal bila ada.
 * - Memetakan respons/gangguan ke `AiClientError` berklasifikasi
 *   `transient` (layak retry: 5xx/408/429/timeout/network) atau `permanent`
 *   (422 `AI_OUTPUT_INVALID`/`VALIDATION_ERROR`, 401/403, 4xx lain, respons 2xx
 *   non-JSON).
 * - Mengekstrak metadata header `X-AI-*` ke `response.usage` tanpa mencatat
 *   isi payload/rahasia ke log.
 */
export class AiClient {
  private readonly baseUrl: string;
  private readonly serviceToken: string;
  private readonly defaultTimeoutMs: number;
  private readonly taskTimeoutsMs: Record<AiTaskKey, number>;
  private readonly fetchImpl: AiFetch;
  private readonly now: () => number;

  constructor(config: AiClientConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.serviceToken = normalizeServiceToken(config.serviceToken);
    this.defaultTimeoutMs = normalizeTimeoutMs(
      config.defaultTimeoutMs ?? DEFAULT_AI_CLIENT_TIMEOUT_MS,
      'defaultTimeoutMs',
    );

    this.taskTimeoutsMs = { ...AI_TASK_TIMEOUTS_MS };
    if (config.taskTimeoutsMs) {
      for (const [task, timeout] of Object.entries(config.taskTimeoutsMs)) {
        if (timeout === undefined) continue;
        if (!isAiTaskKey(task)) {
          throw new AiClientConfigError(`Task AI tidak dikenal: ${task}.`);
        }
        this.taskTimeoutsMs[task] = normalizeTimeoutMs(
          timeout,
          `taskTimeoutsMs.${task}`,
        );
      }
    }

    const fetchImpl =
      config.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    if (typeof fetchImpl !== 'function') {
      throw new AiClientConfigError('fetchImpl harus berupa fungsi.');
    }
    this.fetchImpl = fetchImpl;
    this.now = config.now ?? (() => Date.now());
  }

  private resolveTimeoutMs(options: AiRequestOptions): number {
    if (options.timeoutMs !== undefined) {
      return normalizeTimeoutMs(options.timeoutMs, 'timeoutMs');
    }
    if (options.task !== undefined) {
      if (!isAiTaskKey(options.task)) {
        throw new AiClientConfigError(`Task AI tidak dikenal: ${options.task}.`);
      }
      const timeout = this.taskTimeoutsMs[options.task];
      return normalizeTimeoutMs(timeout, `taskTimeoutsMs.${options.task}`);
    }
    return this.defaultTimeoutMs;
  }

  async request<T>(input: AiRequestInput): Promise<AiResponse<T>> {
    if (input.method !== 'GET' && input.method !== 'POST') {
      throw new AiClientConfigError('Metode HTTP klien AI hanya mendukung GET dan POST.');
    }
    const method: 'GET' | 'POST' = input.method;

    const requestId = resolveAiRequestId(input.requestId);
    const timeoutMs = this.resolveTimeoutMs(input);
    const path = normalizeRequestPath(input.path);
    const url = `${this.baseUrl}${path}`;

    let serializedBody: string | undefined;
    if (method === 'POST') {
      try {
        serializedBody = JSON.stringify(input.body ?? {});
        if (serializedBody === undefined) serializedBody = '{}';
      } catch (error) {
        throw new AiClientConfigError(
          'Payload permintaan ke layanan AI tidak dapat diserialisasi.',
          { requestId, cause: error },
        );
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.serviceToken}`,
      'X-Request-ID': requestId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const startedAt = this.now();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const externalSignal = input.signal;
    const onExternalAbort = (): void => {
      controller.abort(externalSignal?.reason);
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort(externalSignal.reason);
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    try {
      const response = await this.fetchImpl(url, {
        method,
        headers,
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
        signal: controller.signal,
      });

      const responseRequestId = readHeader(response.headers, 'x-request-id');
      const rawText = await response.text();
      const durationMs = Math.max(0, this.now() - startedAt);

      if (response.status >= 200 && response.status < 300) {
        if (response.status === 204) {
          return {
            status: response.status,
            data: undefined as T,
            requestId,
            responseRequestId,
            usage: parseAiUsageHeaders(response.headers),
            durationMs,
            headers: response.headers,
          };
        }

        if (rawText.trim().length === 0) {
          throw new AiOutputInvalidError('Respons layanan AI kosong atau tidak valid.', {
            requestId,
            responseRequestId,
            httpStatus: response.status,
            backendCode: 'INVALID_JSON',
            durationMs,
          });
        }

        let data: unknown;
        try {
          data = JSON.parse(rawText);
        } catch (error) {
          throw new AiOutputInvalidError('Respons layanan AI bukan JSON yang valid.', {
            requestId,
            responseRequestId,
            httpStatus: response.status,
            backendCode: 'INVALID_JSON',
            durationMs,
            cause: error,
          });
        }

        return {
          status: response.status,
          data: data as T,
          requestId,
          responseRequestId,
          usage: parseAiUsageHeaders(response.headers),
          durationMs,
          headers: response.headers,
        };
      }

      throw mapBackendErrorResponse({
        status: response.status,
        rawText,
        requestId,
        responseRequestId,
        durationMs,
      });
    } catch (error) {
      if (error instanceof AiClientError) {
        throw error;
      }

      const durationMs = Math.max(0, this.now() - startedAt);

      if (timedOut) {
        const message = `Panggilan layanan AI melewati batas waktu (${timeoutMs} ms).`;
        throw new AiUnavailableError(message, {
          requestId,
          durationMs,
          cause: error,
          details: [
            {
              field: 'timeout_ms',
              code: 'AI_CLIENT_TIMEOUT',
              message: `Batas waktu ${timeoutMs} ms terlampaui`,
            },
          ],
        });
      }

      if (externalSignal?.aborted) {
        const message = 'Panggilan layanan AI dibatalkan.';
        throw new AiUnavailableError(message, {
          requestId,
          durationMs,
          cause: error,
          details: [
            {
              field: 'signal',
              code: 'AI_CLIENT_ABORTED',
              message: 'Panggilan layanan AI dibatalkan oleh pemanggil',
            },
          ],
        });
      }

      const networkCode = extractNetworkErrorCode(error);
      const message = 'Layanan AI sedang tidak tersedia.';
      throw new AiUnavailableError(message, {
        requestId,
        durationMs,
        cause: error,
        details: [
          {
            field: 'network',
            code: 'AI_UNAVAILABLE',
            message: networkCode
              ? `Gagal menghubungi layanan AI (${networkCode})`
              : 'Gagal menghubungi layanan AI',
          },
        ],
      });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async post<T>(
    path: string,
    body: unknown,
    options: AiRequestOptions = {},
  ): Promise<AiResponse<T>> {
    return this.request<T>({
      ...options,
      method: 'POST',
      path,
      body,
    });
  }

  async get<T>(path: string, options: AiRequestOptions = {}): Promise<AiResponse<T>> {
    return this.request<T>({
      ...options,
      method: 'GET',
      path,
    });
  }
}

export function createAiClient(config: AiClientConfig): AiClient {
  return new AiClient(config);
}

export function createAiClientFromEnv(
  env: AiClientEnv,
  options: Omit<AiClientConfig, 'baseUrl' | 'serviceToken'> = {},
): AiClient {
  return new AiClient({
    baseUrl: env.ORCHESTRATOR_URL?.trim() || DEFAULT_ORCHESTRATOR_URL,
    serviceToken: env.SERVICE_TOKEN ?? '',
    ...options,
  });
}
