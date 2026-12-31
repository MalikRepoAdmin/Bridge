import { AI_ENDPOINTS, type AiClient } from '@bridge/shared';
import type { AgentAiClient } from '@bridge/core/agent';

/**
 * Adapter call ke backend-ai `POST /internal/v1/agent/propose` (TRD-12 §5.1,
 * TRD-16 §4.3). Payload & respons tetap mentah di sini; validasi skema
 * dilakukan di `@bridge/core/agent` agar guardrail terpusat di backend-api.
 */
export function createAiAgentProposer(getAiClient: () => AiClient): AgentAiClient {
  return {
    async propose(input, context) {
      const response = await getAiClient().post<unknown>(
        AI_ENDPOINTS.agentPropose,
        input,
        {
          task: 'agent_propose',
          ...(context.requestId ? { requestId: context.requestId } : {}),
          ...(context.signal ? { signal: context.signal } : {}),
        },
      );
      return {
        data: response.data,
        ...(response.usage ? { usage: response.usage } : {}),
      };
    },
  };
}
