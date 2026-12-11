import 'dotenv/config';
import createApp from './app';
import db from './database';
import CampaignSchedulerService from './app/services/campaignScheduler.service';

async function start() {
  if (process.env.WORKER_MODE === 'true') return;
  await db.raw('SELECT 1');
  const port = Number(process.env.PORT || 8000);
  createApp().listen(port, () => console.log('Console API listening on port', port));
  if (process.env.CAMPAIGN_SCHEDULER_ENABLED !== 'false') CampaignSchedulerService.start();
}

start().catch(error => {
  console.error('Server startup failed:', error.message);
  process.exitCode = 1;
});
