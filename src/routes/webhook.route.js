'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const webhook_controller_1 = __importDefault(require('../app/http/controllers/webhook.controller.js'));
const WebhookRoute = (0, express_1.Router)();
// Webhook Management - for managing webhooks sent to clients
// JWT authentication applied at route group level (admin only)
WebhookRoute.post('/', webhook_controller_1.default.createWebhook);
WebhookRoute.get('/', webhook_controller_1.default.getWebhooks);
WebhookRoute.put('/:id', webhook_controller_1.default.updateWebhook);
WebhookRoute.delete('/:id', webhook_controller_1.default.deleteWebhook);
WebhookRoute.get('/:id/logs', webhook_controller_1.default.getWebhookLogs);
WebhookRoute.post('/logs/:logId/retry', webhook_controller_1.default.retryWebhook);
exports.default = WebhookRoute;
