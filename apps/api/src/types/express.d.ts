import type { PublicUser } from '@bridge/auth';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      receivedAt: number;
      validated?: Partial<Record<'body' | 'query' | 'params', unknown>>;
      user?: PublicUser;
    }
  }
}

export {};
