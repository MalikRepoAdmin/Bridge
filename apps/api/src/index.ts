import { loadConfig } from '@bridge/config';
import { createLazyTaskQueue } from '@bridge/queue';
import { createApp, createLogger, createTaskLogger } from './app.js';

const env = loadConfig();
const logger = createLogger(env);
const taskQueue = createLazyTaskQueue({
  redisUrl: env.REDIS_URL,
  logger: createTaskLogger(logger),
});
const app = createApp(env, { taskQueue });

const server = app.listen(env.PORT, () => {
  logger.info({ event: 'server_started', port: env.PORT }, 'server_started');
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ event: 'server_shutting_down', signal }, 'server_shutting_down');

  server.close(async (err) => {
    try {
      await taskQueue.close();
    } catch (closeErr) {
      logger.error({ err: closeErr }, 'task_queue_close_error');
    }

    if (err) {
      logger.error({ err }, 'server_close_error');
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.on('error', (err) => {
  logger.error({ err }, 'server_error');
  process.exit(1);
});
