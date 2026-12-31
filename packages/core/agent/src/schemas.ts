import { z } from 'zod';
import { AGENT_ACTION_STATES } from './types.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const AgentRunRequestSchema = z
  .object({
    purpose: z.string().trim().min(1, 'purpose wajib diisi').max(255),
    message: z.string().trim().min(1, 'message wajib diisi').max(20_000),
  })
  .strict();

export const AgentActionListQuerySchema = z.object({
  state: z.enum(AGENT_ACTION_STATES).optional(),
  run_id: z
    .string()
    .regex(UUID_PATTERN, 'run_id harus berupa UUID yang valid')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const AgentActionIdParamsSchema = z.object({
  id: z.string().regex(UUID_PATTERN, 'ID harus berupa UUID yang valid'),
});

export const AgentProposeResponseSchema = z.object({
  model_version: z.string().trim().min(1),
  proposals: z
    .array(
      z.object({
        tool_name: z.string().trim().min(1),
        arguments: z.record(z.string(), z.unknown()),
      }),
    )
    .max(100),
});
