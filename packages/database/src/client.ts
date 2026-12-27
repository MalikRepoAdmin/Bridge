import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type DatabaseClient = PrismaClient;

export interface CreateDatabaseClientOptions {
  connectionString?: string;
  schema?: string;
}

export function createDatabaseClient(options: CreateDatabaseClientOptions = {}): DatabaseClient {
  const connectionString = options.connectionString ?? process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('DATABASE_URL belum diset. Salin packages/database/.env.example menjadi .env.');
  }

  const adapter = new PrismaPg(
    { connectionString },
    options.schema ? { schema: options.schema } : undefined,
  );

  return new PrismaClient({ adapter });
}

let sharedClient: DatabaseClient | undefined;

export function getDatabaseClient(): DatabaseClient {
  if (!sharedClient) {
    sharedClient = createDatabaseClient();
  }
  return sharedClient;
}

export async function disconnectDatabase(): Promise<void> {
  if (!sharedClient) return;
  const client = sharedClient;
  sharedClient = undefined;
  await client.$disconnect();
}
