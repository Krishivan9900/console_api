"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const phoneNumber_model_1 = __importDefault(require("../models/phoneNumber.model"));
const campaign_model_1 = __importDefault(require("../models/campaign.model"));
const campaignMessage_model_1 = __importDefault(require("../models/campaignMessage.model"));
const contact_service_1 = __importDefault(require("./contact.service"));
const template_model_1 = __importDefault(require("../models/template.model"));
const message_service_1 = __importDefault(require("./message.service"));
const meta_service_1 = __importDefault(require("./meta.service"));
const contact_model_1 = __importDefault(require("../models/contact.model"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const campaignExecution_queue_1 = require("../../queues/campaignExecution.queue");
const uuid_1 = require("uuid");
class CampaignService {
    /**
     * Create a new campaign
     */
    async createCampaign(userId, companyId, data) {
        const phone = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
        if (!phone || phone.deleted_at || phone.status !== 'active' || phone.user_id !== userId || phone.company_id !== companyId)
            throw new HTTP400Error_1.default({ message: 'Choose a WhatsApp number assigned to your account' });
        if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 120)
            throw new HTTP400Error_1.default({ message: 'Enter a campaign name of up to 120 characters' });
        if (data.scheduled_at && data.scheduled_at !== 'now' && (!Number.isFinite(new Date(data.scheduled_at).getTime()) || new Date(data.scheduled_at).getTime() <= Date.now()))
            throw new HTTP400Error_1.default({ message: 'Choose a future schedule time' });
        // Verify template exists
        const template = await template_model_1.default.findById(data.template_id);
        if (!template || template.deleted_at || template.user_id !== userId || template.company_id !== companyId || template.waba_id !== phone.waba_id) {
            throw new HTTP404Error_1.default({ message: 'Template not found' });
        }
        console.log("Data", data);
        if (template.status !== 'APPROVED') {
            throw new HTTP400Error_1.default({ message: 'Template must be approved before use in campaigns' });
        }
        const variables = [...new Set((template.components || []).filter((part) => part.type === 'BODY').flatMap((part) => [...String(part.text || '').matchAll(/{{\s*(\d+)\s*}}/g)].map(match => match[1])))];
        if (variables.some(key => typeof data.parameter_mapping?.[String(key)] !== 'string' || !data.parameter_mapping[String(key)].trim()))
            throw new HTTP400Error_1.default({ message: 'Provide all template message values' });
        if (Object.values(data.parameter_mapping || {}).some(value => typeof value !== 'string' || value.length > 1024))
            throw new HTTP400Error_1.default({ message: 'Template values must be text of up to 1024 characters' });
        // Get contacts based on filters
        const contacts = await contact_service_1.default.getContactsByFilters(userId, companyId, data.contact_filters || {});
        const contactList = await contacts;
        console.log('Found contacts for campaign:', contactList);
        if (contactList.length === 0) {
            throw new HTTP400Error_1.default({ message: 'No contacts found matching the specified filters' });
        }
        // Determine scheduled time
        let scheduledAt = null;
        let status = 'draft';
        if (data.scheduled_at) {
            if (data.scheduled_at === 'now') {
                // Schedule 5 minutes from now
                // scheduledAt = new Date(Date.now() + 5 * 60 * 1000);
                scheduledAt = new Date(Date.now() + 1 * 60 * 1000);
                status = 'scheduled';
            }
            else {
                scheduledAt = new Date(data.scheduled_at);
                status = 'scheduled';
            }
        }
        const campaign = await campaign_model_1.default.createWithRecipients({
            user_id: userId,
            company_id: companyId,
            phone_number_id: phone.id,
            template_id: data.template_id,
            name: data.name,
            description: data.description,
            status,
            total_recipients: contactList.length,
            template_params: template.components,
            parameter_mapping: data.parameter_mapping || {},
            media_uploads: data.media_uploads || [],
            contact_filters: data.contact_filters || {},
            scheduled_at: scheduledAt,
        }, contactList.map((contact) => ({
            user_id: userId, contact_id: contact.id, status: 'pending',
            template_variables: this.resolveTemplateVariables(contact, data.parameter_mapping || {}),
        })));
        return campaign;
    }
    /**
     * Resolve template variables from contact attributes
     */
    resolveTemplateVariables(contact, mapping) {
        const variables = {};
        for (const [templateParam, contactAttribute] of Object.entries(mapping)) {
            if (contactAttribute === 'fullName') {
                variables[templateParam] = contact.name || '';
            }
            else if (contactAttribute === 'phone_number') {
                variables[templateParam] = contact.phone_number || '';
            }
            else if (contactAttribute === 'email') {
                variables[templateParam] = contact.email || '';
            }
            else if (contact.attributes && contact.attributes[contactAttribute]) {
                variables[templateParam] = contact.attributes[contactAttribute];
            }
            else {
                variables[templateParam] = contactAttribute;
            }
        }
        return variables;
    }
    /**
     * Get campaign by ID
     */
    async getCampaignById(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        // Get stats
        const stats = await campaignMessage_model_1.default.getCampaignStats(campaignId);
        campaign.stats = stats;
        return campaign;
    }
    /**
     * Get all campaigns for a company
     */
    async getCampaigns(userId, filters = {}) {
        const page = parseInt(filters.page) || 1;
        const limit = parseInt(filters.limit) || 20;
        const offset = (page - 1) * limit;
        let campaigns = await campaign_model_1.default.findByCompany(userId, filters);
        const total = campaigns.length;
        campaigns = campaigns.slice(offset, offset + limit);
        return { campaigns, total, page, limit };
    }
    /**
     * Start campaign execution (queued in background)
     */
    async startCampaign(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        console.log('Starting campaign:', campaign);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        if (campaign.status !== 'scheduled' && campaign.status !== 'draft' && campaign.status !== 'paused') {
            throw new HTTP400Error_1.default({ message: `Campaign in status '${campaign.status}' cannot be started` });
        }
        // Queue campaign execution in background worker
        await (0, campaignExecution_queue_1.getCampaignExecutionQueue)().add(`campaign-${campaignId}`, {
            campaignId: campaignId,
            userId: campaign.user_id,
            companyId: campaign.company_id,
        }, {
            jobId: campaignId, // Use campaign ID as job ID for easy tracking
        });
        return {
            message: 'Campaign queued for execution successf',
            campaign_id: campaignId,
            status: 'queued'
        };
    }
    /**
     * Execute campaign - send messages to all pending contacts
     * Includes dynamic batch sizing based on server CPU and RAM usage
     */
    async executeCampaign(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign)
            return;
        // Dynamic batch sizing configuration
        let batchSize = 200; // Initial batch size
        const minBatchSize = 2; // Minimum batch size
        const maxBatchSize = 500; // Maximum batch size
        const delayBetweenBatches = 2; // Base delay: 2 seconds between batches
        // Resource thresholds
        const cpuThresholdHigh = 80; // % - Reduce batch size if CPU > 80%
        const cpuThresholdLow = 50; // % - Increase batch size if CPU < 50%
        const memThresholdHigh = 85; // % - Reduce batch size if memory > 85%
        const memThresholdLow = 60; // % - Increase batch size if memory < 60%
        let hasMore = true;
        while (hasMore) {
            // Check if campaign is still running
            const currentCampaign = await campaign_model_1.default.findById(campaignId);
            if (currentCampaign.status !== 'running') {
                console.log(`Campaign ${campaignId} stopped, status: ${currentCampaign.status}`);
                break;
            }
            // Monitor server resources and adjust batch size
            const resources = this.getServerResources();
            const cpuUsage = resources.cpuUsage;
            const memUsage = resources.memUsage;
            console.log(`[Campaign ${campaignId}] CPU: ${cpuUsage.toFixed(1)}%, Memory: ${memUsage.toFixed(1)}%, Batch Size: ${batchSize}`);
            // Adjust batch size based on resource usage
            if (cpuUsage > cpuThresholdHigh || memUsage > memThresholdHigh) {
                // High resource usage - reduce batch size
                batchSize = Math.max(minBatchSize, Math.floor(batchSize * 0.7));
                console.log(`[Campaign ${campaignId}] High resource usage detected. Reducing batch size to ${batchSize}`);
            }
            else if (cpuUsage < cpuThresholdLow && memUsage < memThresholdLow) {
                // Low resource usage - increase batch size
                batchSize = Math.min(maxBatchSize, Math.floor(batchSize * 1.3));
                console.log(`[Campaign ${campaignId}] Low resource usage. Increasing batch size to ${batchSize}`);
            }
            // Emergency brake: If resources are critically high, pause for longer
            if (cpuUsage > 90 || memUsage > 95) {
                console.warn(`[Campaign ${campaignId}] CRITICAL resource usage! CPU: ${cpuUsage.toFixed(1)}%, Memory: ${memUsage.toFixed(1)}%. Pausing for 10 seconds...`);
                await new Promise((resolve) => setTimeout(resolve, 10000));
                batchSize = minBatchSize; // Reset to minimum batch size
                continue; // Skip this iteration and re-check resources
            }
            // Get pending messages
            const pendingMessages = await campaignMessage_model_1.default.getPendingMessages(campaignId, batchSize);
            if (pendingMessages.length === 0) {
                hasMore = false;
                await campaign_model_1.default.updateStatus(campaignId, 'completed');
                break;
            }
            // Send messages in parallel (batch)
            await Promise.all(pendingMessages.map((campaignMessage) => this.sendCampaignMessage(campaign, campaignMessage)));
            // Dynamic delay based on resource usage
            let delay = delayBetweenBatches;
            if (cpuUsage > cpuThresholdHigh || memUsage > memThresholdHigh) {
                // Increase delay if resources are high
                delay = delayBetweenBatches * 2;
            }
            // Delay between batches to avoid rate limiting and resource overload
            if (pendingMessages.length === batchSize) {
                await new Promise((resolve) => setTimeout(resolve, delay));
            }
        }
    }
    /**
     * Get current server CPU and RAM usage
     */
    getServerResources() {
        const os = require('os');
        // Calculate CPU usage
        const cpus = os.cpus();
        let totalIdle = 0;
        let totalTick = 0;
        cpus.forEach((cpu) => {
            for (const type in cpu.times) {
                totalTick += cpu.times[type];
            }
            totalIdle += cpu.times.idle;
        });
        const cpuUsage = 100 - (100 * totalIdle) / totalTick;
        // Calculate memory usage
        const totalMem = os.totalmem();
        const freeMem = os.freemem();
        const usedMem = totalMem - freeMem;
        const memUsage = (usedMem / totalMem) * 100;
        return {
            cpuUsage: Math.max(0, Math.min(100, cpuUsage)), // Clamp between 0-100
            memUsage: Math.max(0, Math.min(100, memUsage)), // Clamp between 0-100
        };
    }
    /**
     * Send individual campaign message
     */
    async sendCampaignMessage(campaign, campaignMessage) {
        try {
            // Get contact
            const contact = await contact_model_1.default.findById(campaignMessage.contact_id);
            if (!contact) {
                await campaignMessage_model_1.default.updateStatus(campaignMessage.id, 'skipped', {
                    error_message: 'Contact not found',
                });
                return;
            }
            // Skip invalid numbers
            if (!contact.is_valid) {
                await campaignMessage_model_1.default.updateStatus(campaignMessage.id, 'skipped', {
                    error_message: `Invalid number: ${contact.invalid_reason}`,
                });
                await campaign_model_1.default.incrementCount(campaign.id, 'invalid_numbers_count');
                return;
            }
            // Get template
            const template = await template_model_1.default.findById(campaign.template_id);
            if (!template) {
                throw new Error('Template not found');
            }
            // Build template payload
            const templatePayload = this.buildTemplatePayload(template, campaignMessage.template_variables, campaign.media_uploads);
            const messageUUID = (0, uuid_1.v4)();
            // // Send message via MessageService
            const message = await message_service_1.default.sendMessage({
                messageUUID,
                user_id: campaign.user_id,
                campaign_id: campaign.id,
                profile_name: contact.name,
                phone_number_id: campaign.phone_number_id,
                to: contact.phone_number,
                type: 'template',
                template: templatePayload,
            });
            // Update campaign message status
            await campaignMessage_model_1.default.updateStatus(campaignMessage.id, 'sent', {
                message_id: message.id,
            });
            // Update campaign counts
            await campaign_model_1.default.incrementCount(campaign.id, 'sent_count');
            await campaign_model_1.default.updateCounts(campaign.id, {
                total_cost: Number(campaign.total_cost || 0) + Number(message.cost || 0),
            });
            // // Update contact stats
            await contact_model_1.default.incrementMessageCount(contact.id);
        }
        catch (error) {
            console.error(`Failed to send campaign message ${campaignMessage.id}:`, error);
            await campaignMessage_model_1.default.updateStatus(campaignMessage.id, 'failed', {
                error_message: error?.message || 'Unknown error',
                error_code: error?.code || 'UNKNOWN',
            });
            await campaign_model_1.default.incrementCount(campaign.id, 'failed_count');
            // Update contact failed count
            if (campaignMessage.contact_id) {
                await contact_model_1.default.incrementFailedCount(campaignMessage.contact_id);
            }
        }
    }
    /**
     * Build template payload with variables
     */
    buildTemplatePayload(template, variables, mediaUploads = []) {
        const components = [];
        console.log('Building template payload with variables:', variables, template, mediaUploads);
        // Process template components
        if (template.components) {
            for (const component of template.components) {
                if (component.type === 'HEADER' && component.format === 'IMAGE') {
                    const media = mediaUploads.find((m) => m.type === 'image');
                    console.log('Media uploads:', mediaUploads, media);
                    if (media) {
                        components.push({
                            type: 'header',
                            parameters: [
                                {
                                    type: 'image',
                                    image: {
                                        id: media.media_id,
                                    },
                                },
                            ],
                        });
                    }
                    else if (component.example?.header_handle?.[0]) {
                        // Use the template's example image URL if no media uploaded
                        components.push({
                            type: 'header',
                            parameters: [
                                {
                                    type: 'image',
                                    image: {
                                        link: component.example.header_handle[0],
                                    },
                                },
                            ],
                        });
                    }
                }
                else if (component.type === 'HEADER' && component.format === 'VIDEO') {
                    const media = mediaUploads.find((m) => m.type === 'video');
                    if (media) {
                        components.push({
                            type: 'header',
                            parameters: [
                                {
                                    type: 'video',
                                    video: {
                                        id: media.media_id,
                                    },
                                },
                            ],
                        });
                    }
                    else if (component.example?.header_handle?.[0]) {
                        // Use the template's example video URL if no media uploaded
                        components.push({
                            type: 'header',
                            parameters: [
                                {
                                    type: 'video',
                                    video: {
                                        link: component.example.header_handle[0],
                                    },
                                },
                            ],
                        });
                    }
                }
                else if (component.type === 'HEADER' && component.format === 'DOCUMENT') {
                    const media = mediaUploads.find((m) => m.type === 'document');
                    if (media) {
                        components.push({
                            type: 'header',
                            parameters: [
                                {
                                    type: 'document',
                                    document: {
                                        id: media.media_id,
                                    },
                                },
                            ],
                        });
                    }
                    else if (component.example?.header_handle?.[0]) {
                        // Use the template's example document URL if no media uploaded
                        components.push({
                            type: 'header',
                            parameters: [
                                {
                                    type: 'document',
                                    document: {
                                        link: component.example.header_handle[0],
                                    },
                                },
                            ],
                        });
                    }
                }
                else if (component.type === 'BODY' && component.text) {
                    // Extract variables from body text {{1}}, {{2}}, etc.
                    const bodyVariables = this.extractTemplateVariables(component.text);
                    if (bodyVariables.length > 0) {
                        const parameters = bodyVariables.map((varName) => ({
                            type: 'text',
                            text: variables[varName] || '',
                        }));
                        components.push({
                            type: 'body',
                            parameters,
                        });
                    }
                }
            }
        }
        return {
            name: template.name,
            language: template.language,
            components: components.length > 0 ? components : undefined,
        };
    }
    /**
     * Extract template variables from text
     */
    extractTemplateVariables(text) {
        const regex = /\{\{(\d+)\}\}/g;
        const matches = [];
        let match;
        while ((match = regex.exec(text)) !== null) {
            matches.push(match[1]);
        }
        return matches;
    }
    /**
     * Pause campaign
     */
    async pauseCampaign(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        if (campaign.status !== 'running') {
            throw new HTTP400Error_1.default({ message: 'Only running campaigns can be paused' });
        }
        await campaign_model_1.default.updateStatus(campaignId, 'paused');
        return { message: 'Campaign paused successfully' };
    }
    /**
     * Resume campaign (re-queue for execution)
     */
    async resumeCampaign(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        console.log('Resuming campaign:', campaign);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        if (campaign.status !== 'paused') {
            //campaign status update to running
            throw new HTTP400Error_1.default({ message: 'Only paused campaigns can be resumed' });
        }
        await campaign_model_1.default.updateStatus(campaignId, 'running');
        //Execute Campaign
        this.executeCampaign(campaignId);
        // // Re-queue campaign execution
        // await getCampaignExecutionQueue().add(
        //   `campaign-${campaignId}`,
        //   {
        //     campaignId,
        //     companyId: campaign.company_id,
        //   },
        //   {
        //     jobId: campaignId,
        //   }
        // );
        return {
            message: 'Campaign queued for resumption successfully',
            campaign_id: campaignId,
        };
    }
    /**
     * Test campaign - send to a single test number
     */
    async testCampaign(campaignId, testPhoneNumber) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        // Get template
        const template = await template_model_1.default.findById(campaign.template_id);
        if (!template) {
            throw new HTTP404Error_1.default({ message: 'Template not found' });
        }
        // Create a mock contact for testing
        const mockContact = {
            phone_number: testPhoneNumber,
            name: 'Test User',
            email: 'test@example.com',
            attributes: {},
        };
        // Resolve variables
        const variables = this.resolveTemplateVariables(mockContact, campaign.parameter_mapping || {});
        // Build template payload
        const templatePayload = this.buildTemplatePayload(template, variables, campaign.media_uploads);
        const messageUUID = (0, uuid_1.v4)();
        // Send test message
        const message = await message_service_1.default.sendMessage({
            messageUUID,
            user_id: campaign.user_id,
            campaign_id: campaign.id,
            phone_number_id: campaign.phone_number_id,
            to: testPhoneNumber,
            type: 'template',
            template: templatePayload,
        });
        return {
            message: 'Test message sent successfully',
            message_id: message.id,
            variables,
            template: templatePayload,
        };
    }
    /**
     * Get campaign execution progress
     */
    async getCampaignProgress(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        // Get job progress from BullMQ if campaign is running
        let jobProgress = null;
        if (campaign.status === 'running' || campaign.status === 'queued') {
            const job = await (0, campaignExecution_queue_1.getCampaignExecutionQueue)().getJob(campaignId);
            if (job) {
                jobProgress = {
                    progress: await job.progress,
                    state: await job.getState(),
                };
            }
        }
        const stats = await campaignMessage_model_1.default.getCampaignStats(campaignId);
        return {
            campaign_id: campaignId,
            status: campaign.status,
            progress_percentage: jobProgress?.progress || 0,
            job_state: jobProgress?.state || null,
            total_recipients: campaign.total_recipients,
            sent_count: campaign.sent_count || 0,
            delivered_count: campaign.delivered_count || 0,
            read_count: campaign.read_count || 0,
            failed_count: campaign.failed_count || 0,
            invalid_numbers_count: campaign.invalid_numbers_count || 0,
            pending_count: stats.pending || 0,
            stats,
        };
    }
    /**
     * Get campaign messages info
     */
    async getCampaignMessagesInfo(campaignId, status, page, pageSize) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        const messagesInfo = await campaignMessage_model_1.default.getCampaignMessageStatus(campaignId, status, page, pageSize);
        return messagesInfo;
    }
    /**
     * Campaign Button Click Rate
     */
    async buttonClickRateInfo(campaignId, page, pageSize) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        const messageInfo = await campaignMessage_model_1.default.buttonClickRateInfo(campaignId, page, pageSize);
        return messageInfo;
    }
    /**
     * Failure Stats
     */
    async failureMessageStats(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        const failureStats = await campaignMessage_model_1.default.failureMessageStats(campaignId);
        return failureStats;
    }
    async failureMessageInfo(campaignId, error, page, pageSize) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        const failureStats = await campaignMessage_model_1.default.failureMessageInfo(campaignId, error, page, pageSize);
        return failureStats;
    }
    /**
     * Get campaign statistics
     */
    async getCampaignStats(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        const stats = await campaignMessage_model_1.default.getCampaignStats(campaignId);
        return {
            campaign_id: campaignId,
            name: campaign.name,
            status: campaign.status,
            total_recipients: campaign.total_recipients,
            sent_count: stats.sent_count,
            delivered_count: stats.delivered_count,
            read_count: stats.read_count,
            failed_count: stats.failed_count,
            invalid_numbers_count: campaign.invalid_numbers_count,
            total_cost: stats.total_cost,
            scheduled_at: campaign.scheduled_at,
            started_at: campaign.started_at,
            completed_at: campaign.completed_at,
            detailed_stats: stats,
        };
    }
    /**
     * Delete campaign
     */
    async deleteCampaign(campaignId) {
        const campaign = await campaign_model_1.default.findById(campaignId);
        if (!campaign) {
            throw new HTTP404Error_1.default({ message: 'Campaign not found' });
        }
        if (campaign.status === 'running') {
            throw new HTTP400Error_1.default({ message: 'Cannot delete a running campaign. Please pause it first.' });
        }
        await campaign_model_1.default.delete(campaignId);
        return { message: 'Campaign deleted successfully' };
    }
    /**
     * Upload media for campaign template
     */
    async uploadMedia(companyId, phoneNumberId, file, type) {
        // Upload to Meta
        const metaResponse = await meta_service_1.default.uploadMedia(phoneNumberId, file, type);
        return {
            media_id: metaResponse.id,
            type,
        };
    }
    /**
     * Process campaign message status updates from webhooks
     */
    async handleMessageStatusUpdate(messageId, status, timestamp) {
        // Find campaign message
        const campaignMessage = await campaignMessage_model_1.default.findByMessageId(messageId);
        if (!campaignMessage) {
            return; // Not a campaign message
        }
        // Update campaign message status
        const statusMap = {
            sent: 'sent',
            delivered: 'delivered',
            read: 'read',
            failed: 'failed',
        };
        const newStatus = statusMap[status];
        if (!newStatus)
            return;
        await campaignMessage_model_1.default.updateStatus(campaignMessage.id, newStatus, {
            [`${status}_at`]: timestamp,
        });
        // Update campaign counts
        const campaign = await campaign_model_1.default.findById(campaignMessage.campaign_id);
        if (!campaign)
            return;
        if (status === 'delivered') {
            await campaign_model_1.default.incrementCount(campaign.id, 'delivered_count');
        }
        else if (status === 'read') {
            await campaign_model_1.default.incrementCount(campaign.id, 'read_count');
        }
    }
    /**
     * Handle invalid WhatsApp number detection from webhook
     */
    async handleInvalidNumber(contactId, reason = 'not_whatsapp') {
        await contact_model_1.default.markAsInvalid(contactId, reason);
        // Update campaign stats for all campaigns with this contact
        const campaignMessages = await campaignMessage_model_1.default.findPendingByContactId(contactId);
        for (const cm of campaignMessages) {
            await campaignMessage_model_1.default.updateStatus(cm.id, 'skipped', {
                error_message: `Number marked as invalid: ${reason}`,
            });
            await campaign_model_1.default.incrementCount(cm.campaign_id, 'invalid_numbers_count');
        }
    }
}
exports.default = new CampaignService();
