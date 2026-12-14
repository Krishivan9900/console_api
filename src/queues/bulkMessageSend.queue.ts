import { Queue } from 'bullmq';
import { getRedisQueueConnection } from '@surefy/config/redis.config'
import { BulkSendMessageDto } from '@surefy/console/interfaces/message.interface';

export interface BulkMessageSendJobData {
  userId: string;
  messages: BulkSendMessageDto[];
}

let queue: Queue<BulkMessageSendJobData> | undefined;

export function getBulkMessageSendQueue(): Queue<BulkMessageSendJobData> {
  if (!queue) {
    queue = new Queue<BulkMessageSendJobData>('bulk-message-send', {
      connection: getRedisQueueConnection(),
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
