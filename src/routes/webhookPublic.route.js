'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const message_controller_1 = __importDefault(require('../app/http/controllers/message.controller.js'));
const WebhookPublicRoute = (0, express_1.Router)();
// Meta Webhook Endpoints (no auth - verified by Meta token)
WebhookPublicRoute.get('/meta', message_controller_1.default.verifyWebhook);
WebhookPublicRoute.post('/meta', message_controller_1.default.handleWebhook);
// WebhookPublicRoute.post('/razorpay', MessageController.handleRazorpayPayment);
exports.default = WebhookPublicRoute;
