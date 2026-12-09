import knex from 'knex';
import dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env.DATABASE_URL || '';
<<<<<<< HEAD
const requiresSsl = /\.render\.com(?:[:/]|$)/i.test(databaseUrl);
=======
const requiresSsl =
  process.env.DATABASE_SSL === 'true' ||
  /\.render\.com(?:[:/]|$)/i.test(databaseUrl);

if (!databaseUrl) {
  throw new Error('DATABASE_URL must be configured.');
}
>>>>>>> suresh-dev

const db = knex({
  client: 'pg',
  connection: {
    connectionString: databaseUrl,
<<<<<<< HEAD
    ...(requiresSsl
      ? { ssl: { rejectUnauthorized: false } }
      : {}),
=======
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
>>>>>>> suresh-dev
  },
  pool: {
    min: 0,
    max: 5,
    acquireTimeoutMillis: 10000,
  },
});

export default db;
