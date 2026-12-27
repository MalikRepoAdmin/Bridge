export * from '../generated/prisma/client.js';
export {
  createDatabaseClient,
  getDatabaseClient,
  disconnectDatabase,
  type CreateDatabaseClientOptions,
  type DatabaseClient,
} from './client.js';
