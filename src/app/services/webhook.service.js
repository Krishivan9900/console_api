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
const webhook_model_1 = __importDefault(require("../models/webhook.model.js"));
const webhookLog_model_1 = __importDefault(require("../models/webhookLog.model.js"));
const axios_1 = __importDefault(require("axios"));
const crypto = __importStar(require("crypto"));
class WebhookService {
    /**
     * Create webhook
     */
    async createWebhook(data) {
        return webhook_model_1.default.create({
            company_id: data.company_id,
            url: data.url,
            secret: data.secret || crypto.randomBytes(32).toString('hex'),
            events: data.events,
            headers: data.headers || {},
            max_retries: data.max_retries || 3,
            timeout_ms: data.timeout_ms || 10000,
        });
    }
    /**
     * Get webhooks for company
     */
    async getWebhooks(companyId) {
        return webhook_model_1.default.findByCompanyId(companyId);
    }
    /**
     * Update webhook
     */
    async updateWebhook(id, data) {
        return webhook_model_1.default.update(id, { ...data, updated_at: new Date() });
    }
    /**
     * Delete webhook
     */
    async deleteWebhook(id) {
        return webhook_model_1.default.update(id, { deleted_at: new Date() });
    }
    buildIncomingWebhookPayload(message, phoneNumber) {
        return {
            whatsapp: {
                messages: [
                    {
                        callback_type: "incoming_message",
                        metaMessageId: message.wamid,
                        sid: message.id, // internal message id
                        from: message.from_phone,
                        to: message.to_phone,
                        timestamp: message.created_at ?? new Date().toISOString(),
                        profile_name: message.profile_name, // or fetch if available
                        content: message.content,
                    },
                ],
            },
        };
    }
    /**
     * Trigger webhook for event
     */
    async triggerWebhook(companyId, eventType, data) {
        // Find active webhooks subscribed to this event
        const webhooks = await webhook_model_1.default.findActiveWebhooks(companyId, eventType);
        for (const webhook of webhooks) {
            // Create webhook log
            const log = await webhookLog_model_1.default.create({
                webhook_id: webhook.id,
                company_id: companyId,
                event_type: eventType,
                payload: data,
                status: 'pending',
                attempt_count: 0,
            });
            // Send webhook asynchronously
            this.sendWebhook(webhook, log.id, eventType, data).catch((error) => {
                console.error(`Failed to send webhook ${webhook.id}:`, error);
            });
        }
    }
    /**
     * Send webhook to endpoint
     */
    async sendWebhook(webhook, logId, eventType, message) {
        const payload = message;
        // Generate signature if secret exists
        const headers = {
            'Content-Type': 'application/json',
            'X-Webhook-Event': eventType,
            ...webhook.headers,
        };
        if (webhook.secret) {
            const signature = crypto
                .createHmac('sha256', webhook.secret)
                .update(JSON.stringify(payload))
                .digest('hex');
            headers['X-Webhook-Signature'] = signature;
        }
        const startTime = Date.now();
        let attempt = 0;
        while (attempt <= webhook.max_retries) {
            try {
                const response = await axios_1.default.post(webhook.url, payload, {
                    headers,
                    timeout: webhook.timeout_ms,
                    validateStatus: () => true, // Don't throw on any status
                });
                const duration = Date.now() - startTime;
                if (response.status >= 200 && response.status < 300) {
                    // Success
                    await webhookLog_model_1.default.updateAttempt(logId, 'success', {
                        statusCode: response.status,
                        body: JSON.stringify(response.data).substring(0, 1000),
                        duration,
                    });
                    await webhook_model_1.default.updateLastTriggered(webhook.id, true);
                    return;
                }
                else {
                    // Failed but got response
                    if (attempt >= webhook.max_retries) {
                        await webhookLog_model_1.default.updateAttempt(logId, 'failed', {
                            statusCode: response.status,
                            body: JSON.stringify(response.data).substring(0, 1000),
                            duration,
                            error: `HTTP ${response.status}: ${response.statusText}`,
                        });
                        await webhook_model_1.default.updateLastTriggered(webhook.id, false);
                        return;
                    }
                    // Retry
                    attempt++;
                    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt)); // Exponential backoff
                }
            }
            catch (error) {
                const duration = Date.now() - startTime;
                if (attempt >= webhook.max_retries) {
                    await webhookLog_model_1.default.updateAttempt(logId, 'failed', {
                        duration,
                        error: error.message,
                    });
                    await webhook_model_1.default.updateLastTriggered(webhook.id, false);
                    return;
                }
                // Retry
                attempt++;
                await new Promise((resolve) => setTimeout(resolve, 1000 * attempt)); // Exponential backoff
            }
        }
    }
    /**
     * Get webhook logs
     */
    async getWebhookLogs(webhookId, limit = 100) {
        return webhookLog_model_1.default.findByWebhookId(webhookId, limit);
    }
    /**
     * Retry failed webhook
     */
    async retryWebhook(logId) {
        const log = await webhookLog_model_1.default.findById(logId);
        if (!log) {
            throw new Error('Webhook log not found');
        }
        const webhook = await webhook_model_1.default.findById(log.webhook_id);
        if (!webhook) {
            throw new Error('Webhook not found');
        }
        await webhookLog_model_1.default.update(logId, { status: 'retry', attempt_count: 0 });
        await this.sendWebhook(webhook, logId, log.event_type, log.payload);
    }
}
exports.default = new WebhookService();
