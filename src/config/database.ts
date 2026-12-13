import type { Knex } from 'knex';
import dotenv from 'dotenv';

if (!process.env.AWS_LAMBDA_FUNCTION_NAME) dotenv.config();

export const databaseConfig: Knex.Config = {
  client: 'pg',
  connection: {
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'false' ? false : {
      rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false',
      ...(process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT.replace(/\\n/g, '\n') } : {}),
    },
    connectionTimeoutMillis: 5000,
    statement_timeout: 20000,
  },
  acquireConnectionTimeout: 8000,
  pool: {
    min: 0,
    max: Number(process.env.DB_POOL_MAX || (process.env.AWS_LAMBDA_FUNCTION_NAME ? 2 : 5)),
    idleTimeoutMillis: 1000,
    reapIntervalMillis: 1000,
    createTimeoutMillis: 8000,
  },
};
