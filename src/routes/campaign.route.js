"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const campaign_model_1 = __importDefault(require("../app/models/campaign.model"));
const express_1 = require("express");
const upload_middleware_1 = require("../../library/surefy/src/middleware/upload.middleware.js");
const campaign_controller_1 = __importDefault(require("../app/http/controllers/campaign.controller.js"));
const plan_middleware_1 = require("../app/middleware/plan.middleware.js");
const campaign_controller_2 = __importDefault(require("../app/http/controllers/campaign.controller.js"));
const CampaignRoute = (0, express_1.Router)();
CampaignRoute.param('id', async (req, res, next, id) => {
    try {
        const campaign = await campaign_model_1.default.findById(id);
        if (!campaign || campaign.deleted_at || campaign.user_id !== req.userId || campaign.company_id !== req.companyId) {
            res.status(404).json({ success: false, message: 'Campaign not found' });
            return;
        }
        next();
    }
    catch (error) {
        next(error);
    }
});
CampaignRoute.param('userId', (req, res, next, userId) => {
    if (userId !== req.userId) {
        res.status(403).json({ success: false, message: 'Only your own campaigns are accessible' });
        return;
    }
    next();
});
// All campaign endpoints require authentication (applied at route group level)
// Campaign CRUD
CampaignRoute.post('/', (0, plan_middleware_1.checkPlanLimit)('Campaign'), campaign_controller_1.default.createCampaign);
CampaignRoute.get('/', campaign_controller_1.default.getCampaigns);
CampaignRoute.get('/:id', campaign_controller_1.default.getCampaignById);
CampaignRoute.delete('/:id', campaign_controller_1.default.deleteCampaign);
// Campaign actions
CampaignRoute.post('/:id/start', campaign_controller_1.default.startCampaign);
CampaignRoute.post('/:id/pause', campaign_controller_1.default.pauseCampaign);
CampaignRoute.post('/:id/resume', campaign_controller_1.default.resumeCampaign);
CampaignRoute.post('/:id/test', campaign_controller_1.default.testCampaign);
CampaignRoute.get('/user/:userId', campaign_controller_2.default.getUsersCampaigns);
// Campaign stats
CampaignRoute.get('/:id/stats', campaign_controller_1.default.getCampaignStats);
CampaignRoute.get("/:id/messages", campaign_controller_1.default.getCampaignMessagesInfo);
CampaignRoute.get('/:id/buttonOnClicks', campaign_controller_1.default.getCampaignButtonClicks);
CampaignRoute.get('/:id/progress', campaign_controller_1.default.getCampaignProgress);
// Media upload
CampaignRoute.post('/upload-media', upload_middleware_1.uploadMediaMiddleware, campaign_controller_1.default.uploadMedia);
exports.default = CampaignRoute;
