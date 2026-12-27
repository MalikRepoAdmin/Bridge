import { Router } from 'express';
import type { MetricsRegistry } from '@bridge/shared';

export function metricsRouter(registry: MetricsRegistry): Router {
  const router = Router();

  router.get('/metrics', (req, res) => {
    res.setHeader('X-Request-ID', req.requestId);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const wantsJson =
      req.query.format === 'json' ||
      req.accepts(['text/plain', 'application/json']) === 'application/json';

    if (wantsJson) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(200).send(JSON.stringify(registry.snapshot()));
      return;
    }

    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(200).send(registry.toPrometheus());
  });

  return router;
}
