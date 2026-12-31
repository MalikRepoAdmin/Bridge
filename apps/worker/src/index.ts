import { loadWorkerConfig } from '@bridge/config';
import { createEmailWorkerRuntime } from './email-runtime.js';
import { createWorkerHandlersRuntime } from './handlers.js';
import { createWorkerLogger, errorLogFields } from './logger.js';
import { createWorkerRuntime } from './runtime.js';

async function main(): Promise<void> {
  const env = loadWorkerConfig();
  const logger = createWorkerLogger(env);
  const handlerRuntime = createWorkerHandlersRuntime({ env, logger });
  const riskScheduler = handlerRuntime.createRiskScheduler();
  const runtime = createWorkerRuntime({
    env,
    handlers: handlerRuntime.handlers,
    logger,
  });
  const emailRuntime = createEmailWorkerRuntime({ env, logger });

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
    riskScheduler?.stop();

    void emailRuntime
      .stop(reason)
      .catch((err: unknown) => {
        logger.warn(
          {
            event: 'email_worker_stop_error',
            reason,
            ...errorLogFields(err),
          },
          'Gagal menghentikan email worker secara bersih',
        );
      })
      .then(() => runtime.stop(reason))
      .then(() => handlerRuntime.close())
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
    try {
      emailRuntime.start();
    } catch (err) {
      logger.error(
        {
          event: 'email_worker_start_failed',
          ...errorLogFields(err),
        },
        'Email worker gagal dijalankan; worker utama tetap berjalan',
      );
    }
    if (riskScheduler && env.NODE_ENV !== 'test') {
      riskScheduler.start();
    }
  } catch (err) {
    logger.fatal(
      { event: 'worker_start_failed', ...errorLogFields(err) },
      'Worker gagal dijalankan',
    );
    riskScheduler?.stop();
    await emailRuntime.stop('startup_failed').catch(() => undefined);
    await runtime.stop('startup_failed').catch(() => undefined);
    await handlerRuntime.close().catch(() => undefined);
    process.exitCode = 1;
  }
}

void main();
