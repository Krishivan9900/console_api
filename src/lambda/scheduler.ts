import type { Context } from 'aws-lambda';
import { initializeEnvironment } from './bootstrap';

export async function handler(_event: unknown, context: Context) {
  context.callbackWaitsForEmptyEventLoop = false;
  await initializeEnvironment();
  const scheduler = (await import('../app/services/campaignScheduler.service')).default;
  await scheduler.checkScheduledCampaigns();
}
