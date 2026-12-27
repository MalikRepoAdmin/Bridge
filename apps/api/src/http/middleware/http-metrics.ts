import type { NextFunction, Request, Response } from 'express';
import type { AlertManager, MetricsRegistry } from '@bridge/shared';

export interface HttpObservabilityOptions {
  registry: MetricsRegistry;
  alerts?: AlertManager;
}

function resolveRouteLabel(req: Request): string {
  const route = req.route as { path?: unknown } | undefined;
  if (route && typeof route.path === 'string' && route.path.length > 0) {
    return `${req.baseUrl ?? ''}${route.path}` || '/';
  }
  return 'unmatched';
}

/**
 * Mencatat metrik latensi & galat API serta mengevaluasi alert laju galat
 * (NFR-OBS-01..03, TRD-00 §9). Label `route` memakai pola route Express agar
 * kardinalitas metrik tetap rendah dan tidak membocorkan ID/query.
 */
export function httpObservabilityMiddleware(options: HttpObservabilityOptions) {
  const { registry, alerts } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = typeof req.receivedAt === 'number' ? req.receivedAt : Date.now();

    res.once('finish', () => {
      const statusCode = res.statusCode;
      const durationMs = Math.max(0, Date.now() - startedAt);
      const route = resolveRouteLabel(req);

      // Scrape /metrics tidak dihitung agar tidak menggelembungkan statistik.
      if (route === '/metrics') {
        return;
      }

      const method = req.method.toUpperCase();
      registry.increment('bridge_api_requests_total', {
        method,
        route,
        status_code: statusCode,
      });
      registry.observe(
        'bridge_api_request_duration_seconds',
        { method, route },
        durationMs / 1000,
      );

      const isError = statusCode >= 500;
      if (isError) {
        registry.increment('bridge_api_errors_total', {
          method,
          route,
          status_code: statusCode,
        });
      }

      if (alerts) {
        alerts.recordRequestOutcome({ isError });
        registry.setGauge('bridge_api_error_rate', {}, alerts.getErrorRate());
      }
    });

    next();
  };
}
