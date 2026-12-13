import { createQueue } from './factory';

export interface CampaignExecutionJobData {
  campaignId: string;
  companyId: string;
  userId: string;
}

export const campaignExecutionQueue = createQueue<CampaignExecutionJobData>('campaign-execution', {

    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 10000, // Start with 10 seconds
    },
    removeOnComplete: {
      age: 48 * 3600, // Keep completed jobs for 48 hours
      count: 200, // Keep max 200 completed jobs
    },
    removeOnFail: {
      age: 14 * 24 * 3600, // Keep failed jobs for 14 days
    },
});

campaignExecutionQueue.on('error', (error) => {
  console.error('Campaign Execution Queue Error:', error.message);
});
