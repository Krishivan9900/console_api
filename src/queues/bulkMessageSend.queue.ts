import { createQueue } from './factory';
import { BulkSendMessageDto } from '@surefy/console/interfaces/message.interface';

export interface BulkMessageSendJobData {
  userId: string;
  messages: BulkSendMessageDto[];
}

export const bulkMessageSendQueue = createQueue<BulkMessageSendJobData>('bulk-message-send', {

    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 8000, // Start with 5 seconds
    },
    removeOnComplete: {
      age: 24 * 3600, // Keep completed jobs for 24 hours
      count: 100, // Keep max 100 completed jobs
    },
    removeOnFail: {
      age: 7 * 24 * 3600, // Keep failed jobs for 7 days
    },
});

bulkMessageSendQueue.on('error', (error) => {
  console.error('Bulk Message Send Queue Error:', error.message);
});
