"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const i18n_1 = require("./chatbot/i18n");
const productVariant_model_1 = __importDefault(require("../models/productVariant.model"));
const axios_1 = __importDefault(require("axios"));
const chatSession_model_1 = __importDefault(require("../models/chatSession.model"));
const message_model_1 = __importDefault(require("../models/message.model.js"));
const phoneNumber_model_1 = __importDefault(require("../models/phoneNumber.model.js"));
const template_model_1 = __importDefault(require("../models/template.model.js"));
const waba_model_1 = __importDefault(require("../models/waba.model.js"));
const meta_service_1 = __importDefault(require("./meta.service.js"));
const webhook_service_1 = __importDefault(require("./webhook.service.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const bulkMessageSend_queue_1 = require("../../queues/bulkMessageSend.queue");
const uuid_1 = require("uuid");
const user_model_1 = __importDefault(require("../models/user.model"));
const userStatsService = require('./userStats.service.js');
const auth_service_1 = __importDefault(require("./auth.service"));
const metaWebhookEvent_model_1 = __importDefault(require("../models/metaWebhookEvent.model"));
function isWamidUniqueConflict(error) {
    return (typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        'constraint' in error &&
        error.code === '23505' &&
        error.constraint === 'messages_wamid_unique');
}
class MessageService {
    constructor() {
        this.senderQueues = new Map();
    }
    /**
     * Atomically claims a webhook event in PostgreSQL so SQS retries can resume it.
     */
    async claimInboundMessage(eventKey) {
        if (!eventKey) {
            throw new Error('A stable webhook event key is required.');
        }
        return metaWebhookEvent_model_1.default.claim(eventKey, new Date(Date.now() + 120000));
    }
    async completeInboundMessage(eventKey) {
        await metaWebhookEvent_model_1.default.markProcessed(eventKey);
    }
    async failInboundMessage(eventKey, error) {
        await metaWebhookEvent_model_1.default.markFailed(
            eventKey,
            error instanceof Error ? `${error.name}: ${error.message}` : 'UnknownError',
        );
    }
    /**
     * Run tasks for the same sender one after another (in arrival order)
     */
    runInSenderQueue(sender, task) {
        const previous = this.senderQueues.get(sender) || Promise.resolve();
        const current = previous
            .catch(() => undefined)
            .then(task);
        this.senderQueues.set(sender, current);
        const cleanup = () => {
            if (this.senderQueues.get(sender) === current)
                this.senderQueues.delete(sender);
        };
        void current.then(cleanup, cleanup);
        return current;
    }
    /**
     * Calculate message cost (simplified pricing)
     */
    calculateMessageCost(type, category) {
        // Simplified pricing - adjust based on actual Meta pricing
        if (type === 'template') {
            if (category === 'MARKETING')
                return 0.99;
            if (category === 'UTILITY')
                return 0.14;
            if (category === 'AUTHENTICATION')
                return 0.14;
        }
        return 0.145; // Default for text messages
    }
    async getUserStats(userId) {
        return userStatsService.getUserStats(userId);
    }
    /**
     * Send message
     */
    async sendMessage(data) {
        const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
        if (!phoneNumber) {
            throw new HTTP404Error_1.default({ message: 'Phone number not found' });
        }
        // Verify company has sufficient credits
        // const company = await CompanyModel.findById(data.company_id);
        // if (!company) {
        //   throw new HTTP404Error({ message: 'Company not found' });
        // }
        // const messageCost = this.calculateMessageCost(data.type);
        // if (company.credit_balance < messageCost) {
        //   throw new HTTP400Error({ message: 'Insufficient credits' });
        // }
        // Build Meta API payload
        const metaPayload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: data.to,
            type: data.type,
        };
        if (data.type === 'text' && data.text) {
            metaPayload.text = data.text;
        }
        else if (data.type === 'template' && data.template) {
            // Format template for Meta API - language must be an object with 'code' property
            metaPayload.template = {
                ...data.template,
                language: typeof data.template.language === 'string'
                    ? { code: data.template.language }
                    : data.template.language
            };
        }
        else if (data.type === 'image' && data.image) {
            metaPayload.image = data.image;
        }
        else if (data.type === 'video' && data.video) {
            metaPayload.video = data.video;
        }
        else if (data.type === 'document' && data.document) {
            metaPayload.document = data.document;
        }
        else if (data.type === 'audio' && data.audio) {
            metaPayload.audio = data.audio;
        }
        else if (data.type === 'interactive' && data.interactive) {
            metaPayload.interactive = data.interactive;
        }
        else if (data.type === 'location' && data.location) {
            metaPayload.location = data.location;
        }
        else if (data.type === 'contacts' && data.contacts) {
            metaPayload.contacts = data.contacts;
        }
        else if (data.type === 'sticker' && data.sticker) {
            metaPayload.sticker = data.sticker;
        }
        else if (data.type === 'reaction' && data.reaction) {
            metaPayload.reaction = data.reaction;
        }
        if (data.context) {
            metaPayload.context = data.context;
        }
        // const messageId = data?.messageUUID && uuidValidate(data.messageUUID) ? data.messageUUID : uuidv4();
        let templateRecordId = null;
        // Resolve template language at the wider scope so it's available for Meta API fallback
        const templateLanguage = data.type === 'template' && data.template
            ? (typeof data.template.language === 'string'
                ? data.template.language
                : data.template.language?.code)
            : undefined;
        // Store template definition components (BODY/HEADER/FOOTER with text) for frontend display
        let templateDefinitionComponents = null;
        if (data.type === 'template' && data.template?.name && templateLanguage) {
            const template = await template_model_1.default.findByNameAndLanguage(data.user_id, data.template.name, templateLanguage);
            if (template) {
                templateRecordId = template.id;
                // Save template definition components for display (BODY, HEADER, FOOTER with text)
                if (Array.isArray(template.components) && template.components.length > 0) {
                    templateDefinitionComponents = template.components;
                }
            }
        }
        // If template not found in DB, try to fetch from Meta API using the phone number
        if (data.type === 'template' && data.template?.name && templateLanguage && !templateDefinitionComponents) {
            try {
                // Get phone number details to access waba_id for Meta API call
                const pn = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
                if (pn) {
                    const waba = await waba_model_1.default.findById(pn.waba_id);
                    if (waba) {
                        // Fetch all templates from Meta API and find the one we need
                        const metaTemplates = await meta_service_1.default.getTemplates(waba.waba_id);
                        const matchedTemplate = metaTemplates.data?.find((t) => t.name === data.template?.name && t.language === templateLanguage);
                        if (matchedTemplate && Array.isArray(matchedTemplate.components) && matchedTemplate.components.length > 0) {
                            templateDefinitionComponents = matchedTemplate.components;
                        }
                    }
                }
            }
            catch (error) {
                console.warn('Failed to fetch template from Meta API:', error);
            }
        }
        // Build the content to store in DB — include template definition components for frontend display
        // The metaPayload keeps the parameter components for the Meta API call
        const contentToStore = { ...metaPayload };
        if (data.type === 'template' && contentToStore.template && templateDefinitionComponents) {
            // Store definition components alongside the template data for frontend rendering
            contentToStore.template = {
                ...contentToStore.template,
                components: templateDefinitionComponents,
            };
        }
        // Create message record
        const message = await message_model_1.default.create({
            id: data.messageUUID,
            user_id: data.user_id,
            company_id: data.company_id,
            campaign_id: data.campaign_id,
            phone_number_id: phoneNumber.id,
            profile_name: data.profile_name || "",
            direction: 'outbound',
            type: data.type,
            from_phone: phoneNumber.display_phone_number,
            to_phone: data.to,
            status: 'queued',
            content: contentToStore,
            template_id: templateRecordId,
            // cost: messageCost,
            queued_at: new Date(),
        });
        try {
            // Send via Meta API
            const metaResponse = await meta_service_1.default.sendMessage(phoneNumber.phone_number_id, metaPayload);
            // Update message with WAMID
            await message_model_1.default.update(message.id, {
                wamid: metaResponse.messages[0].id,
                status: 'sent',
                sent_at: new Date(),
            });
            // Deduct credits
            // await CreditService.deductCredit({
            //   company_id: data.company_id,
            //   amount: messageCost,
            //   reference_type: 'message',
            //   reference_id: message.id,
            //   description: `Message sent to ${data.to}`,
            // });
            // Trigger webhook
            // await WebhookService.triggerWebhook(data.company_id, 'message.sent', {
            //   message_id: message.id,
            //   wamid: metaResponse.messages[0].id,
            //   to: data.to,
            //   timestamp: new Date().toISOString(),
            // });
            return { ...message, wamid: metaResponse.messages[0].id };
        }
        catch (error) {
            // Update message as failed
            await message_model_1.default.update(message.id, {
                status: 'failed',
                failed_at: new Date(),
                error_message: error.message,
                error_code: error.code,
            });
            throw error;
        }
    }
    async bulkSendMessage(data) {
        const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
        if (!phoneNumber) {
            throw new HTTP404Error_1.default({ message: 'Phone number not found' });
        }
        // Verify company has sufficient credits
        const user = await user_model_1.default.findById(data.user_id);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        // const messageCost = this.calculateMessageCost(data.type);
        // if (company.credit_balance < messageCost) {
        //   throw new HTTP400Error({ message: 'Insufficient credits' });
        // }
        // Build Meta API payload
        const metaPayload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: data.to,
            type: data.type,
        };
        if (data.type === 'text' && data.text) {
            metaPayload.text = data.text;
        }
        else if (data.type === 'template' && data.template) {
            // Format template for Meta API - language must be an object with 'code' property
            metaPayload.template = {
                ...data.template,
                language: typeof data.template.language === 'string'
                    ? { code: data.template.language }
                    : data.template.language
            };
        }
        else if (data.type === 'image' && data.image) {
            metaPayload.image = data.image;
        }
        else if (data.type === 'video' && data.video) {
            metaPayload.video = data.video;
        }
        else if (data.type === 'document' && data.document) {
            metaPayload.document = data.document;
        }
        else if (data.type === 'audio' && data.audio) {
            metaPayload.audio = data.audio;
        }
        else if (data.type === 'interactive' && data.interactive) {
            metaPayload.interactive = data.interactive;
        }
        else if (data.type === 'location' && data.location) {
            metaPayload.location = data.location;
        }
        else if (data.type === 'contacts' && data.contacts) {
            metaPayload.contacts = data.contacts;
        }
        else if (data.type === 'sticker' && data.sticker) {
            metaPayload.sticker = data.sticker;
        }
        else if (data.type === 'reaction' && data.reaction) {
            metaPayload.reaction = data.reaction;
        }
        if (data.context) {
            metaPayload.context = data.context;
        }
        // const messageId = data?.messageUUID && uuidValidate(data.messageUUID) ? data.messageUUID : uuidv4();
        let templateRecordId = null;
        if (data.type === 'template' && data.template?.name) {
            const templateLanguage = typeof data.template.language === 'string'
                ? data.template.language
                : data.template.language?.code;
            if (templateLanguage) {
                const template = await template_model_1.default.findByNameAndLanguage(data.user_id, data.template.name, templateLanguage);
                if (template) {
                    templateRecordId = template.id;
                }
            }
        }
        // Create message record
        const message = await message_model_1.default.create({
            id: data.messageUUID,
            user_id: data.user_id,
            // campaign_id: data.campaign_id,
            phone_number_id: phoneNumber.id,
            direction: 'outbound',
            type: data.type,
            from_phone: phoneNumber.display_phone_number,
            to_phone: data.to,
            status: 'queued',
            content: metaPayload,
            template_id: templateRecordId,
            // cost: messageCost,
            queued_at: new Date(),
        });
        try {
            // Send via Meta API
            const metaResponse = await meta_service_1.default.sendMessage(phoneNumber.phone_number_id, metaPayload);
            // Update message with WAMID
            await message_model_1.default.update(message.id, {
                wamid: metaResponse.messages[0].id,
                status: 'sent',
                sent_at: new Date(),
            });
            // Deduct credits
            // await CreditService.deductCredit({
            //   company_id: data.company_id,
            //   amount: messageCost,
            //   reference_type: 'message',
            //   reference_id: message.id,
            //   description: `Message sent to ${data.to}`,
            // });
            // Trigger webhook
            // await WebhookService.triggerWebhook(data.company_id, 'message.sent', {
            //   message_id: message.id,
            //   wamid: metaResponse.messages[0].id,
            //   to: data.to,
            //   timestamp: new Date().toISOString(),
            // });
            return { ...message, wamid: metaResponse.messages[0].id };
        }
        catch (error) {
            // Update message as failed
            await message_model_1.default.update(message.id, {
                status: 'failed',
                failed_at: new Date(),
                error_message: error.message,
                error_code: error.code,
            });
            throw error;
        }
    }
    /**
     * Mark message as read
     */
    async markAsRead(data) {
        const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
        if (!phoneNumber) {
            throw new HTTP404Error_1.default({ message: 'Phone number not found' });
        }
        await meta_service_1.default.markAsRead(phoneNumber.phone_number_id, data.message_id);
        // Update local message if exists
        const message = await message_model_1.default.findByWamid(data.message_id);
        if (message) {
            await message_model_1.default.updateStatus(data.message_id, 'read');
        }
        return { success: true };
    }
    /**
     * Handle message status update from webhook
     */
    async handleStatusUpdate(statusUpdate) {
        const message = await message_model_1.default.findByWamid(statusUpdate.wamid);
        if (!message) {
            console.warn(`Message not found for WAMID: ${statusUpdate.wamid}`);
            return;
        }
        await message_model_1.default.updateStatus(statusUpdate.wamid, statusUpdate.status, {
            error_message: statusUpdate.error?.message,
            error_code: statusUpdate.error?.code,
        });
        if (statusUpdate.status === 'failed') {
            console.error('WhatsApp message delivery failed:', {
                wamid: statusUpdate.wamid,
                code: statusUpdate.error?.code,
                title: statusUpdate.error?.title,
            });
        }
        // Trigger webhook
        await webhook_service_1.default.triggerWebhook(message.company_id, `message.${statusUpdate.status}`, {
            message_id: message.id,
            wamid: statusUpdate.wamid,
            status: statusUpdate.status,
            timestamp: new Date(statusUpdate.timestamp * 1000).toISOString(),
            error: statusUpdate.error,
        });
    }
    /**
     * Save incoming message
     */
    async saveIncomingMessage(data) {
        const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
        if (!phoneNumber) {
            throw new Error(`Phone number not found for incoming message: ${data.phone_number_id}`);
        }
        try {
            return await message_model_1.default.create({
                user_id: phoneNumber.user_id,
                company_id: phoneNumber.company_id,
                profile_name: data.profile_name,
                phone_number_id: phoneNumber.id,
                wamid: data.message_id,
                direction: 'inbound',
                type: data.type,
                from_phone: data.from,
                to_phone: phoneNumber.display_phone_number,
                status: 'received',
                content: data.content,
                context: data.context,
                delivered_at: new Date(),
            });
        }
        catch (error) {
            if (isWamidUniqueConflict(error) &&
                data.message_id) {
                const existingMessage = await message_model_1.default.findByWamid(data.message_id);
                if (existingMessage)
                    return existingMessage;
            }
            throw error;
        }
        // const webhookPayload = webhookService.buildIncomingWebhookPayload(message, phoneNumber);
        // await WebhookService.triggerWebhook(
        //   phoneNumber.company_id,
        //   'message.received',
        //   webhookPayload
        // );
    }
    /**
     * Get messages for company
     */
    async getMessages(companyId, userId, filters = {}) {
        return message_model_1.default.findByUserId(companyId, userId, filters);
    }
    /**
   * Handle Send ChatBot message
   */
    async sendChatBotMessage(phoneNumberId, to, response) {
        if (!response || response.ignoreMessage)
            return null;
        // Flow execution can return a welcome message followed by a question.
        // Send each response separately, in flow order.
        if (Array.isArray(response.messages)) {
            const results = [];
            for (const message of response.messages) {
                const result = await this.sendChatBotMessage(phoneNumberId, to, message);
                if (result === null)
                    return null;
                results.push(result);
            }
            return results;
        }
        {
            try {
                const supportedTypes = ["text", "interactive", "image", "video", "document", "audio", "template"];
                if (!supportedTypes.includes(response.type) || !response[response.type]) {
                    throw new Error("Chatbot response must include a supported message type and its content");
                }
                if (response.type === "text") {
                    const body = typeof response.text === "string" ? response.text : response.text.body;
                    if (typeof body !== "string" || !body.trim()) {
                        throw new Error("Chatbot text message must include a non-empty body");
                    }
                }
                const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(phoneNumberId);
                if (!phoneNumber) {
                    console.warn('Phone number not found in DB for chatbot reply');
                }
                let metaPayload = {
                    messaging_product: "whatsapp",
                    recipient_type: "individual",
                    to: to,
                    type: response.type,
                };
                // ✅ TEXT MESSAGE
                if (response.type === "text" && response.text) {
                    metaPayload.text = typeof response.text === "string" ? { body: response.text } : response.text;
                }
                // ✅ INTERACTIVE MESSAGE
                else if (response.type === "interactive" && response.interactive) {
                    metaPayload.interactive = response.interactive;
                }
                // ✅ IMAGE MESSAGE
                else if (response.type === "image" && response.image) {
                    metaPayload.image = response.image;
                }
                // ✅ VIDEO MESSAGE
                else if (response.type === "video" && response.video) {
                    metaPayload.video = response.video;
                }
                // ✅ DOCUMENT MESSAGE
                else if (response.type === "document" && response.document) {
                    metaPayload.document = response.document;
                }
                // ✅ AUDIO MESSAGE
                else if (response.type === "audio" && response.audio) {
                    metaPayload.audio = response.audio;
                }
                // ✅ TEMPLATE MESSAGE
                else if (response.type === "template" && response.template) {
                    let template = null;
                    const requestedTemplateId = response.template.template_id || response.template.templateId;
                    if (requestedTemplateId) {
                        template = await template_model_1.default.findByTemplateId(requestedTemplateId);
                        if (!template && phoneNumber?.waba_id) {
                            const waba = await waba_model_1.default.findById(phoneNumber.waba_id);
                            if (waba) {
                                const metaTemplates = await meta_service_1.default.getTemplates(waba.waba_id);
                                template = (metaTemplates.data || []).find((item) => String(item.id) === String(requestedTemplateId)) || null;
                            }
                        }
                    }
                    else if (response.template.name) {
                        template = response.template;
                    }
                    if (!template?.name) {
                        throw new Error(`WhatsApp template ${requestedTemplateId || response.template.name || ''} was not found`);
                    }
                    console.log('[FarmerWelcome] Template resolved:', {
                        templateId: String(requestedTemplateId || ''),
                        templateName: template.name,
                        language: typeof template.language === 'string'
                            ? template.language
                            : template.language?.code || 'en',
                        recipient: to,
                        logContext: response.logContext || 'chatbot',
                    });
                    const language = typeof template.language === 'string'
                        ? template.language
                        : template.language?.code || 'en';
                    const variables = response.templateVariables || {};
                    const components = [];
                    for (const component of template.components || []) {
                        const placeholders = [...String(component.text || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => match[1]);
                        if (placeholders.length > 0) {
                            components.push({
                                type: component.type.toLowerCase(),
                                parameters: placeholders.map((index) => ({
                                    type: 'text',
                                    text: String(variables[index] ?? variables.name ?? ''),
                                })),
                            });
                        }
                    }
                    metaPayload.template = {
                        name: template.name,
                        language: { code: language },
                        ...(components.length > 0 ? { components } : {}),
                    };
                }
                const body = response.type === 'text' ? metaPayload.text.body : '';
                const importPrompt = body.trim().replace(/\s+/g, ' ').toLowerCase().replace(/[.!]+$/, '')
                    .match(/^please import excel file for onboarding (fpo|vle) leads$/);
                const templateRole = ['fpo', 'vle'].includes(response.leadImportTemplateRole) ? response.leadImportTemplateRole : importPrompt?.[1];
                if (templateRole) {
                    const guidance = templateRole === 'vle'
                        ? 'VLE farmer upload. Use one row per farmer and keep the role as farmer.'
                        : 'FPO upload. Use one row per person and fill in their role.';
                    metaPayload.text = { body: i18n_1.chatbotText({ native_language: response.nativeLanguage }, templateRole === 'vle' ? 'vleUploadGuidance' : 'fpoUploadGuidance', guidance + ' Replace the examples in the sample below. Keep all six headings, fill in name and state, and send the file here. Tap Confirm upload to save it.') };
                }
                const metaResponse = await meta_service_1.default.sendMessage(phoneNumberId, metaPayload);
                const wamid = metaResponse?.messages?.[0]?.id || null;
                console.log('WhatsApp chatbot Meta API response:', {
                    context: response.logContext || 'chatbot',
                    type: response.type,
                    recipient: String(to).replace(/\d(?=\d{4})/g, '*'),
                    wamid,
                    accepted: Boolean(wamid),
                });
                // The upload button carries a one-time secret. Retain only its label in chat history.
                const storedContent = response.privateButton
                    ? { ...metaPayload, interactive: { ...metaPayload.interactive, action: { buttons: [
                        { type: 'reply', reply: { title: metaPayload.interactive.action.buttons[0].reply.title, id: 'lead-upload' } },
                    ] } } }
                    : metaPayload;
                if (phoneNumber && metaResponse && metaResponse.messages && metaResponse.messages[0]) {
                    await message_model_1.default.create({
                        id: (0, uuid_1.v4)(),
                        user_id: phoneNumber.user_id,
                        company_id: phoneNumber.company_id,
                        phone_number_id: phoneNumber.id,
                        wamid: metaResponse.messages[0].id,
                        direction: 'outbound',
                        type: response.type,
                        from_phone: phoneNumber.display_phone_number,
                        to_phone: to,
                        status: 'sent',
                        content: storedContent,
                        sent_at: new Date(),
                    });
                }
                if (templateRole && metaResponse?.messages?.[0]?.id) {
                    const role = templateRole;
                    const mimetype = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
                    const filename = `${role}_leads_import_sample.xlsx`;
                    const media = await meta_service_1.default.uploadMedia(phoneNumberId, {
                        buffer: auth_service_1.default.generateFpoLeadsTemplate(role),
                        originalname: filename,
                        mimetype,
                    }, mimetype);
                    if (!media?.id)
                        throw new Error(`${role.toUpperCase()} sample upload did not return a media ID`);
                    const sampleResponse = await this.sendChatBotMessage(phoneNumberId, to, {
                        type: 'document',
                        document: { id: media.id, filename },
                    });
                    if (sampleResponse === null)
                        return null;
                }
                return metaResponse;
            }
            catch (error) {
                console.error('WhatsApp chatbot message failed:', error instanceof Error ? error.name : 'Unknown error');
                return null;
            }
        }
    }
    async bulkSendMessages(userId, messages) {
        // Validate messages array length
        if (!messages || messages.length === 0) {
            throw new HTTP400Error_1.default({ message: 'Messages array cannot be empty' });
        }
        if (messages.length > 1000) {
            throw new HTTP400Error_1.default({ message: 'Maximum 1000 messages allowed per request' });
        }
        // Verify company exists
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        // Validate all messages have required fields
        for (let i = 0; i < messages.length; i++) {
            const msg = messages[i];
            if (!msg.phone_number_id || !msg.to || !msg.type) {
                throw new HTTP400Error_1.default({
                    message: `Message at index ${i}: Phone number ID, recipient, and message type are required`,
                });
            }
        }
        // Calculate total estimated cost
        // const totalEstimatedCost = messages.reduce((sum, msg) => {
        //   return sum + this.calculateMessageCost(msg.type);
        // }, 0);
        // Check if company has sufficient credits
        // if (company.credit_balance < totalEstimatedCost) {
        //   throw new HTTP400Error({
        //     message: `Insufficient credits. Required: ${totalEstimatedCost.toFixed(2)}, Available: ${company.credit_balance.toFixed(2)}`,
        //   });
        // }
        const normalizedMessages = messages.map((msg) => ({
            ...msg,
            messageUUID: msg.messageUUID && (0, uuid_1.validate)(msg.messageUUID) ? msg.messageUUID : (0, uuid_1.v4)(),
        }));
        // Add job to queue
        const job = await (0, bulkMessageSend_queue_1.getBulkMessageSendQueue)().add('bulk-send', {
            userId,
            messages: normalizedMessages,
        });
        return {
            job_id: job.id,
            total_messages: normalizedMessages.length,
            // estimated_cost: totalEstimatedCost,
            status: 'queued',
            message: 'Bulk message send job has been queued for processing',
            messages: normalizedMessages.map((msg) => ({
                message_id: msg.messageUUID,
                to: msg.to,
                status: 'queued',
            })),
        };
    }
    /**
     * Get message statistics
     */
    async getMessageStats(companyId, fromDate, toDate) {
        return message_model_1.default.getMessageStats(companyId, fromDate, toDate);
    }
    async getMessagesConversation(userId, phone_number_id) {
        return message_model_1.default.getMessagesConversation(userId, phone_number_id);
    }
    async getLeadConversations(leadNumber, phone_number_id, userId, time_frame = 'all') {
        return message_model_1.default.getLeadConversations(leadNumber, phone_number_id, userId, time_frame);
    }
    //   async getUserDetails(userId:string,query:any){
    //     const userId = 'YOUR_USER_ID';
    // const query = knex('users as u')
    //   .where('u.id', userId)
    //   .leftJoin(
    //     knex('campaigns')
    //       .select('user_id')
    //       .count('* as total_campaigns')
    //       .groupBy('user_id')
    //       .as('cc'),
    //     'cc.user_id',
    //     'u.id'
    //   )
    //   .leftJoin(
    //     knex('contacts')
    //       .select('user_id')
    //       .count('* as active_contacts')
    //       .groupBy('user_id')
    //       .as('ct'),
    //     'ct.user_id',
    //     'u.id'
    //   )
    //   .leftJoin(
    //     knex('contact_lists')
    //       .select('user_id')
    //       .count('* as total_leads')
    //       .groupBy('user_id')
    //       .as('lc'),
    //     'lc.user_id',
    //     'u.id'
    //   )
    //   .leftJoin(
    //     knex('messages')
    //       .select('user_id')
    //       .sum({
    //         messages_sent: knex.raw("CASE WHEN direction = 'sent' THEN 1 ELSE 0 END"),
    //       })
    //       .sum({
    //         messages_received: knex.raw("CASE WHEN direction = 'received' THEN 1 ELSE 0 END"),
    //       })
    //       .groupBy('user_id')
    //       .as('mc'),
    //     'mc.user_id',
    //     'u.id'
    //   )
    //   .leftJoin('campaigns as c', 'c.user_id', 'u.id')
    //   .leftJoin('subscription_plans as p', 'p.id', 'u.plan_id')
    //   .select(
    //     'u.id',
    //     'u.name',
    //     knex.raw('COALESCE(lc.total_leads, 0) as total_leads'),
    //     knex.raw('COALESCE(mc.messages_sent, 0) as messages_sent'),
    //     knex.raw('COALESCE(mc.messages_received, 0) as messages_received'),
    //     knex.raw('COALESCE(cc.total_campaigns, 0) as total_campaigns'),
    //     knex.raw('COALESCE(ct.active_contacts, 0) as active_contacts'),
    //     knex.raw(`COALESCE(json_agg(DISTINCT c.*) FILTER (WHERE c.id IS NOT NULL), '[]') as campaigns`),
    //     'p.*'
    //   )
    //   .groupBy(
    //     'u.id',
    //     'p.id',
    //     'cc.total_campaigns',
    //     'ct.active_contacts',
    //     'lc.total_leads',
    //     'mc.messages_sent',
    //     'mc.messages_received'
    //   );
    //   }
    async processIncomingOrderMessage(msg) {
        if (!msg || msg.type !== 'order' || !msg.order ||
            !Array.isArray(msg.order.product_items) || msg.order.product_items.length === 0) {
            throw new HTTP400Error_1.default({ message: 'Invalid order message: product_items are required' });
        }
        const from = msg.from;
        const phoneNumberId = msg.phoneNumberId || msg.phone_number_id;
        const catalogId = msg.order.catalog_id;
        const orderId = msg.id;
        if (!from || !phoneNumberId || !catalogId || !orderId) {
            throw new HTTP400Error_1.default({ message: 'Order sender, receiving phone number, catalog and message ID are required' });
        }
        // 1. Build a map of productId to quantity from webhook payload
        const quantityMap = {};
        msg.order.product_items.forEach((item) => {
            if (!item?.product_retailer_id || !Number.isInteger(Number(item.quantity)) || Number(item.quantity) <= 0) {
                throw new HTTP400Error_1.default({ message: 'Each order item requires a retailer ID and a positive integer quantity' });
            }
            quantityMap[item.product_retailer_id] = Number(item.quantity);
        });
        // 2. Fetch product details from DB
        const productDetails = await Promise.all(msg.order.product_items.map((item) => productVariant_model_1.default.findByRetailerId(item.product_retailer_id, catalogId)));
        if (productDetails.some(product => !product)) {
            return this.rejectIncomingOrder({ from, phoneNumberId, orderId }, 'PRODUCT_NOT_FOUND', 'One or more products are no longer available. Please refresh the catalog and place your order again.');
        }
        // 3. Merge DB details with quantity from webhook
        const orderDetails = productDetails
            .filter(product => product)
            .map((product) => ({
            productId: product.product_id || product.id,
            variantId: product.variant_id,
            sizeColor: product.size,
            productName: product.name,
            salePrice: product.price,
            quantity: quantityMap[product.retailer_id],
            catalogType: product.category_type,
            category: product.category,
            subCategory: product.sub_category,
            image: product.image_url,
            unit: product.unit,
            discount: product.discount ?? 0
        }));
        console.log("Processing Order Details:", orderDetails);
        const selectedProducts = orderDetails.map((item) => item.productId);
        return this.productOrderProcessor({
            from,
            selectedProducts,
            catalogId,
            orderId,
            phoneNumberId,
            orderDetails
        });
    }
    async rejectIncomingOrder(data, reason, message) {
        console.warn('ORDER NOT REGISTERED', { orderId: data.orderId, reason });
        const session = await chatSession_model_1.default.findActiveByPhoneNumberId(data.from, data.phoneNumberId);
        const key = reason;
        await this.sendChatBotMessage(data.phoneNumberId, data.from, { type: 'text', text: (0, i18n_1.chatbotText)(session?.variables, key, message) });
        return { success: false, reason };
    }
    async productOrderProcessor(data) {
        const { from, selectedProducts, catalogId, orderId, phoneNumberId, orderDetails } = data;
        console.log("Processing Order", data);
        const leadfpoId = await user_model_1.default.findByPhone(from);
        if (!leadfpoId || leadfpoId.deleted_at) {
            return this.rejectIncomingOrder(data, 'CUSTOMER_NOT_FOUND', 'Please complete your registration before placing an order.');
        }
        if (!leadfpoId.parent_user_id) {
            return this.rejectIncomingOrder(data, 'FPO_NOT_MAPPED', 'Your account is not linked under a FPO number. Please contact support to complete your registration before placing an order.');
        }
        const fpoNumber = await user_model_1.default.findById(leadfpoId.parent_user_id);
        if (!fpoNumber || fpoNumber.deleted_at || !fpoNumber.phone) {
            return this.rejectIncomingOrder(data, 'FPO_NOT_FOUND', 'We could not find your linked FPO contact. Please contact support before placing an order.');
        }
        if (!leadfpoId.role_id) {
            return this.rejectIncomingOrder(data, 'CUSTOMER_ROLE_MISSING', 'Your registration is incomplete. Please contact support before placing an order.');
        }
        data.userId = leadfpoId.parent_user_id;
        data.roleId = leadfpoId.role_id;
        data.phoneNumber = fpoNumber.phone;
        console.log("Product Register Order:", data);
        const registerleadOrder = await this.leadOrderConfirmation(data);
        if (registerleadOrder?.data?.orderId && registerleadOrder?.data?.success === true) {
            console.log("Order registered successfully with ID:", registerleadOrder.data.orderId);
            // await OrderRepository.createOrder({
            //     orderId,
            //     from,
            //     catalogId,
            //     selectedProducts,
            //     phoneNumberId,
            // });
            // Calculate total and format order summary
            let total = 0;
            const variables = data.chatbotVariables || leadfpoId;
            let summary = `${(0, i18n_1.chatbotText)(variables, 'orderSummary', '🛒 *Order Summary*')}\n`;
            if (orderDetails && Array.isArray(orderDetails)) {
                orderDetails.forEach((item, idx) => {
                    // Use item.item_price from webhook, fallback to item.Price from DB
                    const price = Number(String(item.salePrice).replace(/[^\d.]/g, "")) || 0;
                    const quantity = Number(item.quantity) || 1;
                    total += price * quantity;
                    summary += `${idx + 1}. ${item.productName} x${quantity} - ₹${price}\n`;
                });
            }
            else if (selectedProducts && selectedProducts.length) {
                selectedProducts.forEach((id, idx) => {
                    summary += `${idx + 1}. ${id}\n`;
                });
            }
            summary += `\n*${(0, i18n_1.chatbotText)(variables, 'orderTotal', 'Total')}:* ₹${total}`;
            // Generate payment link (replace with your payment logic)
            const paymentLink = `https://your-payment-gateway.com/pay?orderId=${orderId}`;
            // Find FPO ID for the user (from lead or session)
            let fpoId = "";
            try {
                fpoId = data.userId || "";
            }
            catch (e) {
                fpoId = "";
            }
            // Send confirmation and payment link
            await this.sendMessage({
                user_id: data.userId,
                company_id: leadfpoId.company_id,
                phone_number_id: phoneNumberId,
                to: from,
                type: "text",
                text: {
                    body: `${summary}\n\n ${(0, i18n_1.chatbotText)(variables, 'orderConfirmed', `You have Order register successfully, Your Order-Id: ${String(registerleadOrder.data.orderId)}`, { orderId: String(registerleadOrder.data.orderId) })}`
                }
            });
        }
        return registerleadOrder;
    }
    async leadOrderConfirmation(data) {
        const { roleId, phoneNumber, from, userId, catalogType, orderDetails } = data;
        let total = 0;
        console.log("Order Details", data);
        if (orderDetails && Array.isArray(orderDetails)) {
            orderDetails.forEach((item, idx) => {
                const price = Number(String(item.salePrice).replace(/[^\d.]/g, "")) || 0;
                const quantity = Number(item.quantity) || 1;
                total += price * quantity;
            });
        }
        console.log("Order Details for Confirmation:", JSON.stringify(orderDetails));
        const payload = {
            productId: `Product-${Date.now()}`,
            firm: phoneNumber,
            user_id: roleId,
            type: "input",
            status: "IN_PROCESS",
            subtotal: total,
            total_price: total,
            total_discount: 0,
            delivery_fees: 0,
            total_fees: 0,
            billing_type: "CASH",
            createdById: userId,
            mode_of_booking: "DELIVERY",
            cart: orderDetails.map((item) => ({
                product_name: item.productName,
                qty: item.quantity,
                unit: item.unit || 0,
                sizeColor: item.sizeColor || null,
                ...(item.variantId && { variant_id: item.variantId }),
                product_id: item.productId,
                image: item.image,
                category: item.category ? [item.category] : [],
                subcategory: item.subCategory ? [item.subCategory] : [],
                price: item.salePrice,
                discount: item.discount,
                total_no: null
            })),
            is_deleted: false
        };
        console.log("Order Confirmation Payload:", JSON.stringify(payload), JSON.stringify(payload.cart));
        const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
        if (!internalApiKey) {
            throw new Error('KRISHIVAN_INTERNAL_API_KEY must be configured.');
        }
        const farmerServiceApiUrl = process.env.FARMER_SERVICE_API_URL?.replace(/\/$/, '')
            || 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
        const requestConfig = {
            timeout: 10000,
            headers: {
                'X-Internal-Api-Key': internalApiKey,
                'X-WhatsApp-Sender': from,
                'Content-Type': 'application/json'
            }
        };
        const response = await axios_1.default.post(`${farmerServiceApiUrl}/order`, payload, requestConfig);
        console.log("Order Confirmation Response:", response.data);
        const existingSessions = response.data?.success === true
            ? await chatSession_model_1.default.findActiveByPhoneNumberId(from, data.phoneNumberId)
            : null;
        console.log("Session", existingSessions);
        if (existingSessions) {
            data.chatbotVariables = existingSessions.variables;
            await chatSession_model_1.default.update(existingSessions.id, { active: false });
        }
        return response;
    }
}
exports.default = new MessageService();
