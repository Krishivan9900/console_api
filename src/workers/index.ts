import 'dotenv/config';
import { Worker } from 'bullmq';
import { redisConnection } from '@surefy/config/redis.config';
import { processExcelImport } from '../queues/processors/contactImport.processor';
import { processCampaignExecution } from '../queues/processors/campaignExecution.processor';
import { processBulkMessageSend } from '../queues/processors/bulkMessageSend.processor';

if (process.env.QUEUE_BACKEND === 'sqs') throw new Error('SQS jobs run through the Lambda handler, not npm run worker');
const workers = [
  new Worker('contact-import', processExcelImport, { connection: redisConnection, concurrency: 2 }),
  new Worker('campaign-execution', processCampaignExecution, { connection: redisConnection, concurrency: 1 }),
  new Worker('bulk-message-send', processBulkMessageSend, { connection: redisConnection, concurrency: 2 }),
];
for (const worker of workers) worker.on('error', error => console.error(worker.name, error.message));
async function shutdown() {
  await Promise.all(workers.map(worker => worker.close()));
  await redisConnection.quit();
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
console.log('Background workers started');
