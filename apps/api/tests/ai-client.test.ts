import { describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage } from 'node:http';
import { loadConfig } from '@bridge/config';
import {
  AI_ENDPOINTS,
  AI_TASK_TIMEOUTS_MS,
  AiClient,
  AiClientConfigError,
  AiClientError,
  AiOutputInvalidError,
  AiUnavailableError,
  DEFAULT_AI_CLIENT_TIMEOUT_MS,
  DEFAULT_ORCHESTRATOR_URL,
  createAiClient,
  createAiClientFromEnv,
  isAiClientError,
  isPermanentAiError,
  isTransientAiError,
  resolveAiRequestId,
  type AiFetch,
  type AiFetchResponse,
} from '@bridge/shared';
import { AppError } from '@bridge/shared';

interface RecordedCall {
  url: string;
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  };
}

function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): AiFetchResponse {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    headers: new Headers(headers),
    text: async () => raw,
  };
}

function createFetchMock(
  handler: (url: string, init: RecordedCall['init']) => Promise<AiFetchResponse> | AiFetchResponse,
) {
  const calls: RecordedCall[] = [];
  const fetchImpl: AiFetch = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init);
  };
  return { calls, fetchImpl };
}

function hangingFetch(): AiFetch {
  return (_url, init) =>
    new Promise((_resolve, reject) => {
      const abort = (): void => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        reject(error);
      };
      if (init.signal.aborted) {
        abort();
        return;
      }
      init.signal.addEventListener('abort', abort, { once: true });
    });
}

function expectConfigError(fn: () => unknown): AiClientConfigError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AiClientConfigError);
    expect(error).toBeInstanceOf(AiClientError);
    expect(error).toBeInstanceOf(AppError);
    return error as AiClientConfigError;
  }
  throw new Error('Fungsi seharusnya melempar AiClientConfigError');
}

async function captureError(fn: () => Promise<unknown>): Promise<AiClientError> {
  try {
    await fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AiClientError);
    expect(error).toBeInstanceOf(AppError);
    return error as AiClientError;
  }
  throw new Error('Panggilan seharusnya melempar AiClientError');
}

const BASE_CONFIG = {
  baseUrl: 'http://ai.internal:8080/',
  serviceToken: 'service-token-rahasia',
};

describe('T-ORC-04 AiClient HTTP backend-api (service token, X-Request-ID, timeout, klasifikasi error)', () => {
  it('mendefinisikan endpoint internal & timeout per tugas sesuai TRD-16 §3 dan env ORCHESTRATOR_URL/SERVICE_TOKEN', () => {
    expect(AI_ENDPOINTS).toEqual({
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
    });
    expect(AI_TASK_TIMEOUTS_MS).toEqual({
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
    expect(DEFAULT_AI_CLIENT_TIMEOUT_MS).toBe(30_000);
    expect(DEFAULT_ORCHESTRATOR_URL).toBe('http://localhost:8000');

    const defaults = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
    });
    expect(defaults.ORCHESTRATOR_URL).toBe('http://localhost:8000');
    expect(defaults.SERVICE_TOKEN).toBeUndefined();

    const custom = loadConfig({
      DATABASE_URL: 'postgresql://localhost/bridge',
      JWT_SECRET: 'rahasia-yang-panjangnya-minimal-32-karakter',
      ORCHESTRATOR_URL: 'http://ai-nginx:8080',
      SERVICE_TOKEN: 'svc-token-kustom',
    });
    expect(custom.ORCHESTRATOR_URL).toBe('http://ai-nginx:8080');
    expect(custom.SERVICE_TOKEN).toBe('svc-token-kustom');
  });

  it('POST sukses meneruskan Authorization, X-Request-ID, Content-Type, payload JSON, dan mengekstrak usage X-AI-*', async () => {
    const { calls, fetchImpl } = createFetchMock(() =>
      jsonResponse(
        200,
        {
          model_version: 'gemini:gemini-4-hydrogen/cv_parse@v1',
          data: { education: [], experience: [], skills: [], certifications: [] },
        },
        {
          'X-Request-ID': 'req-ai-echo',
          'X-AI-Model-Version': 'gemini:gemini-4-hydrogen/cv_parse@v1',
          'X-AI-Usage-Input-Tokens': '1000',
          'X-AI-Usage-Output-Tokens': '500',
          'X-AI-Cost-USD': '0.004',
        },
      ),
    );
    let tick = 1_000;
    const client = createAiClient({
      ...BASE_CONFIG,
      fetchImpl,
      now: () => {
        tick += 25;
        return tick;
      },
    });

    const result = await client.post<{ model_version: string; data: unknown }>(
      AI_ENDPOINTS.cvParse,
      { text: 'CV kandidat' },
      { requestId: 'req-cv-parse-1', task: 'cv_parse' },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('http://ai.internal:8080/internal/v1/cv/parse');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({
      Authorization: 'Bearer service-token-rahasia',
      'X-Request-ID': 'req-cv-parse-1',
      'Content-Type': 'application/json',
      Accept: 'application/json',
    });
    expect(calls[0]!.init.body).toBe('{"text":"CV kandidat"}');
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(calls[0]!.init.signal.aborted).toBe(false);

    expect(result).toMatchObject({
      status: 200,
      requestId: 'req-cv-parse-1',
      responseRequestId: 'req-ai-echo',
      durationMs: 25,
      data: {
        model_version: 'gemini:gemini-4-hydrogen/cv_parse@v1',
        data: { education: [], experience: [], skills: [], certifications: [] },
      },
      usage: {
        modelVersion: 'gemini:gemini-4-hydrogen/cv_parse@v1',
        inputTokens: 1000,
        outputTokens: 500,
        costUsd: 0.004,
      },
    });
    expect(result.headers.get('x-request-id')).toBe('req-ai-echo');
  });

  it('GET mendukung request-id buatan sendiri dan mengganti request-id tidak aman dengan UUID', async () => {
    const { calls, fetchImpl } = createFetchMock(() =>
      jsonResponse(200, { status: 'ok' }, { 'X-Request-ID': 'req-echo' }),
    );
    const client = new AiClient({ ...BASE_CONFIG, fetchImpl });

    const first = await client.get<{ status: string }>('/internal/v1/health');
    expect(first.status).toBe(200);
    expect(first.data).toEqual({ status: 'ok' });
    expect(first.requestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(calls[0]!.init.method).toBe('GET');
    expect(calls[0]!.init.body).toBeUndefined();
    expect(calls[0]!.init.headers['X-Request-ID']).toBe(first.requestId);

    const unsafe = await client.get('/internal/v1/health', {
      requestId: 'req\r\nX-Injected: 1',
    });
    expect(unsafe.requestId).not.toContain('\r');
    expect(unsafe.requestId).not.toContain('\n');
    expect(unsafe.requestId).toMatch(/^[A-Za-z0-9._-]{1,128}$/);
    expect(calls[1]!.init.headers['X-Request-ID']).toBe(unsafe.requestId);

    expect(resolveAiRequestId('  req_valid.01  ')).toBe('req_valid.01');
    expect(resolveAiRequestId('', () => 'generated-id')).toBe('generated-id');
  });

  it('timeout per tugas/override dan AbortSignal eksternal → AiUnavailableError transient', async () => {
    const client = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: hangingFetch(),
      taskTimeoutsMs: { cv_parse: 20 },
    });

    const startedAt = Date.now();
    const timeoutError = await captureError(() =>
      client.post(AI_ENDPOINTS.cvParse, { text: 'x' }, { requestId: 'req-timeout', task: 'cv_parse' }),
    );
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(timeoutError).toBeInstanceOf(AiUnavailableError);
    expect(timeoutError).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      transient: true,
      retryable: true,
      requestId: 'req-timeout',
    });
    expect(timeoutError.details[0]).toMatchObject({
      field: 'timeout_ms',
      code: 'AI_CLIENT_TIMEOUT',
    });
    expect(timeoutError.cause).toBeInstanceOf(Error);

    // Override timeoutMs eksplisit tanpa menunggu default per tugas.
    const overrideClient = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: hangingFetch(),
      taskTimeoutsMs: { embeddings: 5_000 },
    });
    const overrideError = await captureError(() =>
      overrideClient.post(
        AI_ENDPOINTS.embeddings,
        { purpose: 'cv', text: 'x' },
        { requestId: 'req-override', task: 'embeddings', timeoutMs: 15 },
      ),
    );
    expect(overrideError).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      retryable: true,
      requestId: 'req-override',
    });
    expect(overrideError.details[0]).toMatchObject({ code: 'AI_CLIENT_TIMEOUT' });

    // AbortSignal eksternal (mis. dari timeout job worker).
    const abortController = new AbortController();
    const abortClient = new AiClient({ ...BASE_CONFIG, fetchImpl: hangingFetch() });
    const abortPromise = captureError(() =>
      abortClient.post(
        AI_ENDPOINTS.careerChat,
        { message: 'halo', profile_context: {} },
        { requestId: 'req-abort', signal: abortController.signal },
      ),
    );
    abortController.abort();
    const abortError = await abortPromise;
    expect(abortError).toBeInstanceOf(AiUnavailableError);
    expect(abortError).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      retryable: true,
      requestId: 'req-abort',
    });
    expect(abortError.details[0]).toMatchObject({
      field: 'signal',
      code: 'AI_CLIENT_ABORTED',
    });
  });

  it('network error / ECONNREFUSED → AiUnavailableError transient (backend-ai mati tidak membuat crash)', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8000'), {
      code: 'ECONNREFUSED',
    });
    const client = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: async () => {
        throw refused;
      },
    });

    const error = await captureError(() =>
      client.post(AI_ENDPOINTS.embeddings, { purpose: 'job', text: 'x' }, { requestId: 'req-net' }),
    );
    expect(error).toBeInstanceOf(AiUnavailableError);
    expect(error).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      transient: true,
      retryable: true,
      requestId: 'req-net',
      message: 'Layanan AI sedang tidak tersedia.',
      cause: refused,
    });
    expect(error.details[0]).toMatchObject({ field: 'network', code: 'AI_UNAVAILABLE' });
    expect(error.details[0]!.message).toContain('ECONNREFUSED');

    const fetchFailedClient = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    const fetchFailed = await captureError(() =>
      fetchFailedClient.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-net-2' }),
    );
    expect(fetchFailed).toMatchObject({
      code: 'AI_UNAVAILABLE',
      classification: 'transient',
      retryable: true,
    });
  });

  it('5xx, 429, dan 408 dipetakan ke AI_UNAVAILABLE 503 klasifikasi transient', async () => {
    const unavailable = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() =>
        jsonResponse(503, {
          error: {
            code: 'AI_UNAVAILABLE',
            message: 'Layanan AI sedang tidak tersedia.',
            details: [],
            request_id: 'req-ai-503',
          },
        }),
      ).fetchImpl,
    });
    const error503 = await captureError(() =>
      unavailable.post(AI_ENDPOINTS.cvParse, { text: 'x' }, { requestId: 'req-sent-503' }),
    );
    expect(error503).toBeInstanceOf(AiUnavailableError);
    expect(error503).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      retryable: true,
      backendCode: 'AI_UNAVAILABLE',
      httpStatus: 503,
      requestId: 'req-sent-503',
      responseRequestId: 'req-ai-503',
      message: 'Layanan AI sedang tidak tersedia.',
    });
    expect(error503.details[0]).toMatchObject({ code: 'AI_UNAVAILABLE' });

    const html500 = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(500, '<html>Bad Gateway</html>')).fetchImpl,
    });
    const error500 = await captureError(() =>
      html500.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-500' }),
    );
    expect(error500).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      retryable: true,
      backendCode: 'HTTP_500',
      httpStatus: 500,
    });

    const rateLimited = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(429, '')).fetchImpl,
    });
    const error429 = await captureError(() =>
      rateLimited.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-429' }),
    );
    expect(error429).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      retryable: true,
      backendCode: 'HTTP_429',
      httpStatus: 429,
    });
    expect(error429.details[0]).toMatchObject({ code: 'AI_RATE_LIMITED' });

    const requestTimeout = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(408, '')).fetchImpl,
    });
    const error408 = await captureError(() =>
      requestTimeout.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-408' }),
    );
    expect(error408).toMatchObject({
      code: 'AI_UNAVAILABLE',
      status: 503,
      classification: 'transient',
      httpStatus: 408,
    });
    expect(error408.details[0]).toMatchObject({ code: 'AI_CLIENT_TIMEOUT' });
  });

  it('422 AI_OUTPUT_INVALID / VALIDATION_ERROR, 401/403, 4xx lain, dan 2xx non-JSON dipetakan ke galat permanen', async () => {
    const outputInvalid = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() =>
        jsonResponse(422, {
          error: {
            code: 'AI_OUTPUT_INVALID',
            message: 'Model menghasilkan keluaran yang tidak sesuai skema.',
            details: [],
            request_id: 'req-ai-422',
          },
        }),
      ).fetchImpl,
    });
    const error422 = await captureError(() =>
      outputInvalid.post(AI_ENDPOINTS.cvParse, { text: 'x' }, { requestId: 'req-422' }),
    );
    expect(error422).toBeInstanceOf(AiOutputInvalidError);
    expect(error422).toMatchObject({
      code: 'AI_OUTPUT_INVALID',
      status: 422,
      classification: 'permanent',
      transient: false,
      retryable: false,
      backendCode: 'AI_OUTPUT_INVALID',
      httpStatus: 422,
      requestId: 'req-422',
      responseRequestId: 'req-ai-422',
      message: 'Model menghasilkan keluaran yang tidak sesuai skema.',
    });

    const validation = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() =>
        jsonResponse(422, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Payload tidak sesuai kontrak.',
            details: [{ field: 'text', code: 'INVALID_FIELD', message: 'wajib' }],
            request_id: 'req-ai-val',
          },
        }),
      ).fetchImpl,
    });
    const errorValidation = await captureError(() =>
      validation.post(AI_ENDPOINTS.cvParse, {}, { requestId: 'req-val' }),
    );
    expect(errorValidation).toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 422,
      classification: 'permanent',
      retryable: false,
      backendCode: 'VALIDATION_ERROR',
      httpStatus: 422,
    });
    expect(errorValidation.details).toEqual([
      { field: 'text', code: 'INVALID_FIELD', message: 'wajib' },
    ]);

    const unauthorized = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() =>
        jsonResponse(401, {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Token layanan tidak valid.',
            details: [],
            request_id: 'req-ai-401',
          },
        }),
      ).fetchImpl,
    });
    const error401 = await captureError(() =>
      unauthorized.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-401' }),
    );
    expect(error401).toBeInstanceOf(AiClientError);
    expect(error401).not.toBeInstanceOf(AiUnavailableError);
    expect(error401).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      classification: 'permanent',
      transient: false,
      retryable: false,
      backendCode: 'UNAUTHORIZED',
      httpStatus: 401,
      requestId: 'req-401',
      responseRequestId: 'req-ai-401',
    });
    expect(error401.details[0]).toMatchObject({
      field: 'service_token',
      code: 'AI_SERVICE_AUTH_FAILED',
    });

    const forbidden = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(403, {})).fetchImpl,
    });
    const error403 = await captureError(() =>
      forbidden.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-403' }),
    );
    expect(error403).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      classification: 'permanent',
      retryable: false,
      backendCode: 'FORBIDDEN',
      httpStatus: 403,
    });

    const notFound = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(404, '')).fetchImpl,
    });
    const error404 = await captureError(() =>
      notFound.post('/internal/v1/tidak-ada', {}, { requestId: 'req-404' }),
    );
    expect(error404).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      classification: 'permanent',
      retryable: false,
      backendCode: 'HTTP_404',
      httpStatus: 404,
    });
    expect(error404.details[0]).toMatchObject({ code: 'AI_CLIENT_HTTP_ERROR' });

    const invalidJson = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(200, 'bukan-json')).fetchImpl,
    });
    const errorInvalidJson = await captureError(() =>
      invalidJson.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-json' }),
    );
    expect(errorInvalidJson).toBeInstanceOf(AiOutputInvalidError);
    expect(errorInvalidJson).toMatchObject({
      code: 'AI_OUTPUT_INVALID',
      status: 422,
      classification: 'permanent',
      retryable: false,
      backendCode: 'INVALID_JSON',
      httpStatus: 200,
      requestId: 'req-json',
    });

    const emptyBody = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(200, '')).fetchImpl,
    });
    const errorEmpty = await captureError(() =>
      emptyBody.post(AI_ENDPOINTS.embeddings, {}, { requestId: 'req-empty' }),
    );
    expect(errorEmpty).toBeInstanceOf(AiOutputInvalidError);
    expect(errorEmpty).toMatchObject({
      code: 'AI_OUTPUT_INVALID',
      status: 422,
      classification: 'permanent',
      backendCode: 'INVALID_JSON',
    });

    expect(isAiClientError(error422)).toBe(true);
    expect(isPermanentAiError(error422)).toBe(true);
    expect(isTransientAiError(error422)).toBe(false);
    expect(isTransientAiError(error401)).toBe(false);
    expect(isAiClientError(new Error('biasa'))).toBe(false);
    expect(isTransientAiError(new Error('biasa'))).toBe(false);
  });

  it('204 tanpa body mengembalikan data undefined dengan usage kosong', async () => {
    const client = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: createFetchMock(() => jsonResponse(204, '')).fetchImpl,
    });
    const result = await client.post<undefined>(AI_ENDPOINTS.embeddings, {});
    expect(result.status).toBe(204);
    expect(result.data).toBeUndefined();
    expect(result.usage).toEqual({});
  });

  it('validasi konfigurasi: SERVICE_TOKEN wajib, URL http/https, path internal, timeout valid, payload bisa diserialisasi', async () => {
    const missingToken = expectConfigError(
      () => new AiClient({ baseUrl: 'http://localhost:8000', serviceToken: '   ' }),
    );
    expect(missingToken).toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 500,
      classification: 'permanent',
      retryable: false,
      backendCode: 'AI_CLIENT_CONFIG_ERROR',
    });
    expect(missingToken.details[0]).toMatchObject({ code: 'AI_CLIENT_CONFIG_ERROR' });

    expectConfigError(
      () => new AiClient({ baseUrl: 'http://localhost:8000', serviceToken: 'token\r\nbaru' }),
    );
    expectConfigError(
      () => new AiClient({ baseUrl: 'http://localhost:8000', serviceToken: 'token dengan spasi' }),
    );
    expectConfigError(() => new AiClient({ baseUrl: '', serviceToken: 'token' }));
    expectConfigError(() => new AiClient({ baseUrl: 'bukan-url', serviceToken: 'token' }));
    expectConfigError(() => new AiClient({ baseUrl: 'ftp://ai.local', serviceToken: 'token' }));
    expectConfigError(
      () => new AiClient({ ...BASE_CONFIG, defaultTimeoutMs: 0 }),
    );
    expectConfigError(
      () => new AiClient({ ...BASE_CONFIG, defaultTimeoutMs: 1.5 }),
    );
    expectConfigError(
      () =>
        new AiClient({
          ...BASE_CONFIG,
          taskTimeoutsMs: { cv_parse: -1 },
        }),
    );
    expectConfigError(
      () =>
        new AiClient({
          ...BASE_CONFIG,
          taskTimeoutsMs: { bukan_task: 100 } as unknown as Record<
            keyof typeof AI_TASK_TIMEOUTS_MS,
            number
          >,
        }),
    );

    expectConfigError(() => createAiClientFromEnv({}));

    const fromEnv = createAiClientFromEnv({
      ORCHESTRATOR_URL: 'http://ai-nginx:8080',
      SERVICE_TOKEN: 'token-env',
    });
    expect(fromEnv).toBeInstanceOf(AiClient);

    const client = new AiClient({
      ...BASE_CONFIG,
      fetchImpl: async () => jsonResponse(200, { ok: true }),
    });
    for (const path of [
      '',
      'http://evil.example/internal/v1/cv/parse',
      '//evil.example/x',
      '/internal/v1/../admin',
    ]) {
      const error = await captureError(() => client.post(path, { text: 'x' }));
      expect(error).toBeInstanceOf(AiClientConfigError);
      expect(error).toMatchObject({ code: 'INTERNAL_ERROR', classification: 'permanent' });
    }

    const invalidTimeout = await captureError(() =>
      client.post(AI_ENDPOINTS.embeddings, {}, { timeoutMs: 0 }),
    );
    expect(invalidTimeout).toBeInstanceOf(AiClientConfigError);

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const circularError = await captureError(() =>
      client.post(AI_ENDPOINTS.embeddings, circular, { requestId: 'req-circular' }),
    );
    expect(circularError).toBeInstanceOf(AiClientConfigError);
    expect(circularError.requestId).toBe('req-circular');
  });

  it('berinteraksi dengan HTTP server lokal nyata: header diteruskan, body diurai, dan timeout membatalkan fetch', async () => {
    interface ReceivedRequest {
      method?: string;
      url?: string;
      authorization?: string;
      requestId?: string;
      contentType?: string;
      body: string;
    }

    let received: ReceivedRequest | undefined;
    const server = createServer((req: IncomingMessage, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        if (req.url === '/internal/v1/slow') {
          // Sengaja tidak membalas sampai klien membatalkan (menguji timeout nyata).
          return;
        }
        received = {
          method: req.method,
          url: req.url,
          authorization: req.headers.authorization,
          requestId:
            typeof req.headers['x-request-id'] === 'string'
              ? req.headers['x-request-id']
              : undefined,
          contentType: req.headers['content-type'],
          body: Buffer.concat(chunks).toString('utf8'),
        };
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'X-Request-ID': req.headers['x-request-id'] ?? 'req-local',
          'X-AI-Model-Version': 'gemini:gemini-4-hydrogen/embeddings@v1',
          'X-AI-Usage-Input-Tokens': '12',
        });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      const client = createAiClient({
        baseUrl: `http://127.0.0.1:${port}`,
        serviceToken: 'token-server-lokal',
      });
      const response = await client.post<{ ok: boolean }>(
        AI_ENDPOINTS.embeddings,
        { purpose: 'cv', text: 'Halo' },
        { requestId: 'req-http-nyata' },
      );

      expect(response.status).toBe(200);
      expect(response.data).toEqual({ ok: true });
      expect(response.responseRequestId).toBe('req-http-nyata');
      expect(response.usage).toEqual({
        modelVersion: 'gemini:gemini-4-hydrogen/embeddings@v1',
        inputTokens: 12,
      });
      expect(received).toEqual({
        method: 'POST',
        url: '/internal/v1/embeddings',
        authorization: 'Bearer token-server-lokal',
        requestId: 'req-http-nyata',
        contentType: 'application/json',
        body: '{"purpose":"cv","text":"Halo"}',
      });

      const timeoutError = await captureError(() =>
        client.post(
          '/internal/v1/slow',
          { text: 'x' },
          { requestId: 'req-http-timeout', timeoutMs: 40 },
        ),
      );
      expect(timeoutError).toBeInstanceOf(AiUnavailableError);
      expect(timeoutError).toMatchObject({
        code: 'AI_UNAVAILABLE',
        status: 503,
        classification: 'transient',
        retryable: true,
        requestId: 'req-http-timeout',
      });
      expect(timeoutError.details[0]).toMatchObject({ code: 'AI_CLIENT_TIMEOUT' });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
