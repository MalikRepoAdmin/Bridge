import { loadWorkerConfig } from '@bridge/config';
import { createWorkerHandlers } from './handlers.js';
import { createWorkerLogger, errorLogFields } from './logger.js';
import { createWorkerRuntime } from './runtime.js';

async function main(): Promise<void> {
  const env = loadWorkerConfig();
  const logger = createWorkerLogger(env);
  const runtime = createWorkerRuntime({
    env,
    handlers: createWorkerHandlers(),
    logger,
  });

  let shutdownRequested = false;

  function requestShutdown(reason: string, exitCode: number): void {
    if (shutdownRequested) {
      logger.warn(
        { event: 'worker_shutdown_duplicate', reason },
        'Permintaan shutdown berikutnya diabaikan',
      );
      return;
    }

    shutdownRequested = true;

    void runtime
      .stop(reason)
      .then(() => {
        logger.info(
          { event: 'worker_process_exit', reason, exit_code: exitCode },
          'Proses worker berhenti',
        );
        process.exitCode = exitCode;
      })
      .catch((err: unknown) => {
        logger.error(
          {
            event: 'worker_process_exit_error',
            reason,
            exit_code: 1,
            ...errorLogFields(err),
          },
          'Proses worker gagal berhenti bersih',
        );
        process.exitCode = 1;
      });
  }

  process.on('SIGTERM', () => requestShutdown('SIGTERM', 0));
  process.on('SIGINT', () => requestShutdown('SIGINT', 0));

  process.on('uncaughtException', (err) => {
    logger.fatal(
      { event: 'worker_uncaught_exception', ...errorLogFields(err) },
      'Terjadi uncaughtException pada worker',
    );
    requestShutdown('uncaughtException', 1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.fatal(
      { event: 'worker_unhandled_rejection', ...errorLogFields(reason) },
      'Terjadi unhandledRejection pada worker',
    );
    requestShutdown('unhandledRejection', 1);
  });

  try {
    await runtime.start();
  } catch (err) {
    logger.fatal(
      { event: 'worker_start_failed', ...errorLogFields(err) },
      'Worker gagal dijalankan',
    );
    await runtime.stop('startup_failed').catch(() => undefined);
    process.exitCode = 1;
  }
}

void main();
