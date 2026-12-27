declare global {
  namespace Express {
    interface Request {
      requestId: string;
      validated?: Partial<Record<'body' | 'query' | 'params', unknown>>;
    }
  }
}

export {};
