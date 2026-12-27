import { loadConfig } from '@bridge/config';
import { createApp, createLogger } from './app.js';

const env = loadConfig();
const logger = createLogger(env);
const app = createApp(env);

const server = app.listen(env.PORT, () => {
  logger.info({ event: 'server_started', port: env.PORT }, 'server_started');
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ event: 'server_shutting_down', signal }, 'server_shutting_down');

  server.close((err) => {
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
