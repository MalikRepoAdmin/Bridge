import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError, type ErrorDetail } from '@bridge/shared';

type ValidationSource = 'body' | 'query' | 'params';
type ValidationSchemas = Partial<Record<ValidationSource, ZodType>>;

const SOURCES: readonly ValidationSource[] = ['body', 'query', 'params'];

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const validated: Partial<Record<ValidationSource, unknown>> = { ...(req.validated ?? {}) };

    for (const source of SOURCES) {
      const schema = schemas[source];
      if (!schema) continue;

      const result = schema.safeParse(req[source]);
      if (!result.success) {
        const details: ErrorDetail[] = result.error.issues.map((issue) => ({
          field: [source, ...issue.path.map(String)].join('.'),
          code: issue.code,
          message: issue.message,
        }));
        next(AppError.validation('Validasi input gagal', details));
        return;
      }

      validated[source] = result.data;
    }

    req.validated = validated;
    next();
  };
}
