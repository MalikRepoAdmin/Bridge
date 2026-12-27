import { Router } from 'express';

export function healthRouter(appName: string): Router {
  const router = Router();

  router.get('/health', (req, res) => {
    res.status(200).json({
      status: 'ok',
      service: appName,
      timestamp: new Date().toISOString(),
      request_id: req.requestId,
    });
  });

  return router;
}
