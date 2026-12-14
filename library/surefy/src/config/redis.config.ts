import 'dotenv/config';
import Redis, { RedisOptions } from 'ioredis';

const baseRedisConfig: RedisOptions = {
  lazyConnect: true,
  connectTimeout: 5000,
  enableReadyCheck: false,
  retryStrategy: times => Math.min(times * 100, 3000),
};

let producerConnection: Redis | undefined;
let workerConnection: Redis | undefined;
let lastErrorLoggedAt = 0;

function createRedisConnection(maxRetriesPerRequest: number | null): Redis {
  const options: RedisOptions = {
    ...baseRedisConfig,
    maxRetriesPerRequest,
  };
  const url = process.env.REDIS_URL || process.env.UPSTASH_REDIS_URL;
  let connection: Redis;

  if (url) {
    connection = new Redis(url, options);
  } else {
    const host = process.env.REDIS_HOST;
    if (!host && process.env.LAMBDA_MODE === 'true') {
      throw new Error('Configure REDIS_URL or REDIS_HOST before using BullMQ in Lambda.');
    }

    connection = new Redis({
      ...options,
      host: host || 'localhost',
      port: Number(process.env.REDIS_PORT || 6379),
      password: process.env.REDIS_PASSWORD || undefined,
      db: Number(process.env.REDIS_DB || 0),
      ...(process.env.REDIS_TLS === 'true' ? { tls: {} } : {}),
    });
  }

  connection.on('ready', () => console.log('Redis connection ready'));
  connection.on('error', error => {
    const now = Date.now();
    if (now - lastErrorLoggedAt < 30000) return;
    lastErrorLoggedAt = now;
    console.error('Redis connection error:', error.message);
  });

  return connection;
}

/** Shared producer connection; created only when a BullMQ queue is first used. */
export function getRedisQueueConnection(): Redis {
  if (!producerConnection) {
    producerConnection = createRedisConnection(1);
  }
  return producerConnection;
}

/** BullMQ workers require a connection that retries requests indefinitely. */
export function getRedisWorkerConnection(): Redis {
  if (!workerConnection) {
    workerConnection = createRedisConnection(null);
  }
  return workerConnection;
}

export default baseRedisConfig;
