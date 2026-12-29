import type { Logger } from 'pino';
import type { WorkerEnv } from '@bridge/config';
import { createDatabaseClient, type DatabaseClient } from '@bridge/database';
import {
  createEmailDeliveryProcessor,
  createEmailProviderFromEnv,
  createPrismaNotificationRepository,
  type EmailProvider,
  type NotificationRepository,
} from '@bridge/notifications';
import {
  createEmailDeliveryWorker,
  EMAIL_DELIVERY_QUEUE_NAME,
  type EmailDeliveryWorkerHandle,
  type EmailDeliveryWorkerOptions,
} from '@bridge/queue';
import { createTaskLoggerAdapter, errorLogFields } from './logger.js';

export interface EmailWorkerRuntimeOptions {
  env: WorkerEnv;
  logger: Logger;
  queueName?: string;
  concurrency?: number;
  provider?: EmailProvider;
  repository?: NotificationRepository;
  createDatabase?: (options: { connectionString: string }) => DatabaseClient;
  createWorker?: (options: EmailDeliveryWorkerOptions) => EmailDeliveryWorkerHandle;
}

export interface EmailWorkerRuntime {
  readonly queueName: string;
  start(): void;
  stop(reason?: string): Promise<void>;
}

/**
 * Runtime worker pengiriman email asinkron (`bridge-email`, TRD-14 §4) untuk
 * `apps/worker`: memproses job email dari outbox `apps/api`, mengirim lewat
 * Brevo/SMTP, memperbarui status baris `notifications`, dan retry singkat.
 */
export function createEmailWorkerRuntime(
  options: EmailWorkerRuntimeOptions,
): EmailWorkerRuntime {
  const { env, logger } = options;
  const queueName = options.queueName ?? EMAIL_DELIVERY_QUEUE_NAME;
  const concurrency = options.concurrency ?? 2;
  const taskLogger = createTaskLoggerAdapter(logger);
  const workerFactory = options.createWorker ?? createEmailDeliveryWorker;

  let handle: EmailDeliveryWorkerHandle | null = null;
  let prisma: DatabaseClient | null = null;
  let started = false;

  return {
    queueName,

    start(): void {
      if (started) return;
      started = true;

      let repository = options.repository;
      if (!repository && env.DATABASE_URL) {
        prisma = (options.createDatabase ?? createDatabaseClient)({
          connectionString: env.DATABASE_URL,
        });
        repository = createPrismaNotificationRepository(prisma);
      }

      const provider = options.provider ?? createEmailProviderFromEnv(env);
      const deliver = createEmailDeliveryProcessor({
        provider,
        ...(repository ? { repository } : {}),
        logger: taskLogger,
        now: () => new Date(),
      });

      handle = workerFactory({
        redisUrl: env.REDIS_URL,
        queueName,
        concurrency,
        deliver,
        logger: taskLogger,
      });

      logger.info(
        {
          event: 'email_worker_started',
          queue: queueName,
          concurrency,
          database_enabled: Boolean(repository),
        },
        'Email worker berhasil dijalankan',
      );
    },

    async stop(reason = 'manual'): Promise<void> {
      if (handle) {
        try {
          await handle.close();
        } finally {
          handle = null;
        }
      }

      if (prisma) {
        const client = prisma;
        prisma = null;
        await client.$disconnect().catch((err: unknown) => {
          logger.warn(
            {
              event: 'email_worker_database_close_error',
              queue: queueName,
              ...errorLogFields(err),
            },
            'Gagal menutup koneksi database email worker',
          );
        });
      }

      if (started) {
        started = false;
        logger.info(
          {
            event: 'email_worker_stopped',
            queue: queueName,
            reason,
          },
          'Email worker berhenti bersih',
        );
      }
    },
  };
}
