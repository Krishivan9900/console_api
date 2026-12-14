import knex from 'knex';
import dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env.DATABASE_URL || '';
const requiresSsl =
  process.env.DATABASE_SSL === 'true' ||
  /\.render\.com(?:[:/]|$)/i.test(databaseUrl);
const isLambda = process.env.LAMBDA_MODE === 'true';

if (!databaseUrl) {
  throw new Error('DATABASE_URL must be configured.');
}

const db = knex({
  client: 'pg',
  connection: {
    connectionString: databaseUrl,
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  },
  acquireConnectionTimeout: 10000,
  pool: {
    min: 0,
    max: isLambda ? 2 : 5,
    idleTimeoutMillis: 30000,
    createTimeoutMillis: 10000,
  },
});

export default db;
