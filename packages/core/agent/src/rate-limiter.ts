export const DEFAULT_AGENT_RUN_RATE_LIMIT_MAX_REQUESTS = 20;
export const DEFAULT_AGENT_RUN_RATE_LIMIT_WINDOW_SECONDS = 900;

export interface AgentRunRateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
}

export interface AgentRunRateLimiter {
  consume(userId: string): Promise<AgentRunRateLimitDecision>;
}

export function buildAgentRunRateLimitKey(userId: string): string {
  const normalized = userId.trim() || 'unknown';
  return `agent_run_rl:${normalized}`;
}
