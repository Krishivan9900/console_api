"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const campaign_service_1 = __importDefault(require("../../services/campaign.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const userPlans_model_1 = __importDefault(require("../../models/userPlans.model"));
const campaign_model_1 = __importDefault(require("../../models/campaign.model"));
class CampaignController {
    constructor() {
        /**
         * POST /v1/campaigns
         * Create new campaign
         */
        this.createCampaign = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, description, phone_number_id, template_id, contact_filters, parameter_mapping, media_uploads, scheduled_at, } = req.body;
            console.log('Creating campaign with data:', req.body);
            if (!name || !phone_number_id || !template_id) {
                throw new HTTP400Error_1.default({ message: 'Name, phone_number_id, and template_id are required' });
            }
            const campaign = await campaign_service_1.default.createCampaign(req.userId, req.companyId, {
                name,
                description,
                phone_number_id,
                template_id,
                contact_filters,
                parameter_mapping,
                media_uploads,
                scheduled_at,
            });
            await userPlans_model_1.default.incrementUsage(req.userId, 'Campaign');
            return (0, Controller_1.successResponse)(req, res, 'Campaign created successfully', campaign, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/user/campiagns
         * GET users Campaigns
         */
        this.getUsersCampaigns = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { userId } = req.params;
            // const userCampaigns = await CampaignService.getUserCampaigns()
            const userCampaigns = await campaign_model_1.default.getUserCampaigns(userId);
            return (0, Controller_1.successResponse)(req, res, 'Campaign created successfully', userCampaigns, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/campaigns
         * Get all campaigns
         */
        this.getCampaigns = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const filters = {
                status: req.query.status,
                phone_number_id: req.query.phone_number_id,
                search: req.query.search,
                page: req.query.page,
                limit: req.query.limit,
            };
            const result = await campaign_service_1.default.getCampaigns(req.userId, filters);
            return (0, Controller_1.successResponse)(req, res, 'Campaigns retrieved successfully', result);
        });
        /**
         * GET /v1/campaigns/:id
         * Get campaign by ID
         */
        this.getCampaignById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const campaign = await campaign_service_1.default.getCampaignById(id);
            return (0, Controller_1.successResponse)(req, res, 'Campaign retrieved successfully', campaign);
        });
        /**
         * POST /v1/campaigns/:id/start
         * Start campaign execution
         */
        this.startCampaign = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const result = await campaign_service_1.default.startCampaign(id);
            return (0, Controller_1.successResponse)(req, res, result.message);
        });
        /**
         * POST /v1/campaigns/:id/pause
         * Pause running campaign
         */
        this.pauseCampaign = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const result = await campaign_service_1.default.pauseCampaign(id);
            return (0, Controller_1.successResponse)(req, res, result.message);
        });
        /**
         * POST /v1/campaigns/:id/resume
         * Resume paused campaign
         */
        this.resumeCampaign = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const result = await campaign_service_1.default.resumeCampaign(id);
            return (0, Controller_1.successResponse)(req, res, result.message);
        });
        /**
         * POST /v1/campaigns/:id/test
         * Test campaign with a single number
         */
        this.testCampaign = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { test_phone_number } = req.body;
            if (!test_phone_number) {
                throw new HTTP400Error_1.default({ message: 'test_phone_number is required' });
            }
            const result = await campaign_service_1.default.testCampaign(id, test_phone_number);
            return (0, Controller_1.successResponse)(req, res, 'Test message sent successfully', result);
        });
        /**
         * GET /v1/campaigns/:id/stats
         * Get campaign statistics
         */
        this.getCampaignStats = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const stats = await campaign_service_1.default.getCampaignStats(id);
            return (0, Controller_1.successResponse)(req, res, 'Campaign statistics retrieved successfully', stats);
        });
        /**
         * GET /v1/campaigns/:id/progress
         * Get campaign execution progress
         */
        this.getCampaignProgress = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const progress = await campaign_service_1.default.getCampaignProgress(id);
            return (0, Controller_1.successResponse)(req, res, 'Campaign progress retrieved successfully', progress);
        });
        /**
         * GET /v1/campaigns/:id/messages
         * Get campaign messages info
         */
        this.getCampaignMessagesInfo = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { status } = req.query;
            const { id } = req.params;
            const page = Number(req.query.page) || 1;
            const pageSize = Number(req.query.pageSize) || 10;
            const messagesInfo = await campaign_service_1.default.getCampaignMessagesInfo(id, status, page, pageSize);
            return (0, Controller_1.successResponse)(req, res, 'Campaign messages info retrieved successfully', messagesInfo);
        });
        /**
       * GET /v1/campaigns/:id/messages
       * Get campaign messages info
       */
        this.getCampaignButtonClicks = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const page = Number(req.query.page) || 1;
            const pageSize = Number(req.query.pageSize) || 10;
            const messagesInfo = await campaign_service_1.default.buttonClickRateInfo(id, page, pageSize);
            return (0, Controller_1.successResponse)(req, res, 'Campaign messages info retrieved successfully', messagesInfo);
        });
        /**
         * DELETE /v1/campaigns/:id
         * Delete campaign
         */
        this.deleteCampaign = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await campaign_service_1.default.deleteCampaign(id);
            return (0, Controller_1.successResponse)(req, res, 'Campaign deleted successfully');
        });
        /**
         * POST /v1/campaigns/upload-media
         * Upload media for campaign template
         */
        this.uploadMedia = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { phone_number_id, type } = req.body;
            console.log('Uploaded file:', req.file);
            console.log('Request body:', req.body);
            const file = req.file;
            if (!phone_number_id || !type || !file) {
                throw new HTTP400Error_1.default({ message: 'phone_number_id, type, and file are required' });
            }
            const result = await campaign_service_1.default.uploadMedia(req.companyId, phone_number_id, file, type);
            return (0, Controller_1.successResponse)(req, res, 'Media uploaded successfully', result, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
    }
}
exports.default = new CampaignController();
