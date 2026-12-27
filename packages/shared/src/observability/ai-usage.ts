/**
 * Metadata pemakaian AI berdasarkan header respons `backend-ai` (TRD-16 §9):
 * `X-AI-Model-Version`, `X-AI-Usage-Input-Tokens`, `X-AI-Usage-Output-Tokens`,
 * `X-AI-Cost-USD`.
 */
export interface AiUsageMetadata {
  modelVersion?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

/**
 * Catatan satu panggilan AI untuk log/metrik/alert (termasuk latensi dan
 * status keberhasilan bila pemanggil mengetahuinya).
 */
export interface AiUsageRecord extends AiUsageMetadata {
  latencyMs?: number;
  success?: boolean;
  errorCode?: string;
}

export type AiHeaderSource =
  | Headers
  | Record<string, string | string[] | number | undefined>
  | undefined
  | null;

function readHeader(headers: AiHeaderSource, name: string): string | undefined {
  if (!headers) return undefined;

  const headerLike = headers as { get?: (key: string) => string | null };
  if (typeof headerLike.get === 'function') {
    return headerLike.get(name) ?? undefined;
  }

  const record = headers as Record<string, string | string[] | number | undefined>;
  const target = name.toLowerCase();
  for (const key of Object.keys(record)) {
    if (key.toLowerCase() === target) {
      const value = record[key];
      if (Array.isArray(value)) return value[0];
      return value === undefined ? undefined : String(value);
    }
  }
  return undefined;
}

function parseNonNegativeInteger(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) return undefined;
  return parsed;
}

function parseNonNegativeNumber(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return parsed;
}

/** Mengurai header `X-AI-*` secara case-insensitive; nilai tidak valid diabaikan. */
export function parseAiUsageHeaders(headers: AiHeaderSource): AiUsageMetadata {
  const result: AiUsageMetadata = {};

  const modelVersion = readHeader(headers, 'x-ai-model-version')?.trim();
  if (modelVersion) {
    result.modelVersion = modelVersion;
  }

  const inputTokens = parseNonNegativeInteger(readHeader(headers, 'x-ai-usage-input-tokens'));
  if (inputTokens !== undefined) {
    result.inputTokens = inputTokens;
  }

  const outputTokens = parseNonNegativeInteger(readHeader(headers, 'x-ai-usage-output-tokens'));
  if (outputTokens !== undefined) {
    result.outputTokens = outputTokens;
  }

  const costUsd = parseNonNegativeNumber(readHeader(headers, 'x-ai-cost-usd'));
  if (costUsd !== undefined) {
    result.costUsd = costUsd;
  }

  return result;
}

/** Membersihkan record pemakaian AI dari nilai tidak valid sebelum dicatat. */
export function sanitizeAiUsageRecord(record: AiUsageRecord | undefined | null): AiUsageRecord {
  if (!record || typeof record !== 'object') return {};

  const sanitized: AiUsageRecord = {};

  if (typeof record.modelVersion === 'string' && record.modelVersion.trim().length > 0) {
    sanitized.modelVersion = record.modelVersion.trim();
  }

  if (
    typeof record.inputTokens === 'number' &&
    Number.isFinite(record.inputTokens) &&
    record.inputTokens >= 0
  ) {
    sanitized.inputTokens = Math.trunc(record.inputTokens);
  }

  if (
    typeof record.outputTokens === 'number' &&
    Number.isFinite(record.outputTokens) &&
    record.outputTokens >= 0
  ) {
    sanitized.outputTokens = Math.trunc(record.outputTokens);
  }

  if (
    typeof record.costUsd === 'number' &&
    Number.isFinite(record.costUsd) &&
    record.costUsd >= 0
  ) {
    sanitized.costUsd = record.costUsd;
  }

  if (
    typeof record.latencyMs === 'number' &&
    Number.isFinite(record.latencyMs) &&
    record.latencyMs >= 0
  ) {
    sanitized.latencyMs = record.latencyMs;
  }

  if (typeof record.success === 'boolean') {
    sanitized.success = record.success;
  }

  if (typeof record.errorCode === 'string' && record.errorCode.trim().length > 0) {
    sanitized.errorCode = record.errorCode.trim();
  }

  return sanitized;
}

/** Field log `snake_case` untuk pemakaian AI (tanpa isi CV/pesan pengguna). */
export function aiUsageLogFields(
  record: AiUsageRecord | AiUsageMetadata | undefined | null,
): Record<string, string | number> {
  const fields: Record<string, string | number> = {};
  if (!record) return fields;

  if (typeof record.modelVersion === 'string' && record.modelVersion.trim().length > 0) {
    fields.model_version = record.modelVersion.trim();
  }
  if (typeof record.inputTokens === 'number' && Number.isFinite(record.inputTokens)) {
    fields.input_tokens = record.inputTokens;
  }
  if (typeof record.outputTokens === 'number' && Number.isFinite(record.outputTokens)) {
    fields.output_tokens = record.outputTokens;
  }
  if (typeof record.costUsd === 'number' && Number.isFinite(record.costUsd)) {
    fields.cost_usd = record.costUsd;
  }

  return fields;
}
