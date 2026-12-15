"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRedisQueueConnection = getRedisQueueConnection;
exports.getRedisWorkerConnection = getRedisWorkerConnection;
require("dotenv/config");
const ioredis_1 = __importDefault(require("ioredis"));
const baseRedisConfig = {
    lazyConnect: true,
    connectTimeout: 5000,
    enableReadyCheck: false,
    retryStrategy: times => Math.min(times * 100, 3000),
};
let producerConnection;
let workerConnection;
let lastErrorLoggedAt = 0;
function createRedisConnection(maxRetriesPerRequest) {
    const options = {
        ...baseRedisConfig,
        maxRetriesPerRequest,
    };
    const url = process.env.REDIS_URL || process.env.UPSTASH_REDIS_URL;
    let connection;
    if (url) {
        connection = new ioredis_1.default(url, options);
    }
    else {
        const host = process.env.REDIS_HOST;
        if (!host && process.env.LAMBDA_MODE === 'true') {
            throw new Error('Configure REDIS_URL or REDIS_HOST before using BullMQ in Lambda.');
        }
        connection = new ioredis_1.default({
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
        if (now - lastErrorLoggedAt < 30000)
            return;
        lastErrorLoggedAt = now;
        console.error('Redis connection error:', error.message);
    });
    return connection;
}
/** Shared producer connection; created only when a BullMQ queue is first used. */
function getRedisQueueConnection() {
    if (!producerConnection) {
        producerConnection = createRedisConnection(1);
    }
    return producerConnection;
}
/** BullMQ workers require a connection that retries requests indefinitely. */
function getRedisWorkerConnection() {
    if (!workerConnection) {
        workerConnection = createRedisConnection(null);
    }
    return workerConnection;
}
exports.default = baseRedisConfig;
