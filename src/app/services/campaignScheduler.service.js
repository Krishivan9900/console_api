"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const cron = __importStar(require("node-cron"));
const campaign_model_1 = __importDefault(require("../models/campaign.model"));
const campaign_service_1 = __importDefault(require("./campaign.service"));
class CampaignSchedulerService {
    constructor() {
        this.isRunning = false;
    }
    /**
     * Start the campaign scheduler
     * Checks for scheduled campaigns every minute
     */
    start() {
        if (this.isRunning) {
            console.log('Campaign scheduler is already running');
            return;
        }
        console.log('Starting campaign scheduler...');
        this.isRunning = true;
        // Run every minute
        cron.schedule('* * * * *', async () => {
            await this.checkScheduledCampaigns();
        });
        console.log('Campaign scheduler started successfully');
    }
    /**
     * Check for campaigns that are scheduled to run now
     */
    async checkScheduledCampaigns() {
        try {
            const now = new Date();
            console.log(`[Campaign Scheduler] Checking for scheduled campaigns at ${now.toISOString()}`);
            const campaigns = await campaign_model_1.default.getScheduledCampaigns();
            console.log(`[Campaign Scheduler] Found ${campaigns.length} scheduled campaign(s) ready to execute`);
            if (campaigns.length === 0) {
                return;
            }
            // Start each campaign
            for (const campaign of campaigns) {
                try {
                    console.log(`[Campaign Scheduler] Starting campaign: ${campaign.id} - ${campaign.name} (scheduled at: ${campaign.scheduled_at})`);
                    const result = await campaign_service_1.default.startCampaign(campaign.id);
                    console.log(`[Campaign Scheduler] Campaign ${campaign.id} queued successfully:`, result);
                }
                catch (error) {
                    console.error(`[Campaign Scheduler] Failed to start campaign ${campaign.id}:`, error.message);
                    // Mark campaign as failed
                    await campaign_model_1.default.updateStatus(campaign.id, 'failed');
                }
            }
        }
        catch (error) {
            console.error('[Campaign Scheduler] Error checking scheduled campaigns:', error.message);
        }
    }
    /**
     * Stop the scheduler (for graceful shutdown)
     */
    stop() {
        this.isRunning = false;
        console.log('Campaign scheduler stopped');
    }
}
exports.default = new CampaignSchedulerService();
