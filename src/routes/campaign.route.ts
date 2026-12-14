import CampaignModel from '../app/models/campaign.model';
import { AuthRequest } from '@surefy/middleware/auth.middleware';
import { Router } from 'express';
import { uploadMediaMiddleware } from '@surefy/middleware/upload.middleware';
import CampaignController from '@surefy/console/http/controllers/campaign.controller';
import { checkPlanLimit } from "@surefy/console/app/middleware/plan.middleware"
import campaignController from '@surefy/console/http/controllers/campaign.controller';

const CampaignRoute = Router();
CampaignRoute.param('id', async (req: AuthRequest, res, next, id) => {
  try {
    const campaign = await CampaignModel.findById(id);
    if (!campaign || campaign.deleted_at || campaign.user_id !== req.userId || campaign.company_id !== req.companyId) { res.status(404).json({ success: false, message: 'Campaign not found' }); return; }
    next();
  } catch (error) { next(error); }
});
CampaignRoute.param('userId', (req: AuthRequest, res, next, userId) => {
  if (userId !== req.userId) { res.status(403).json({ success: false, message: 'Only your own campaigns are accessible' }); return; }
  next();
});

// All campaign endpoints require authentication (applied at route group level)

// Campaign CRUD
CampaignRoute.post('/', checkPlanLimit('Campaign'), CampaignController.createCampaign);
CampaignRoute.get('/', CampaignController.getCampaigns);
CampaignRoute.get('/:id', CampaignController.getCampaignById);
CampaignRoute.delete('/:id', CampaignController.deleteCampaign);

// Campaign actions
CampaignRoute.post('/:id/start', CampaignController.startCampaign);
CampaignRoute.post('/:id/pause', CampaignController.pauseCampaign);
CampaignRoute.post('/:id/resume', CampaignController.resumeCampaign);
CampaignRoute.post('/:id/test', CampaignController.testCampaign);
CampaignRoute.get('/user/:userId',campaignController.getUsersCampaigns)

// Campaign stats
CampaignRoute.get('/:id/stats', CampaignController.getCampaignStats);
CampaignRoute.get("/:id/messages", CampaignController.getCampaignMessagesInfo)
CampaignRoute.get('/:id/buttonOnClicks',CampaignController.getCampaignButtonClicks)
CampaignRoute.get('/:id/progress', CampaignController.getCampaignProgress);

// Media upload
CampaignRoute.post('/upload-media', uploadMediaMiddleware, CampaignController.uploadMedia);

export default CampaignRoute;
