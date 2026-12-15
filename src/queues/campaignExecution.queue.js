"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCampaignExecutionQueue = getCampaignExecutionQueue;
const bullmq_1 = require("bullmq");
const redis_config_1 = require("../../library/surefy/src/config/redis.config.js");
let queue;
function getCampaignExecutionQueue() {
    if (!queue) {
        queue = new bullmq_1.Queue('campaign-execution', {
            connection: (0, redis_config_1.getRedisQueueConnection)(),
            defaultJobOptions: {
                attempts: 3,
                backoff: {
                    type: 'exponential',
                    delay: 10000,
                },
                removeOnComplete: {
                    age: 48 * 3600,
                    count: 200,
                },
                removeOnFail: {
                    age: 14 * 24 * 3600,
                },
            },
        });
        queue.on('error', () => undefined);
    }
    return queue;
}
