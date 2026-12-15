"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const webhook_service_1 = __importDefault(require("../../services/webhook.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
class WebhookController {
    constructor() {
        /**
         * POST /v1/webhooks
         * Create webhook
         */
        this.createWebhook = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { url, secret, events, headers, max_retries, timeout_ms } = req.body;
            if (!url || !events || !Array.isArray(events) || events.length === 0) {
                throw new HTTP400Error_1.default({ message: 'URL and events are required' });
            }
            const webhook = await webhook_service_1.default.createWebhook({
                company_id: req.companyId,
                url,
                secret,
                events,
                headers,
                max_retries,
                timeout_ms,
            });
            return (0, Controller_1.successResponse)(req, res, 'Webhook created successfully', webhook, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/webhooks
         * Get all webhooks for company
         */
        this.getWebhooks = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const webhooks = await webhook_service_1.default.getWebhooks(req.companyId);
            return (0, Controller_1.successResponse)(req, res, 'Webhooks retrieved successfully', webhooks);
        });
        /**
         * PUT /v1/webhooks/:id
         * Update webhook
         */
        this.updateWebhook = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const webhook = await webhook_service_1.default.updateWebhook(id, req.body);
            return (0, Controller_1.successResponse)(req, res, 'Webhook updated successfully', webhook);
        });
        /**
         * DELETE /v1/webhooks/:id
         * Delete webhook
         */
        this.deleteWebhook = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await webhook_service_1.default.deleteWebhook(id);
            return (0, Controller_1.successResponse)(req, res, 'Webhook deleted successfully');
        });
        /**
         * GET /v1/webhooks/:id/logs
         * Get webhook logs
         */
        this.getWebhookLogs = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { limit } = req.query;
            const logs = await webhook_service_1.default.getWebhookLogs(id, limit ? parseInt(limit) : 100);
            return (0, Controller_1.successResponse)(req, res, 'Webhook logs retrieved successfully', logs);
        });
        /**
         * POST /v1/webhooks/logs/:logId/retry
         * Retry failed webhook
         */
        this.retryWebhook = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { logId } = req.params;
            await webhook_service_1.default.retryWebhook(logId);
            return (0, Controller_1.successResponse)(req, res, 'Webhook retry initiated');
        });
    }
}
exports.default = new WebhookController();
