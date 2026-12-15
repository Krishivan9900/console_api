"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBulkMessageSendQueue = getBulkMessageSendQueue;
const bullmq_1 = require("bullmq");
const redis_config_1 = require("../../library/surefy/src/config/redis.config.js");
let queue;
function getBulkMessageSendQueue() {
    if (!queue) {
        queue = new bullmq_1.Queue('bulk-message-send', {
            connection: (0, redis_config_1.getRedisQueueConnection)(),
            defaultJobOptions: {
                attempts: 3,
                backoff: {
                    type: 'exponential',
                    delay: 8000,
                },
                removeOnComplete: {
                    age: 24 * 3600,
                    count: 100,
                },
                removeOnFail: {
                    age: 7 * 24 * 3600,
                },
            },
        });
        queue.on('error', () => undefined);
    }
    return queue;
}
