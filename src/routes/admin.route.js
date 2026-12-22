'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const communications_route_1 = __importDefault(require('./communications.route'));
const express_1 = require('express');
const jwtAuth_middleware_1 = require('../../library/surefy/src/middleware/jwtAuth.middleware.js');
const waba_route_1 = __importDefault(require('./waba.route'));
const template_route_1 = __importDefault(require('./template.route'));
const message_route_1 = __importDefault(require('./message.route'));
const credit_route_1 = __importDefault(require('./credit.route'));
const contact_route_1 = __importDefault(require('./contact.route'));
const campaign_route_1 = __importDefault(require('./campaign.route'));
const webhook_route_1 = __importDefault(require('./webhook.route'));
const user_route_1 = __importDefault(require('./user.route'));
const chatbot_route_1 = __importDefault(require('./chatbot.route'));
const company_route_1 = __importDefault(require('./company.route'));
const subscription_route_1 = __importDefault(require('./subscription.route'));
const support_route_1 = __importDefault(require('./support.route'));
const sessions_route_1 = __importDefault(require('./sessions.route'));
const catalog_route_1 = __importDefault(require('./catalog.route'));
const AdminRoute = (0, express_1.Router)();
// Apply JWT authentication to all admin routes
AdminRoute.use(jwtAuth_middleware_1.jwtAuthMiddleware);
// Mount all admin routes
AdminRoute.use('/communications', communications_route_1.default);
AdminRoute.use('/companies', company_route_1.default);
AdminRoute.use('/support', support_route_1.default);
AdminRoute.use('/subscription', subscription_route_1.default);
AdminRoute.use('/users', user_route_1.default);
AdminRoute.use('/waba', waba_route_1.default);
AdminRoute.use('/templates', template_route_1.default);
AdminRoute.use('/messages', message_route_1.default);
AdminRoute.use('/credits', credit_route_1.default);
AdminRoute.use('/contacts', contact_route_1.default);
AdminRoute.use('/campaigns', campaign_route_1.default);
AdminRoute.use('/webhooks', webhook_route_1.default);
AdminRoute.use('/chatbot', chatbot_route_1.default);
AdminRoute.use('/session', sessions_route_1.default);
AdminRoute.use('/catalog', catalog_route_1.default);
exports.default = AdminRoute;
