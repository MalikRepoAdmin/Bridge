import { z } from 'zod';
import {
  AGENT_FORBIDDEN_TOOL_NAMES,
  AGENT_TOOL_NAMES,
  type AgentRiskClass,
  type AgentToolDefinition,
  type AgentToolMetadata,
  type AgentToolName,
} from '../src/types.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_JSON_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const JOB_TYPES = ['full_time', 'part_time', 'contract', 'internship', 'freelance'] as const;

const uuidSchema = z.string().trim().regex(UUID_PATTERN, 'Harus berupa UUID yang valid');
const emptyArgsSchema = z.object({}).strict();

const getCvSummaryArgsSchema = z.object({ cv_id: uuidSchema }).strict();
const searchOpenJobsArgsSchema = z
  .object({
    query: z.string().trim().max(255).optional(),
    location: z.string().trim().max(255).optional(),
    job_type: z.enum(JOB_TYPES).optional(),
  })
  .strict();
const getJobDetailArgsSchema = z.object({ job_id: uuidSchema }).strict();
const getSkillGapArgsSchema = z.object({ job_id: uuidSchema }).strict();
const getMatchSummaryArgsSchema = z.object({ job_id: uuidSchema }).strict();
const createCoverLetterDraftArgsSchema = z
  .object({ job_id: uuidSchema, cv_id: uuidSchema })
  .strict();
const createApplicationDraftArgsSchema = z
  .object({ job_id: uuidSchema, cv_id: uuidSchema })
  .strict();
const createEvidenceRequestDraftArgsSchema = z
  .object({
    claim_id: uuidSchema,
    reference_name: z.string().trim().min(1).max(255),
    reference_email: z
      .string()
      .trim()
      .min(3)
      .max(320)
      .regex(EMAIL_PATTERN, 'Format email tidak valid'),
    message: z.string().max(2000).optional(),
  })
  .strict();
const sendApplicationArgsSchema = z
  .object({
    job_id: uuidSchema,
    cv_id: uuidSchema,
    cover_letter: z.string().max(10_000).optional(),
    draft_id: uuidSchema.optional(),
  })
  .strict();
const sendEvidenceRequestArgsSchema = z
  .object({ evidence_request_id: uuidSchema })
  .strict();

const uuidJson = { type: 'string', format: 'uuid', pattern: UUID_JSON_PATTERN };
const emailJson = { type: 'string', format: 'email' };

function objectJson(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

const AGENT_TOOL_DEFINITIONS: readonly AgentToolDefinition[] = [
  {
    name: 'get_my_profile',
    description: 'Membaca profil ringkas dan keterampilan pengguna yang sedang masuk.',
    riskClass: 'read',
    argumentsSchema: emptyArgsSchema,
    argumentsJsonSchema: objectJson({}),
  },
  {
    name: 'get_cv_summary',
    description: 'Membaca ringkasan CV milik pengguna yang sudah berhasil diproses.',
    riskClass: 'read',
    argumentsSchema: getCvSummaryArgsSchema,
    argumentsJsonSchema: objectJson({ cv_id: uuidJson }, ['cv_id']),
  },
  {
    name: 'search_open_jobs',
    description: 'Mencari lowongan berstatus open berdasarkan kata kunci, lokasi, atau jenis pekerjaan.',
    riskClass: 'read',
    argumentsSchema: searchOpenJobsArgsSchema,
    argumentsJsonSchema: objectJson({
      query: { type: 'string' },
      location: { type: 'string' },
      job_type: { type: 'string', enum: [...JOB_TYPES] },
    }),
  },
  {
    name: 'get_job_detail',
    description: 'Membaca detail lowongan berstatus open.',
    riskClass: 'read',
    argumentsSchema: getJobDetailArgsSchema,
    argumentsJsonSchema: objectJson({ job_id: uuidJson }, ['job_id']),
  },
  {
    name: 'get_skill_gap',
    description: 'Menghitung skill gap deterministik pengguna terhadap sebuah lowongan.',
    riskClass: 'read',
    argumentsSchema: getSkillGapArgsSchema,
    argumentsJsonSchema: objectJson({ job_id: uuidJson }, ['job_id']),
  },
  {
    name: 'get_my_applications',
    description: 'Melihat daftar lamaran dan status lamaran milik pengguna.',
    riskClass: 'read',
    argumentsSchema: emptyArgsSchema,
    argumentsJsonSchema: objectJson({}),
  },
  {
    name: 'get_match_summary',
    description: 'Melihat ringkasan skor matching pengguna untuk sebuah lowongan.',
    riskClass: 'read',
    argumentsSchema: getMatchSummaryArgsSchema,
    argumentsJsonSchema: objectJson({ job_id: uuidJson }, ['job_id']),
  },
  {
    name: 'create_cover_letter_draft',
    description: 'Membuat draf surat lamaran untuk lowongan tanpa mengirim lamaran.',
    riskClass: 'draft',
    argumentsSchema: createCoverLetterDraftArgsSchema,
    argumentsJsonSchema: objectJson(
      { job_id: uuidJson, cv_id: uuidJson },
      ['job_id', 'cv_id'],
    ),
  },
  {
    name: 'create_application_draft',
    description: 'Membuat draf autofill lamaran beserta diff untuk ditinjau pengguna tanpa mengirim.',
    riskClass: 'draft',
    argumentsSchema: createApplicationDraftArgsSchema,
    argumentsJsonSchema: objectJson(
      { job_id: uuidJson, cv_id: uuidJson },
      ['job_id', 'cv_id'],
    ),
  },
  {
    name: 'create_evidence_request_draft',
    description: 'Membuat draf permintaan bukti ke referensi tanpa mengirim email.',
    riskClass: 'draft',
    argumentsSchema: createEvidenceRequestDraftArgsSchema,
    argumentsJsonSchema: objectJson(
      {
        claim_id: uuidJson,
        reference_name: { type: 'string', minLength: 1 },
        reference_email: emailJson,
        message: { type: 'string' },
      },
      ['claim_id', 'reference_name', 'reference_email'],
    ),
  },
  {
    name: 'send_application',
    description: 'Mengirim lamaran ke lowongan setelah disetujui manusia (sensitive).',
    riskClass: 'sensitive',
    argumentsSchema: sendApplicationArgsSchema,
    argumentsJsonSchema: objectJson(
      {
        job_id: uuidJson,
        cv_id: uuidJson,
        cover_letter: { type: 'string' },
        draft_id: uuidJson,
      },
      ['job_id', 'cv_id'],
    ),
  },
  {
    name: 'send_evidence_request',
    description: 'Mengirim email permintaan bukti ke referensi setelah disetujui manusia (sensitive).',
    riskClass: 'sensitive',
    argumentsSchema: sendEvidenceRequestArgsSchema,
    argumentsJsonSchema: objectJson(
      { evidence_request_id: uuidJson },
      ['evidence_request_id'],
    ),
  },
];

export const AGENT_TOOL_REGISTRY: Readonly<Record<AgentToolName, AgentToolDefinition>> =
  Object.freeze(
    Object.fromEntries(
      AGENT_TOOL_DEFINITIONS.map((definition) => [definition.name, definition]),
    ) as Record<AgentToolName, AgentToolDefinition>,
  );

export { AGENT_TOOL_DEFINITIONS };

const FORBIDDEN_SET = new Set<string>(
  AGENT_FORBIDDEN_TOOL_NAMES.map((name) => name.toLowerCase()),
);

export function isForbiddenAgentTool(name: string): boolean {
  return FORBIDDEN_SET.has(name.trim().toLowerCase());
}

export function getAgentToolDefinition(name: string): AgentToolDefinition | undefined {
  const normalized = name.trim();
  if (!normalized || isForbiddenAgentTool(normalized)) return undefined;
  if (!(AGENT_TOOL_NAMES as readonly string[]).includes(normalized)) return undefined;
  return AGENT_TOOL_REGISTRY[normalized as AgentToolName];
}

export function isAgentToolAllowed(name: string): boolean {
  return getAgentToolDefinition(name) !== undefined;
}

/** Metadata alat untuk `backend-ai` (`/internal/v1/agent/propose`). */
export function listAgentToolMetadata(): AgentToolMetadata[] {
  return AGENT_TOOL_DEFINITIONS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    risk_class: tool.riskClass,
    arguments_schema: tool.argumentsJsonSchema,
  }));
}

export type AgentToolValidationResult =
  | {
      ok: true;
      tool: AgentToolDefinition;
      args: Record<string, unknown>;
    }
  | {
      ok: false;
      code: 'TOOL_NOT_ALLOWED' | 'INVALID_ARGUMENTS';
      message: string;
    };

/**
 * Validasi allowlist tertutup + argumen (Zod & JSON Schema di registry)
 * sebelum aksi dibuat (FR-AGT-01/03, AC-26).
 */
export function validateAgentToolArguments(
  name: string,
  rawArgs: unknown,
): AgentToolValidationResult {
  const normalized = typeof name === 'string' ? name.trim() : '';
  if (!normalized || isForbiddenAgentTool(normalized)) {
    return {
      ok: false,
      code: 'TOOL_NOT_ALLOWED',
      message: `Alat "${normalized || '(kosong)'}" tidak terdaftar atau dilarang`,
    };
  }

  const tool = getAgentToolDefinition(normalized);
  if (!tool) {
    return {
      ok: false,
      code: 'TOOL_NOT_ALLOWED',
      message: `Alat "${normalized}" tidak ada pada allowlist`,
    };
  }

  if (rawArgs === null || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    return {
      ok: false,
      code: 'INVALID_ARGUMENTS',
      message: 'Argumen alat harus berupa objek JSON',
    };
  }

  const parsed = tool.argumentsSchema.safeParse(rawArgs);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`)
      .join('; ');
    return {
      ok: false,
      code: 'INVALID_ARGUMENTS',
      message: details || 'Argumen alat tidak valid',
    };
  }

  const data = parsed.data;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return {
      ok: false,
      code: 'INVALID_ARGUMENTS',
      message: 'Argumen alat harus berupa objek JSON',
    };
  }

  return {
    ok: true,
    tool,
    args: data as Record<string, unknown>,
  };
}

export function riskClassOfTool(name: string): AgentRiskClass | undefined {
  return getAgentToolDefinition(name)?.riskClass;
}
