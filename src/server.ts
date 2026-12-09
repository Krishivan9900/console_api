import createBaseApp from '@surefy/server';
import ApiRoute from '@surefy/console/routes/api.route';
import CampaignSchedulerService from '@surefy/console/services/campaignScheduler.service';

// Only start the HTTP server and scheduler outside worker and Lambda modes.
if (
  process.env.WORKER_MODE !== 'true' &&
  process.env.LAMBDA_MODE !== 'true'
) {
  // Start the campaign scheduler
  CampaignSchedulerService.start();

  createBaseApp([{ basePath: '/v1', route: ApiRoute }]);
} else if (process.env.WORKER_MODE === 'true') {
  console.log('Worker mode detected - skipping server startup');
} else {
  console.log('Lambda mode detected - skipping server startup');
}
