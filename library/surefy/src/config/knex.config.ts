import { Knex } from 'knex'
import path from 'node:path'
import dotenv from 'dotenv'

export const basePath = path.resolve(__dirname, '../../../../')

dotenv.config({
  path: path.join(basePath, '.env'),
})


const databaseUrl = process.env.DATABASE_URL || ''
const requiresSsl = process.env.DATABASE_SSL === 'true' || /\.render\.com(?:[:/]|$)/i.test(databaseUrl)

const connection: Knex.StaticConnectionConfig = {
  connectionString: databaseUrl,
  ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
}

const config: Record<string, Knex.Config> = {
  development: {
    client: 'pg',
    debug: false,
    connection,
    acquireConnectionTimeout: 10000,

    migrations: {
      directory: path.join(basePath, 'src/database/migrations'),
    },

    seeds: {
      directory: path.join(basePath, 'src/database/seeds'),
    },

    pool: {
      min: 0,
      max: 5,
      idleTimeoutMillis: 30000,
      createTimeoutMillis: 10000,
    },
  },

  production: {
    client: 'pg',
    debug: false,
    connection,
    acquireConnectionTimeout: 10000,

    migrations: {
      directory: path.join(basePath, 'src/database/migrations'),
    },

    seeds: {
      directory: path.join(basePath, 'src/database/seeds'),
    },

    pool: {
      min: 0,
      max: 2,
      idleTimeoutMillis: 30000,
      createTimeoutMillis: 10000,
    },
  },
}

export default config