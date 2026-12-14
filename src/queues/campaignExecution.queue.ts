import { Queue } from 'bullmq';
import { getRedisQueueConnection } from '@surefy/config/redis.config'

export interface CampaignExecutionJobData {
  campaignId: string;
  companyId: string;
  userId: string;
}

let queue: Queue<CampaignExecutionJobData> | undefined;

export function getCampaignExecutionQueue(): Queue<CampaignExecutionJobData> {
  if (!queue) {
    queue = new Queue<CampaignExecutionJobData>('campaign-execution', {
      connection: getRedisQueueConnection(),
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
