import {
  DEFAULT_AGENT_RUN_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_AGENT_RUN_RATE_LIMIT_WINDOW_SECONDS,
  buildAgentRunRateLimitKey,
  type AgentRunRateLimitDecision,
  type AgentRunRateLimiter,
} from '@bridge/core/agent';

export interface InMemoryAgentRunRateLimiterOptions {
  maxRequests?: number;
  windowSeconds?: number;
  now?: () => Date;
}

interface Entry {
  count: number;
  expiresAtMs: number;
}

export class InMemoryAgentRunRateLimiter implements AgentRunRateLimiter {
  private readonly entries = new Map<string, Entry>();
  private readonly maxRequests: number;
  private readonly windowSeconds: number;
  private readonly now: () => Date;

  constructor(options: InMemoryAgentRunRateLimiterOptions = {}) {
    this.maxRequests =
      options.maxRequests ?? DEFAULT_AGENT_RUN_RATE_LIMIT_MAX_REQUESTS;
    this.windowSeconds =
      options.windowSeconds ?? DEFAULT_AGENT_RUN_RATE_LIMIT_WINDOW_SECONDS;
    this.now = options.now ?? (() => new Date());
  }

  async consume(userId: string): Promise<AgentRunRateLimitDecision> {
    const key = buildAgentRunRateLimitKey(userId);
    const currentMs = this.now().getTime();
    let entry = this.entries.get(key);
    if (!entry || entry.expiresAtMs <= currentMs) {
      entry = {
        count: 0,
        expiresAtMs: currentMs + this.windowSeconds * 1000,
      };
    }
    entry.count += 1;
    this.entries.set(key, entry);
    return {
      allowed: entry.count <= this.maxRequests,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - entry.count),
      resetAt: new Date(entry.expiresAtMs),
      retryAfterSeconds: Math.max(1, Math.ceil((entry.expiresAtMs - currentMs) / 1000)),
    };
  }
}

export function createInMemoryAgentRunRateLimiter(
  options: InMemoryAgentRunRateLimiterOptions = {},
): InMemoryAgentRunRateLimiter {
  return new InMemoryAgentRunRateLimiter(options);
}
